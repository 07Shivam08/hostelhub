// Client data store. The server is the source of truth; this keeps the person's view of the hostel,
// applies their actions instantly with the same rules engine, sends them to the server in order, and
// replaces the local guess with the server's answer. With no network, actions wait in a queue
// (kept across reloads) and are sent when the connection comes back.
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { produce } from "immer";
import { nanoid } from "nanoid";
import { toast } from "sonner";
import { actions, emptyDb, type ActionArgs, type ActionName, type ActionReturn, type Ctx, type Result } from "./engine";
import { api, ApiError } from "./api";
import type { Booking, Db, Room, User } from "./types";

export type { Result };

/* ---------------- Session: who is signed in (set by auth.ts) ---------------- */

interface SessionState {
  userId: string | null;
  gateOffline: boolean;
  setUser: (userId: string | null) => void;
  setGateOffline: (v: boolean) => void;
}

export const useSession = create<SessionState>()((set) => ({
  userId: null,
  gateOffline: false,
  setUser: (userId) => set({ userId }),
  setGateOffline: (gateOffline) => set({ gateOffline }),
}));

/* ---------------- Pending actions ---------------- */

interface Pending {
  key: string;
  name: ActionName;
  args: unknown[];
  ids: string[];
  codes: string[];
  at: number;
}

const code6 = () => String(100000 + Math.floor(Math.random() * 900000));

/** Context that records the ids it hands out, so the server can reuse them. */
function recordingCtx(actor: string, now: number) {
  const ids: string[] = [];
  const codes: string[] = [];
  const ctx: Ctx = {
    now,
    actor,
    id: (p) => {
      const v = `${p}-${nanoid(10)}`;
      ids.push(v);
      return v;
    },
    code6: () => {
      const v = code6();
      codes.push(v);
      return v;
    },
    secret: (n) => nanoid(n),
  };
  return { ctx, ids, codes };
}

/** Context that hands out the same ids again, for re-applying queued actions on fresh server state. */
function replayCtx(p: Pending, actor: string): Ctx {
  const ids = [...p.ids];
  const codes = [...p.codes];
  return {
    now: p.at,
    actor,
    id: (prefix) => {
      const i = ids.findIndex((x) => x.startsWith(`${prefix}-`));
      return i >= 0 ? ids.splice(i, 1)[0] : `${prefix}-${nanoid(10)}`;
    },
    code6: () => codes.shift() ?? code6(),
    secret: (n) => nanoid(n),
  };
}

function apply(db: Db, p: Pending, actor: string): Db {
  return produce(db, (d) => {
    (actions[p.name] as (...a: unknown[]) => unknown)(d, replayCtx(p, actor), ...p.args);
  });
}

/** Actions sent even when the local check fails, because the server may know more (fresh approvals). */
const SEND_EVEN_IF_REFUSED = new Set<ActionName>(["scanStudentPass", "checkInVisitor"]);

/* ---------------- Store ---------------- */

type ActionFns = { [K in ActionName]: (...args: ActionArgs<K>) => ActionReturn<K> };

export type SyncStatus = "loading" | "live" | "syncing" | "offline" | "error";

interface DbState extends ActionFns {
  db: Db;
  serverDb: Db;
  version: number;
  pending: Pending[];
  owner: string | null;
  status: SyncStatus;
  loaded: boolean;
  lastSyncedAt: number;
  /** Load state for the signed-in person (from cache first, then the server). */
  start: (userId: string) => void;
  stop: () => void;
  poll: () => Promise<void>;
  flush: () => Promise<void>;
  countAiCall: () => boolean;
  /** Take a fresh server state returned by some other endpoint (online payment confirmation). */
  adopt: (db: Db, version: number) => void;
}

let inflight = false;
let polling = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let pollTimer: ReturnType<typeof setInterval> | undefined;

