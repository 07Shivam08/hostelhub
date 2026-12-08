// Browser test: drives a real (headless) Chrome through sign-up, hostel setup, joining as a student,
// and every page of each role, failing on any crash, error screen or console error.
// Usage: UI_BASE=https://hostelhub-sand.vercel.app npx tsx scripts/ui-test.ts   (default http://localhost:5173)
// Creates throwaway accounts (hh-ui-*@example.com) and a test hostel, and deletes them at the end.
process.loadEnvFile(".env");
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const BASE = process.env.UI_BASE ?? "http://localhost:5173";
const SHOTS = process.env.UI_SHOTS ?? join(tmpdir(), "hh-ui-shots");
const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const run = Math.random().toString(36).slice(2, 7);
const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const problems: string[] = [];
const emails: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function check(label: string, ok: unknown, extra?: unknown) {
  if (ok) console.log(`  ok   ${label}`);
  else {
    failures++;
    console.log(`  FAIL ${label}`, extra ?? "");
  }
}

async function newPage(browser: Browser, who: string) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1366, height: 860 });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: process.env.UI_THEME ?? "light" }]);
  page.on("pageerror", (e) => problems.push(`[${who}] page error: ${(e as Error).message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/favicon|Failed to load resource: the server responded with a status of 40[134]/.test(m.text())) problems.push(`[${who}] console: ${m.text().slice(0, 400)}`);
  });
  return page;
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: join(SHOTS, `${name}.png`) as `${string}.png` });
}

/** Fails if the error screen is showing. */
async function assertNoCrash(page: Page, label: string) {
  const text = await page.evaluate(() => document.body.innerText);
  const crashed = /Something went wrong on our side/.test(text);
  if (crashed) {
    const ref = text.match(/ERR-[A-Z0-9]{4}/)?.[0];
    await shot(page, `crash-${label.replace(/\W+/g, "-")}`);
    check(`${label}: no error screen`, false, ref);
  } else check(`${label}: no error screen`, true);
  return !crashed;
}

async function typeInto(page: Page, selector: string, text: string) {
  await page.waitForSelector(selector, { visible: true, timeout: 15000 });
  await page.click(selector, { count: 3 });
  await page.type(selector, text);
}

async function clickText(page: Page, text: string, tag = "button") {
  // Steps animate in, so wait for the button to exist and be enabled first.
  await page
    .waitForFunction(
      (t, tg) => ([...document.querySelectorAll(tg)] as HTMLElement[]).some((e) => e.innerText.trim().replace(/\s+/g, " ").startsWith(t) && !(e as HTMLButtonElement).disabled),
      { timeout: 15000 },
      text,
      tag,
    )
    .catch(() => undefined);
  const ok = await page.evaluate(
    (t, tg) => {
      const els = [...document.querySelectorAll(tg)] as HTMLElement[];
      const el = els.find((e) => e.innerText.trim().replace(/\s+/g, " ").startsWith(t) && !(e as HTMLButtonElement).disabled);
      el?.click();
      return !!el;
    },
    text,
    tag,
  );
  if (!ok) throw new Error(`No clickable ${tag} starting with "${text}"`);
}

async function waitForText(page: Page, text: string, timeout = 25000) {
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);
}

async function signUp(page: Page, name: string, email: string) {
  await page.goto(`${BASE}/?mode=signup`, { waitUntil: "networkidle2" });
  await typeInto(page, "#su-name", name);
  await typeInto(page, "#su-email", email);
  await typeInto(page, "#su-pass", `Ui-${run}-pass!`);
  await clickText(page, "Create account");
  emails.push(email);
}

async function visitAll(page: Page, who: string, paths: string[]) {
  for (const p of paths) {
    await page.goto(`${BASE}${p}`, { waitUntil: "networkidle2" });
    await sleep(900);
    await assertNoCrash(page, `${who} ${p}`);
    await shot(page, `${who}${p.replace(/\//g, "_")}`);
  }
}

async function main() {
  console.log(`Testing ${BASE}`);
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-first-run", "--disable-extensions"] });
  try {
    /* ----- Manager: sign up and set up a hostel through the screens ----- */
    console.log("Manager");
    const m = await newPage(browser, "manager");
    await signUp(m, "Ui Manager", `hh-ui-${run}-mgr@example.com`);
    await waitForText(m, "How will you use HostelHub");
    check("sign up lands on the choice screen", true);
    await assertNoCrash(m, "after sign up");
    await shot(m, "01-choose");
    await clickText(m, "I run a hostel");
    await clickText(m, "Continue");
    await typeInto(m, "#h-name", `UI Test Hostel ${run}`);
    await typeInto(m, "#h-phone", "9876543210");
    await clickText(m, "Continue");
    await waitForText(m, "Blocks and rooms");
    await clickText(m, "Add another block");
    await sleep(600);
    await shot(m, "02-blocks");
    await clickText(m, "Continue");
    await waitForText(m, "Fees and review");
    await shot(m, "03-review");
    await clickText(m, "Create hostel");
    await waitForText(m, "is ready");
    check("hostel created, success screen shown", true);
    const joinCode = await m.evaluate(() => document.body.innerText.match(/\b[A-Z2-9]{8}\b/)?.[0] ?? "");
    check("join code shown", /^[A-Z2-9]{8}$/.test(joinCode), joinCode);
    await shot(m, "04-ready");
    await clickText(m, "Open my dashboard");
    await m.waitForFunction(() => location.pathname.startsWith("/manager"), { timeout: 30000 });
    await sleep(1500);
    await assertNoCrash(m, "manager dashboard after setup");
    await shot(m, "05-manager-overview");

    /* ----- Sign out and back in (the reported crash) ----- */
    console.log("Sign out and in again");
    await m.evaluate(() => localStorage.removeItem("hostelhub-auth"));
    await m.goto(`${BASE}/?mode=signin`, { waitUntil: "networkidle2" });
    await typeInto(m, "#si-email", `hh-ui-${run}-mgr@example.com`);
    await typeInto(m, "#si-pass", `Ui-${run}-pass!`);
    await clickText(m, "Sign in");
    await m.waitForFunction(() => location.pathname.startsWith("/manager"), { timeout: 30000 });
    await sleep(1500);
    await assertNoCrash(m, "manager after sign in");
    await visitAll(m, "manager", ["/manager", "/manager/inventory", "/manager/people", "/manager/money", "/manager/complaints", "/manager/settings", "/manager/audit"]);

    /* ----- Warden: invited by the manager, joins through the screens ----- */
    console.log("Warden");
    const API = BASE.includes("localhost") ? BASE : `${process.env.SUPABASE_URL}/functions/v1/hostelhub`;
    const mgrToken = await m.evaluate(() => JSON.parse(localStorage.getItem("hostelhub-auth") ?? "{}").access_token as string);
    const inv = await fetch(`${API}/api/invites`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${mgrToken}` }, body: JSON.stringify({ role: "warden", title: "Chief warden", blockIds: [] }) }).then((r) => r.json());
    check("manager creates a warden invite", /^[A-Z2-9]{10}$/.test(inv.code ?? ""), inv);
    const w = await newPage(browser, "warden");
    await signUp(w, "Ui Warden", `hh-ui-${run}-war@example.com`);
    await waitForText(w, "How will you use HostelHub");
    await clickText(w, "I'm joining a hostel");
    await clickText(w, "Continue");
    await typeInto(w, "#join-code", inv.code);
    await waitForText(w, "You'll join as Chief warden");
    await clickText(w, "Continue");
    await typeInto(w, "#s-phone", "9876500000");
    await clickText(w, "Join");
    await waitForText(w, "Welcome to UI Test Hostel");
    await clickText(w, "Open today's view");
    await w.waitForFunction(() => location.pathname.startsWith("/warden"), { timeout: 30000 });
    await sleep(1500);
    await assertNoCrash(w, "warden after joining");
    await visitAll(w, "warden", ["/warden", "/warden/rooms", "/warden/complaints", "/warden/leave", "/warden/gate", "/warden/notices", "/gate"]);

    /* ----- Student: sign up, join with the code, profile steps ----- */
    console.log("Student");
    const s = await newPage(browser, "student");
    await signUp(s, "Ui Student", `hh-ui-${run}-stu@example.com`);
    await waitForText(s, "How will you use HostelHub");
    await clickText(s, "I'm joining a hostel");
    await clickText(s, "Continue");
    await typeInto(s, "#join-code", joinCode);
    await waitForText(s, "You'll join as a student");
    await shot(s, "05b-code");
    await clickText(s, "Continue");
    await sleep(400);
    await shot(s, "06a-about");
    await typeInto(s, "#p-roll", `UI-${run}`);
    await typeInto(s, "#p-course", "B.Tech CSE");
    await s.evaluate(() => {
      const el = document.querySelector<HTMLInputElement>("#p-dob")!;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(el, "2005-04-12");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await typeInto(s, "#p-phone", "9123456780");
    await clickText(s, "Continue");
    await waitForText(s, "Their mobile number");
    await sleep(600);
    await shot(s, "06b-parent");
    await typeInto(s, "#p-pname", "Ui Parent");
    await typeInto(s, "#p-pphone", "9123456781");
    await clickText(s, "Continue");
    await waitForText(s, "How you live");
    await sleep(600);
    await shot(s, "06-habits");
    await clickText(s, "Join hostel");
    await waitForText(s, "You're in");
    await clickText(s, "Find my bed");
    await s.waitForFunction(() => location.pathname.startsWith("/student"), { timeout: 30000 });
    await sleep(1500);
    await assertNoCrash(s, "student home after joining");
    await visitAll(s, "student", ["/student", "/student/find", "/student/complaints", "/student/leave", "/student/visitors", "/student/payments", "/student/mess", "/student/profile"]);

    /* ----- Book a bed through the floor map ----- */
    console.log("Booking");
    await s.goto(`${BASE}/student/find`, { waitUntil: "networkidle2" });
    await sleep(1000);
    const held = await s.evaluate(() => {
      const bed = [...document.querySelectorAll("button")].find((b) => /free|Bed [A-C]/i.test(b.getAttribute("aria-label") ?? "") && !b.disabled);
      bed?.click();
      return bed?.getAttribute("aria-label") ?? null;
    });
    check("a free bed is clickable on the floor map", !!held, held);
    await sleep(800);
    await shot(s, "07-bed-picked");
    await assertNoCrash(s, "after picking a bed");

    /* ----- Warden pages via manager role are covered; parent page ----- */
    await visitAll(s, "public", ["/consent/notarealtoken123456", "/join/ABCD2345", "/reset-password"]);
  } finally {
    await browser.close();
  }
}

async function cleanup() {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  await db.query("delete from hostelhub.hostels where name like $1", [`UI Test Hostel ${run}`]);
  await db.end();
  const { data } = await admin.auth.admin.listUsers({ perPage: 200 });
  for (const u of data.users.filter((x) => emails.includes(x.email ?? ""))) await admin.auth.admin.deleteUser(u.id);
  console.log(`Cleaned up test hostel and ${emails.length} test accounts. Screenshots: ${SHOTS}`);
}

main()
  .catch((e) => {
    failures++;
    console.error("STOPPED:", (e as Error).message);
  })
  .finally(async () => {
    if (problems.length) {
      console.log("\nBrowser errors:");
      for (const p of [...new Set(problems)].slice(0, 30)) console.log("  " + p);
    }
    await cleanup().catch((e) => console.error("cleanup failed", e.message));
    console.log(failures || problems.length ? `\n${failures} failed check(s), ${problems.length} browser error(s)` : "\nAll UI checks passed");
    process.exit(failures || problems.length ? 1 : 0);
  });
