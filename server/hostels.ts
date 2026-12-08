// Hostel state: load from Postgres, keep a hot copy in memory, apply engine actions under a per-hostel
// lock, and write back only the rows that changed, in one atomic statement guarded by a version number.
import { produce } from "immer";
import { nanoid, customAlphabet } from "nanoid";
import { COLLECTIONS, emptyDb, tick, type CollectionName, type Ctx } from "../src/lib/engine";
import type { Db, Settings } from "../src/lib/types";
import { pool, S, tableOf } from "./db";

/** Collections shown newest first (the engine unshifts into them). */
const NEWEST_FIRST = new Set<CollectionName>(["bookings", "swapRequests", "swapProposals", "complaints", "incidents", "leaves", "gateEvents", "visits", "payments", "ledger", "notices", "notifications", "audit"]);

interface Entry {
  db: Db;
  version: number;
  lastTick: number;
}

const cache = new Map<string, Entry>();
const locks = new Map<string, Promise<unknown>>();

/** Run fn with the hostel locked (one writer at a time per hostel, in this process). */
function withLock<T>(hostelId: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(hostelId) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  locks.set(hostelId, run.catch(() => undefined));
  return run;
}

async function load(hostelId: string): Promise<Entry | null> {
  const h = await pool.query(`select settings, meta, version from ${S}.hostels where id = $1`, [hostelId]);
  if (!h.rowCount) return null;
  const sql = COLLECTIONS.map(
    (c) => `select '${c}' as k, coalesce(jsonb_agg(data order by seq ${NEWEST_FIRST.has(c) ? "desc" : "asc"}), '[]'::jsonb) as rows from ${tableOf(c)} where hostel_id = $1`,
  ).join(" union all ");
  const r = await pool.query<{ k: CollectionName; rows: unknown[] }>(sql, [hostelId]);
  const row = h.rows[0] as { settings: Settings; meta: { counters?: Db["counters"] }; version: string };
  const db = emptyDb(row.settings);
  for (const x of r.rows) (db as unknown as Record<string, unknown[]>)[x.k] = x.rows;
  db.settings = { ...emptyDb().settings, ...row.settings };
  if (row.meta?.counters) db.counters = row.meta.counters;
  db.version = Number(row.version);
  return { db, version: Number(row.version), lastTick: 0 };
}

/** The hostel's current state. The cached copy is used only if its version still matches the database,
 *  so several server copies (Supabase Edge Function instances) never serve stale data. */
export async function getHostel(hostelId: string): Promise<Entry | null> {
  const hit = cache.get(hostelId);
  if (hit) {
    const v = await pool.query<{ version: string }>(`select version from ${S}.hostels where id = $1`, [hostelId]);
    if (!v.rowCount) {
      cache.delete(hostelId);
      return null;
    }
    if (Number(v.rows[0].version) === hit.version) return hit;
  }
  const e = await load(hostelId);
  if (e) cache.set(hostelId, e);
  return e;
}

/** Write the difference between two states. Returns the new version, or null if someone else wrote first. */
async function save(hostelId: string, before: Db, after: Db, version: number): Promise<number | null> {
  const params: unknown[] = [hostelId, JSON.stringify(after.settings), JSON.stringify({ counters: after.counters }), version];
  const ctes: string[] = [
    `v as (update ${S}.hostels set version = version + 1, settings = $2::jsonb, meta = meta || $3::jsonb, name = ($2::jsonb)->>'hostelName' where id = $1 and version = $4 returning version)`,
  ];
  for (const c of COLLECTIONS) {
    const a = before[c] as { id: string }[];
    const b = after[c] as { id: string }[];
    if (a === b) continue;
    const prev = new Map(a.map((r) => [r.id, r]));
    const seen = new Set<string>();
    let upserts = b.filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return prev.get(r.id) !== r;
    });
    // Newest-first lists: insert oldest first so `seq` keeps display order.
    if (NEWEST_FIRST.has(c)) upserts = upserts.reverse();
    const deleted = a.filter((r) => !seen.has(r.id)).map((r) => r.id);
    const t = tableOf(c);
    const alias = c.toLowerCase();
    if (upserts.length) {
      params.push(JSON.stringify(upserts));
      ctes.push(
        `u_${alias} as (insert into ${t} (hostel_id, id, data) select $1, x->>'id', x from jsonb_array_elements($${params.length}::jsonb) with ordinality as j(x, n) where exists (select 1 from v) order by n on conflict (hostel_id, id) do update set data = excluded.data, updated_at = now())`,
      );
    }
    if (deleted.length) {
      params.push(deleted);
      ctes.push(`d_${alias} as (delete from ${t} where hostel_id = $1 and id = any($${params.length}::text[]) and exists (select 1 from v))`);
    }
  }
  const r = await pool.query<{ version: string }>(`with ${ctes.join(",\n")} select version from v`, params);
  return r.rowCount ? Number(r.rows[0].version) : null;
}

