// Times the real signed-in requests against the live function, in its default region and pinned to the DB region.
process.loadEnvFile(".env");
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
const F = `${process.env.SUPABASE_URL}/functions/v1/hostelhub`;
const run = Math.random().toString(36).slice(2, 7);
const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const email = `hh-bench-${run}@example.com`;
let uid = "", hostelId = "";
const t = async (label: string, url: string, token: string, body?: unknown) => {
  const s = performance.now();
  const r = await fetch(url, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  await r.text();
  return Math.round(performance.now() - s);
};
try {
  await fetch(`${F}/api/auth/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Bench", email, password: `B3nch-${run}-x` }) });
  const c = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { data } = await c.auth.signInWithPassword({ email, password: `B3nch-${run}-x` });
  uid = data.user!.id;
  const tok = data.session!.access_token;
  const h = await fetch(`${F}/api/hostels`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tok}` }, body: JSON.stringify({ hostelName: `Bench ${run}`, yourName: "Bench", phone: "9876543210", messMonthly: 300000, blocks: [{ code: "A", name: "A", gender: "M", floors: 3, roomsPerFloor: 8, type: "double", rent: 600000, ac: false, attachedBath: false }, { code: "B", name: "B", gender: "F", floors: 3, roomsPerFloor: 8, type: "double", rent: 600000, ac: false, attachedBath: false }] }) }).then((r) => r.json());
  hostelId = h.hostelId;
  for (const [name, q] of [["default (Mumbai)", ""], ["pinned Tokyo", "?forceFunctionRegion=ap-northeast-1"]] as const) {
    const qs = (p: string) => `${F}${p}${q ? (p.includes("?") ? "&" + q.slice(1) : q) : ""}`;
    const res: Record<string, number[]> = { me: [], state: [], stateUnchanged: [], action: [] };
    for (let i = 0; i < 4; i++) {
      res.me.push(await t("me", qs("/api/me"), tok));
      res.state.push(await t("state", qs("/api/state"), tok));
      res.stateUnchanged.push(await t("state", qs("/api/state?v=999999"), tok));
      res.action.push(await t("action", qs("/api/action"), tok, { name: "markAllRead", args: [[uid]] }));
    }
    console.log(name, Object.fromEntries(Object.entries(res).map(([k, v]) => [k, `${v.join(", ")} ms`])));
  }
} finally {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  if (hostelId) await db.query("delete from hostelhub.hostels where id = $1", [hostelId]);
  await db.end();
  if (uid) await admin.auth.admin.deleteUser(uid);
  console.log("cleaned up");
}