export const useDb = create<DbState>()(
  persist(
    (set, get) => {
      const actor = () => useSession.getState().userId ?? "me";

      const rebase = (serverDb: Db, version: number, pending: Pending[]) => {
        let db = serverDb;
        for (const p of pending) {
          try {
            db = apply(db, p, actor());
          } catch {
            /* a queued action that no longer applies is dropped by the server too */
          }
        }
        set({ serverDb, version, pending, db, loaded: true, lastSyncedAt: Date.now(), status: pending.length ? "syncing" : "live" });
      };

      const run = (name: ActionName, args: unknown[]): unknown => {
        const now = Date.now();
        const { ctx, ids, codes } = recordingCtx(actor(), now);
        let result: unknown;
        const next = produce(get().db, (d) => {
          result = (actions[name] as (...a: unknown[]) => unknown)(d, ctx, ...args);
        });
        const refused = !!result && typeof result === "object" && (result as { ok?: boolean }).ok === false;
        if (refused && !SEND_EVEN_IF_REFUSED.has(name)) return result;
        const p: Pending = { key: nanoid(8), name, args, ids, codes, at: now };
        set({ db: next, pending: [...get().pending, p], status: "syncing" });
        void get().flush();
        return result;
      };

      const actionFns = Object.fromEntries(Object.keys(actions).map((name) => [name, (...args: unknown[]) => run(name as ActionName, args)])) as unknown as ActionFns;

      return {
        ...actionFns,
        db: emptyDb(),
        serverDb: emptyDb(),
        version: -1,
        pending: [],
        owner: null,
        status: "loading",
        loaded: false,
        lastSyncedAt: 0,

        start: (userId) => {
          const s = get();
          if (s.owner !== userId) set({ owner: userId, db: emptyDb(), serverDb: emptyDb(), version: -1, pending: [], loaded: false, status: "loading" });
          else if (s.version >= 0) set({ loaded: true });
          void get().flush().then(() => get().poll());
          clearInterval(pollTimer);
          pollTimer = setInterval(() => {
            if (document.visibilityState === "visible") void get().poll();
          }, 4000);
        },

        stop: () => {
          clearInterval(pollTimer);
          clearTimeout(retryTimer);
          set({ owner: null, db: emptyDb(), serverDb: emptyDb(), version: -1, pending: [], loaded: false, status: "loading" });
        },

        poll: async () => {
          if (polling || inflight || get().pending.length || !get().owner) return;
          polling = true;
          try {
            const r = await api<{ version: number; db: Db } | null>(`/api/state?v=${get().version}`);
            if (r && !get().pending.length) rebase({ ...r.db, version: r.version }, r.version, []);
            else if (!r) set({ status: "live", lastSyncedAt: Date.now(), loaded: true });
          } catch (e) {
            if (e instanceof ApiError && e.status === 0) set({ status: "offline" });
            else if (e instanceof ApiError && (e.status === 401 || e.status === 403)) window.dispatchEvent(new CustomEvent("hostelhub:access-lost", { detail: e.message }));
            else set({ status: "error" });
          } finally {
            polling = false;
          }
        },

        flush: async () => {
          if (inflight) return;
          inflight = true;
          try {
            while (get().pending.length) {
              const p = get().pending[0];
              try {
                const r = await api<{ result: unknown; version: number; db: Db }>("/api/action", { body: { name: p.name, args: p.args, ids: p.ids, codes: p.codes, at: p.at } });
                const res = r.result as { ok?: boolean; error?: string } | null;
                if (res && res.ok === false && res.error) toast.error(res.error);
                rebase({ ...r.db, version: r.version }, r.version, get().pending.filter((x) => x.key !== p.key));
              } catch (e) {
                if (e instanceof ApiError && e.status === 0) {
                  set({ status: "offline" });
                  clearTimeout(retryTimer);
                  retryTimer = setTimeout(() => void get().flush(), 5000);
                  return;
                }
                if (e instanceof ApiError && e.status === 401) {
                  window.dispatchEvent(new CustomEvent("hostelhub:access-lost", { detail: e.message }));
                  return;
                }
                // The server refused it outright: drop it and show the server's view again.
                toast.error(e instanceof Error ? e.message : "That didn't go through.");
                const rest = get().pending.filter((x) => x.key !== p.key);
                rebase(get().serverDb, get().version, rest);
              }
            }
          } finally {
            inflight = false;
          }
        },

        countAiCall: () => true, // the server keeps the daily budget

        adopt: (db, version) => {
          if (version >= get().version) rebase({ ...db, version }, version, get().pending);
        },
      };
    },
    {
      name: "hostelhub-cache",
      version: 1,
      storage: createJSONStorage(() => ({
        getItem: (k) => localStorage.getItem(k),
        setItem: (k, v) => {
          try {
            localStorage.setItem(k, v);
          } catch {
            /* full: keep only what can't be lost (queued actions) */
            try {
              const parsed = JSON.parse(v);
              localStorage.setItem(k, JSON.stringify({ ...parsed, state: { pending: parsed.state.pending, owner: parsed.state.owner } }));
            } catch {
              /* give up quietly */
            }
          }
        },
        removeItem: (k) => localStorage.removeItem(k),
      })),
      partialize: (s) => ({ serverDb: s.serverDb, version: s.version, pending: s.pending, owner: s.owner }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<DbState>;
        const serverDb = p.serverDb ?? current.serverDb;
        let db = serverDb;
        for (const x of p.pending ?? []) {
          try {
            db = apply(db, x, p.owner ?? "me");
          } catch {
            /* skip */
          }
        }
        return { ...current, ...p, serverDb, db, version: p.version ?? -1 };
      },
    },
  ),
);

if (typeof window !== "undefined") {
  window.addEventListener("online", () => void useDb.getState().flush().then(() => useDb.getState().poll()));
  window.addEventListener("focus", () => void useDb.getState().poll());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void useDb.getState().poll();
  });
}

/* ---------------- Selectors ---------------- */

export function useCurrentUser(): User | undefined {
  const userId = useSession((s) => s.userId);
  return useDb((s) => s.db.users.find((u) => u.id === userId));
}

export function useStudentForUser() {
  const user = useCurrentUser();
  return useDb((s) => (user?.studentId ? s.db.students.find((x) => x.id === user.studentId) : undefined));
}

/** Notification audience for a user: personal + role group. */
export function audienceIds(user: User | undefined) {
  if (!user) return [];
  return [user.id, user.role === "warden" ? "wardens" : user.role === "manager" ? "managers" : `student:${user.studentId}`];
}

export type { Booking, Room };
