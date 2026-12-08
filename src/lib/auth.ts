// Sign-in state. Supabase handles the session; our server says which hostel and role the person has.
import { create } from "zustand";
import { supabase } from "./supabase";
import { api, ApiError } from "./api";
import { useDb, useSession } from "./store";
import type { Db, Role } from "./types";

export interface Member {
  hostelId: string;
  role: Role;
  hostelName: string;
}

export interface Account {
  id: string;
  email: string;
  name: string;
}

type Status = "loading" | "signedOut" | "noHostel" | "ready" | "offline";

interface AuthState {
  status: Status;
  account: Account | null;
  member: Member | null;
  refresh: () => Promise<void>;
  signIn: (email: string, password: string, onStage?: (text: string) => void) => Promise<void>;
  signUp: (name: string, email: string, password: string, onStage?: (text: string) => void) => Promise<void>;
  signOut: () => Promise<void>;
  /** Emails a reset link that opens /reset-password on this site. */
  requestReset: (email: string) => Promise<void>;
  /** Sets a new password for the session opened by a reset link. */
  setNewPassword: (password: string) => Promise<void>;
}

export const useAuth = create<AuthState>()((set, get) => ({
  status: "loading",
  account: null,
  member: null,

  refresh: async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      useSession.getState().setUser(null);
      useDb.getState().stop();
      set({ status: "signedOut", account: null, member: null });
      return;
    }
    try {
      const r = await api<{ user: Account; member: Member | null; version?: number; db?: Db }>("/api/me");
      useSession.getState().setUser(r.user.id);
      if (r.member) {
        useDb.getState().start(r.user.id);
        if (r.db && r.version !== undefined) useDb.getState().adopt(r.db, r.version);
        set({ status: "ready", account: r.user, member: r.member });
      } else {
        useDb.getState().stop();
        set({ status: "noHostel", account: r.user, member: null });
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await supabase.auth.signOut();
        set({ status: "signedOut", account: null, member: null });
        return;
      }
      // No network: let people keep using what they last saw (the gate device especially).
      const uid = data.session.user.id;
      useSession.getState().setUser(uid);
      if (useDb.getState().owner === uid) {
        useDb.getState().start(uid);
        set({ status: "ready", account: get().account ?? { id: uid, email: data.session.user.email ?? "", name: "" }, member: get().member });
      } else set({ status: "offline" });
    }
  },

  signIn: async (email, password, onStage) => {
    onStage?.("Signing you in…");
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (error) throw new Error(/invalid/i.test(error.message) ? "That email and password don't match. Check them and try again." : /fetch|network/i.test(error.message) ? "No connection. Check your internet and try again." : error.message);
    onStage?.("Opening your hostel…");
    await get().refresh();
  },

  signUp: async (name, email, password, onStage) => {
    onStage?.("Creating your account…");
    await api("/api/auth/signup", { body: { name, email, password }, auth: false });
    await get().signIn(email, password, onStage);
  },

  requestReset: async (email) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${window.location.origin}/reset-password` });
    if (error) {
      if (/rate|security purposes|too many/i.test(error.message)) throw new Error("Too many reset emails were sent just now. Wait a few minutes, then try again.");
      if (/fetch|network/i.test(error.message)) throw new Error("No connection. Check your internet and try again.");
      throw new Error("We couldn't send the email right now. Try again in a few minutes.");
    }
  },

  setNewPassword: async (password) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      if (/different from the old|same/i.test(error.message)) throw new Error("Choose a password you haven't used here before.");
      if (/session|jwt|expired/i.test(error.message)) throw new Error("This reset link has expired. Ask for a new one.");
      throw new Error(error.message);
    }
    await get().refresh();
  },

  signOut: async () => {
    await supabase.auth.signOut();
    useDb.getState().stop();
    useSession.getState().setUser(null);
    try {
      localStorage.removeItem("hostelhub-cache");
    } catch {
      /* ignore */
    }
    set({ status: "signedOut", account: null, member: null });
  },
}));

let started = false;
/** Call once at startup. */
export function startAuth() {
  if (started) return;
  started = true;
  void useAuth.getState().refresh();
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") {
      useDb.getState().stop();
      useSession.getState().setUser(null);
      useAuth.setState({ status: "signedOut", account: null, member: null });
    }
  });
  window.addEventListener("hostelhub:access-lost", () => void useAuth.getState().refresh());
}
