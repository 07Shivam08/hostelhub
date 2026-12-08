// Calls to the HostelHub server with the signed-in user's token.
import { supabase } from "./supabase";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Where the API lives. Empty = same address (local dev, Node hosting). Hosted builds point at the Supabase function. */
export const API_BASE = __API_BASE__;

/** Run the Supabase function in the database's region (Tokyo): every request makes several database trips. */
export const apiUrl = (path: string) => {
  if (!API_BASE || !__API_REGION__) return API_BASE + path;
  return `${API_BASE}${path}${path.includes("?") ? "&" : "?"}forceFunctionRegion=${__API_REGION__}`;
};

export async function token() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function api<T = { ok: true }>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (init.auth !== false) {
    const t = await token();
    if (t) headers.authorization = `Bearer ${t}`;
  }
  let res: Response;
  try {
    res = await fetch(apiUrl(path), { method: init.method ?? (init.body ? "POST" : "GET"), headers, body: init.body ? JSON.stringify(init.body) : undefined, signal: init.signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "No connection. Check your internet and try again.");
  }
  if (res.status === 204) return null as T;
  let json: { ok?: boolean; error?: string } | null = null;
  try {
    json = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    if (!json?.error && [502, 503, 504].includes(res.status)) throw new ApiError(0, "Can't reach the HostelHub server. If you're running it yourself, check that the API started (npm run dev) and try again.");
    throw new ApiError(res.status, json?.error ?? (res.status >= 500 ? "The server had a problem. Try again in a moment." : "Request failed."));
  }
  return json as T;
}