/**
 * Apply a change to a hostel atomically. `fn` mutates an immer draft and returns a value.
 * If nothing changed, nothing is written. On a version clash the hostel is reloaded and fn re-run.
 */
export function mutate<T>(hostelId: string, fn: (db: Db) => T): Promise<{ result: T; db: Db; version: number }> {
  return withLock(hostelId, async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const entry = await getHostel(hostelId);
      if (!entry) throw new HttpError(404, "Hostel not found.");
      let result!: T;
      const next = produce(entry.db, (draft) => {
        result = fn(draft as Db);
      });
      if (next === entry.db) return { result, db: entry.db, version: entry.version };
      const v = await save(hostelId, entry.db, next, entry.version);
      if (v !== null) {
        const db = { ...next, version: v };
        cache.set(hostelId, { db, version: v, lastTick: entry.lastTick });
        return { result, db, version: v };
      }
      cache.delete(hostelId); // someone else wrote: reload and try again
    }
    throw new HttpError(409, "The hostel is busy. Try again.");
  });
}

export class HttpError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 429 | 500,
    message: string,
  ) {
    super(message);
  }
}

const random6 = () => String(100000 + Math.floor(Math.random() * 900000));

/**
 * Context for an engine call on the server. Ids the browser made are reused when they're well-formed and
 * unused, so the screen the person is looking at keeps pointing at the right record. Secrets never are.
 */
export function serverCtx(db: Db, actor: string, now: number, ids: string[] = [], codes: string[] = []): Ctx {
  const byPrefix = new Map<string, string[]>();
  for (const id of ids.slice(0, 200)) {
    if (typeof id !== "string" || !/^[a-z]{2,5}-[A-Za-z0-9_-]{6,24}$/.test(id)) continue;
    const p = id.split("-")[0];
    byPrefix.set(p, [...(byPrefix.get(p) ?? []), id]);
  }
  let used: Set<string> | null = null;
  const allIds = () => {
    if (!used) {
      used = new Set<string>();
      for (const c of COLLECTIONS) for (const r of db[c] as { id: string }[]) used.add(r.id);
    }
    return used;
  };
  const codeQueue = codes.filter((c) => typeof c === "string" && /^\d{6}$/.test(c)).slice(0, 20);
  return {
    now,
    actor,
    id(prefix) {
      const q = byPrefix.get(prefix);
      const c = q?.shift();
      if (c && !allIds().has(c)) {
        allIds().add(c);
        return c;
      }
      const fresh = `${prefix}-${nanoid(10)}`;
      if (used) used.add(fresh);
      return fresh;
    },
    code6: () => codeQueue.shift() ?? random6(),
    secret: (n) => nanoid(n),
  };
}

/** Run scheduled work if it hasn't run in the last 20 seconds. */
export async function maybeTick(hostelId: string, force = false) {
  const e = await getHostel(hostelId);
  if (!e) return;
  const now = Date.now();
  if (!force && now - e.lastTick < 20_000) return;
  e.lastTick = now;
  await mutate(hostelId, (db) => tick(db, serverCtx(db, "system", now)));
}

/** Every minute: run scheduled work for hostels that are in memory (anyone used them recently). */
export function startScheduler() {
  setInterval(() => {
    for (const id of cache.keys()) maybeTick(id, true).catch((e) => console.error("[tick]", id, e.message));
  }, 60_000).unref();
}

export const joinCode = customAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 8);
export const inviteCode = customAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 10);

export async function createHostel(name: string, settings: Settings, createdBy: string) {
  for (let i = 0; i < 5; i++) {
    try {
      const r = await pool.query<{ id: string }>(`insert into ${S}.hostels (name, join_code, settings, created_by) values ($1, $2, $3, $4) returning id`, [name, joinCode(), JSON.stringify(settings), createdBy]);
      return r.rows[0].id;
    } catch (e) {
      if ((e as { code?: string }).code !== "23505") throw e; // join code clash: retry
    }
  }
  throw new HttpError(500, "Couldn't create the hostel. Try again.");
}

export async function hostelOfUser(userId: string): Promise<string | null> {
  const r = await pool.query<{ hostel_id: string }>(`select hostel_id from ${tableOf("users")} where id = $1`, [userId]);
  return r.rows[0]?.hostel_id ?? null;
}

export function forget(hostelId: string) {
  cache.delete(hostelId);
}
