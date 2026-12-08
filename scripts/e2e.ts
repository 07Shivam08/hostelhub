// End-to-end check against the running API and the real database.
// Creates throwaway accounts (hh-e2e-*@example.com) and a test hostel, runs the main flows, then deletes them.
// Usage: npx tsx scripts/e2e.ts   (API must be running on API_PORT)
process.loadEnvFile(".env");
import { createClient } from "@supabase/supabase-js";
import pg from "pg";

// E2E_API lets the same test run against the Supabase Edge Function, e.g. https://REF.supabase.co/functions/v1/hostelhub
const API = process.env.E2E_API ?? `http://localhost:${process.env.API_PORT ?? 8787}`;
const run = Math.random().toString(36).slice(2, 8);
const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const created: string[] = [];
let hostelId = "";
let failures = 0;

function check(label: string, cond: unknown, extra?: unknown) {
  if (cond) console.log(`  ok   ${label}`);
  else {
    failures++;
    console.log(`  FAIL ${label}`, extra ?? "");
  }
}

async function call<T = any>(path: string, token: string | null, body?: unknown, method?: string): Promise<{ status: number; json: T }> {
  const res = await fetch(API + path, { method: method ?? (body ? "POST" : "GET"), headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const json = res.status === 204 ? null : await res.json().catch(() => null);
  return { status: res.status, json: json as T };
}

async function account(label: string) {
  const email = `hh-e2e-${run}-${label}@example.com`;
  const password = `T3st-${run}-pass`;
  const r = await call("/api/auth/signup", null, { name: `Test ${label}`, email, password });
  check(`sign up ${label}`, r.status === 200, r.json);
  const client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  check(`sign in ${label}`, !error && data.session, error?.message);
  created.push(data.user!.id);
  return data.session!.access_token;
}

const act = (token: string, name: string, ...args: unknown[]) => call("/api/action", token, { name, args });

async function main() {
  console.log("Accounts");
  const mgr = await account("manager");
  const war = await account("warden");
  const stu = await account("student");
  const stu2 = await account("student2");

  const me0 = await call("/api/me", mgr);
  check("new account has no hostel", me0.json.member === null);

  console.log("Hostel setup");
  const h = await call("/api/hostels", mgr, {
    hostelName: `E2E Hostel ${run}`,
    yourName: "Test Manager",
    phone: "9876543210",
    messMonthly: 300000,
    upiId: "testhostel@okhdfcbank",
    blocks: [{ code: "A", name: "Aravali", gender: "M", floors: 2, roomsPerFloor: 3, type: "double", rent: 600000, ac: false, attachedBath: true }],
  });
  check("create hostel", h.status === 200 && h.json.hostelId, h.json);
  hostelId = h.json.hostelId;
  const st = await call("/api/state", mgr);
  check("manager sees 6 rooms, 12 beds", st.json.db.rooms.length === 6 && st.json.db.beds.length === 12, { rooms: st.json.db.rooms.length });
  const v = st.json.version;
  const same = await call(`/api/state?v=${v}`, mgr);
  check("unchanged state returns 204", same.status === 204);

  console.log("Invites and joining");
  const access = await call("/api/hostel/access", mgr);
  check("join code issued", /^[A-Z0-9]{8}$/.test(access.json.joinCode));
  const inv = await call("/api/invites", mgr, { role: "warden", title: "Chief warden", blockIds: [] });
  check("warden invite", /^[A-Z0-9]{10}$/.test(inv.json.code), inv.json);
  const peek = await call(`/api/join/${inv.json.code}`, war);
  check("invite preview", peek.json.role === "warden");
  const wj = await call("/api/join", war, { code: inv.json.code, profile: { name: "Test Warden", phone: "9876500000" } });
  check("warden joins", wj.status === 200, wj.json);
  const reuse = await call("/api/join", stu, { code: inv.json.code, profile: { name: "Sneaky", phone: "9876500001" } });
  check("invite can't be reused", reuse.status === 409, reuse.json);
  const profile = (name: string, roll: string, dob = "2008-03-01") => ({ name, roll, course: "B.Tech CSE", year: 1, gender: "M", dob, phone: "9123456780", parentName: "Parent", parentPhone: "9123456781", habits: { sleep: "early", tidiness: 4, study: "silent", guests: "rarely", diet: "veg" } });
  const sj = await call("/api/join", stu, { code: access.json.joinCode, profile: profile("Test Student", `R-${run}`) });
  check("student joins (under 18)", sj.status === 200, sj.json);
  const sj2 = await call("/api/join", stu2, { code: access.json.joinCode, profile: profile("Other Student", `R2-${run}`, "2003-01-01") });
  check("second student joins", sj2.status === 200, sj2.json);
  const dup = await call("/api/join", stu, { code: access.json.joinCode, profile: profile("Again", `R3-${run}`) });
  check("can't join twice", dup.status === 409);

  console.log("Privacy");
  const sv = (await call("/api/state", stu)).json.db;
  const me = sv.users.find((u: any) => u.role === "student");
  const sid = me.studentId;
  check("student sees only own user record among students", sv.users.filter((u: any) => u.role === "student").length === 1);
  const other = sv.students.find((s: any) => s.id !== sid);
  check("other students are anonymised", other && other.name === "Student" && other.phone === "" && other.parentPhone === "", other);
  check("student can't see audit log", sv.audit.length === 0);

  console.log("Booking");
  const bed = sv.beds.find((b: any) => b.status === "free");
  const forged = await act(stu, "holdBed", other.id, bed.id);
  check("can't book for someone else", forged.json.result?.ok === false, forged.json);
  const hold = await act(stu, "holdBed", sid, bed.id, 80);
  check("hold bed", hold.json.result?.ok, hold.json);
  const bookingId = hold.json.result.bookingId;
  const conf = await act(stu, "confirmBooking", bookingId, "Near the stairs please");
  check("confirm booking", conf.json.result?.ok, conf.json);
  const appr0 = await act(stu, "approveBooking", bookingId);
  check("student can't approve", appr0.json.result?.ok === false);
  const appr = await act(war, "approveBooking", bookingId);
  check("warden approves", appr.json.result?.ok, appr.json);
  const sv2 = (await call("/api/state", stu)).json.db;
  check("student has a bed and a prorated bill", sv2.beds.some((b: any) => b.studentId === sid && b.status === "occupied") && sv2.invoices.length === 1);

  console.log("Complaints");
  const cmp = await act(stu, "createComplaint", { studentId: sid, title: "Tap leaking", description: "The bathroom tap has been dripping all night", category: "plumbing", priority: "P3", aiSource: "rules", aboutWarden: false });
  check("raise complaint", cmp.json.result?.ok, cmp.json);
  const staff = await act(mgr, "addStaff", { name: "Ramesh", trade: "plumbing", phone: "9000000001" });
  check("add staff", staff.json.result?.ok, staff.json);
  const staffId = staff.json.db.staff[0].id;
  const asg = await act(war, "assignComplaint", cmp.json.result.complaintId, staffId);
  check("assign complaint", asg.json.result?.ok, asg.json);
  const res = await act(war, "resolveComplaint", cmp.json.result.complaintId, "Washer replaced");
  check("resolve complaint", res.json.result?.ok);
  const close = await act(stu, "closeComplaint", cmp.json.result.complaintId, 5);
  check("student confirms fix", close.json.result?.ok, close.json);

  console.log("Leave with parent link");
  const from = Date.now() + 3600_000;
  const lv = await act(stu, "applyLeave", { studentId: sid, type: "home", from, to: from + 3 * 86400_000, destination: "Jaipur", reason: "Festival" });
  check("apply leave", lv.json.result?.ok, lv.json);
  const sl = lv.json.db.leaves[0];
  check("student never receives the parent token", sl.parentToken === undefined && sl.status === "awaiting_parent");
  const wl = (await call("/api/state", war)).json.db.leaves.find((l: any) => l.id === lv.json.result.leaveId);
  check("warden has the parent link", typeof wl.parentToken === "string");
  const sent = await act(war, "markParentLinkSent", wl.id, "whatsapp");
  check("mark link sent", sent.json.result?.ok);
  const pc = await call(`/api/public/consent/${wl.parentToken}`, null);
  check("parent page loads without login", pc.status === 200 && pc.json.destination === "Jaipur", pc.json);
  const pd = await call(`/api/public/consent/${wl.parentToken}`, null, { approve: true });
  check("parent approves", pd.status === 200, pd.json);
  const pd2 = await call(`/api/public/consent/${wl.parentToken}`, null, { approve: true });
  check("parent link is single use", pd2.status === 404);
  const dl = await act(war, "decideLeave", wl.id, true);
  check("warden approves leave", dl.json.result?.ok, dl.json);
  const pass = (await call("/api/state", stu)).json.db.leaves.find((l: any) => l.id === wl.id);
  check("student gets a gate pass", typeof pass.passSecret === "string" && pass.status === "approved");

  console.log("UPI payment");
  const inv1 = sv2.invoices[0];
  const bad = await act(stu, "payInvoice", inv1.id, "123");
  check("bad UTR refused", bad.json.result?.ok === false);
  const pay = await act(stu, "payInvoice", inv1.id, "123456789012");
  check("submit UTR", pay.json.result?.ok, pay.json);
  const again = await act(stu, "payInvoice", inv1.id, "123456789012");
  check("double submit is idempotent", again.json.result?.reused === true);
  const ver0 = await act(war, "verifyPayment", pay.json.result.paymentId, true);
  check("warden can't confirm money", ver0.json.result?.ok === false);
  const ver = await act(mgr, "verifyPayment", pay.json.result.paymentId, true);
  check("manager confirms payment", ver.json.result?.ok, ver.json);
  const led = (await call("/api/state", stu)).json.db.ledger;
  check("ledger has the payment", led.some((l: any) => l.kind === "payment"));

  console.log("Razorpay (test mode)");
  const health = await call("/api/health", null);
  if (health.json.payments) {
    const inv2 = (await act(mgr, "generateInvoices", "2099-01")).json;
    check("generate next bills", inv2.result?.ok, inv2);
    const bill = (await call("/api/state", stu)).json.db.invoices.find((i: any) => i.period === "2099-01");
    const ord = await call("/api/pay/order", stu, { invoiceId: bill.id });
    check("create Razorpay order for own bill", ord.status === 200 && ord.json.orderId?.startsWith("order_") && ord.json.amount > 0, ord.json);
    const notMine = await call("/api/pay/order", stu2, { invoiceId: bill.id });
    check("can't open an order for someone else's bill", notMine.status === 404 || notMine.status === 403, notMine.status);
    const forged = await call("/api/pay/verify", stu, { orderId: ord.json.orderId, paymentId: "pay_FAKE000000001", signature: "0".repeat(64) });
    check("forged signature refused", forged.status === 400, forged.json);
    const crypto = await import("node:crypto");
    const sig = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!).update(`${ord.json.orderId}|pay_FAKE000000001`).digest("hex");
    const unpaid = await call("/api/pay/verify", stu, { orderId: ord.json.orderId, paymentId: "pay_FAKE000000001", signature: sig });
    check("valid signature but no real payment refused", unpaid.status === 400, unpaid.json);
    const directly = await act(stu, "recordGatewayPayment", { invoiceId: bill.id, amount: 1, ref: "pay_x", orderId: "o", method: "upi" });
    check("browser can't record a gateway payment itself", directly.status === 400, directly.json);
  } else console.log("  skip (no Razorpay keys)");

  console.log("AI");
  const tri = await call("/api/ai/triage", stu, { text: "pankha nahi chal raha aur switch se chingari aa rahi hai", hasPhoto: false });
  check("AI triage answers (Hinglish, sparks → P1)", tri.json.ok && tri.json.data.priority === "P1", tri.json);

  console.log("Access removal");
  const stuUser = (await call("/api/state", mgr)).json.db.users.find((u: any) => u.studentId === sid);
  const rm = await act(mgr, "removeMember", stuUser.id);
  check("manager removes student", rm.json.result?.ok, rm.json);
  const gone = await call("/api/state", stu);
  check("removed student loses access", gone.status === 403, gone.status);
}

async function cleanup() {
  if (process.env.KEEP) {
    console.log(`KEEP set: left hostel ${hostelId} and ${created.length} accounts. Remove with: npx tsx scripts/e2e.ts --cleanup ${hostelId} ${created.join(" ")}`);
    return;
  }
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  if (hostelId) await db.query("delete from hostelhub.hostels where id = $1", [hostelId]); // cascades to every hostelhub table
  await db.end();
  for (const id of created) await admin.auth.admin.deleteUser(id);
  console.log(`Cleaned up test hostel and ${created.length} test accounts.`);
}

if (process.argv[2] === "--cleanup") {
  hostelId = process.argv[3];
  created.push(...process.argv.slice(4));
  cleanup().then(() => process.exit(0));
} else main()
  .catch((e) => {
    failures++;
    console.error(e);
  })
  .finally(async () => {
    await cleanup();
    console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
    process.exit(failures ? 1 : 0);
  });
