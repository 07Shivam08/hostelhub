// Supabase Auth on the server: create accounts (already confirmed, so no confirmation email is needed
// in a shared project) and check the bearer token on every request.
import { createClient } from "@supabase/supabase-js";
import type { Context } from "hono";
import { HttpError } from "./hostels";
import { env } from "./env";

const url = env("SUPABASE_URL");
// On Supabase Edge Functions the service role key is provided automatically.
const secret = env("SUPABASE_SECRET_KEY") ?? env("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !secret) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY are required in .env");

export const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

const tokenCache = new Map<string, { user: AuthUser; until: number }>();

export async function requireUser(c: Context): Promise<AuthUser> {
  const h = c.req.header("authorization") ?? "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!token) throw new HttpError(401, "Sign in to continue.");
  const hit = tokenCache.get(token);
  if (hit && hit.until > Date.now()) return hit.user;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "Your session ended. Sign in again.");
  const user: AuthUser = {
    id: data.user.id,
    email: data.user.email ?? "",
    name: String(data.user.user_metadata?.name ?? data.user.email?.split("@")[0] ?? "User"),
  };
  tokenCache.set(token, { user, until: Date.now() + 60_000 });
  if (tokenCache.size > 5000) tokenCache.clear();
  return user;
}

/** Tiny in-memory rate limiter for public endpoints. */
const hits = new Map<string, number[]>();
export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) throw new HttpError(429, "Too many attempts. Wait a few minutes and try again.");
  list.push(now);
  hits.set(key, list);
}
