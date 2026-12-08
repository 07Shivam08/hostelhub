// AI client. Every function returns a usable answer even when AI is off, slow or refused:
// it falls back to the built-in rules and says so via `source`.
import { rulebook } from "./rulebook";
import { CATEGORY_LABEL, triageByRules } from "./rules";
import { api, API_BASE } from "./api";
import type { ComplaintCategory, Habits, Priority, Settings } from "./types";

export type Source = "ai" | "rules";

export interface ServerInfo {
  ai: boolean;
  provider?: string;
  payments?: { provider: "razorpay"; test: boolean } | null;
}

let health: Promise<ServerInfo> | null = null;

export function aiStatus(): Promise<ServerInfo> {
  health ??= fetch(`${API_BASE}/api/health`)
    .then((r) => (r.ok ? r.json() : { ai: false }))
    .catch(() => ({ ai: false }));
  return health;
}

/** One AI call through our server (it holds the key and the daily budget). null = use the rules. */
async function callAi<T>(path: string, body: unknown, timeoutMs = 15_000): Promise<T | null> {
  const status = await aiStatus();
  if (!status.ai) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const json = await api<{ ok: boolean; data?: T }>(`/api/ai/${path}`, { body, signal: ctrl.signal });
    return json?.ok ? (json.data as T) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** Replace phone numbers and names with tokens before anything leaves the device. */
export function maskPersonal(text: string, names: string[] = []) {
  let out = text.replace(/(\+?91[\s-]?)?[6-9]\d{9}/g, "[PHONE]").replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, "[ID]");
  names.forEach((n, i) => {
    for (const part of n.split(" ").filter((p) => p.length > 2)) out = out.replace(new RegExp(`\\b${part}\\b`, "gi"), `[P${i + 1}]`);
  });
  return out;
}

/* ---------------- Complaint triage ---------------- */

export interface Triage {
  category: ComplaintCategory;
  priority: Priority;
  title: string;
  safety: boolean;
  source: Source;
}

export async function triageComplaint(description: string, hasPhoto: boolean): Promise<Triage> {
  const ai = await callAi<{ category: ComplaintCategory; priority: Priority; title: string; safety: boolean }>("triage", {
    text: maskPersonal(description),
    hasPhoto,
  });
  if (ai && ai.category in CATEGORY_LABEL && ["P1", "P2", "P3", "P4"].includes(ai.priority)) return { ...ai, source: "ai" };
  const r = triageByRules(description);
  return { ...r, safety: r.priority === "P1", source: "rules" };
}

/* ---------------- Ask HostelHub ---------------- */

export interface Answer {
  text: string;
  cites: { id: string; title: string }[];
  action?: { label: string; to: string };
  source: Source;
}

const ACTIONS: { re: RegExp; label: string; to: string }[] = [
  { re: /\b(leave|go home|outing|pass)\b/i, label: "Apply for leave", to: "/student/leave" },
  { re: /\b(visitor|guest|visit)\b/i, label: "Register a visitor", to: "/student/visitors" },
  { re: /\b(pay|bill|fee|rent|due)\b/i, label: "Open payments", to: "/student/payments" },
  { re: /\b(complain|broken|repair|leak|not working)\b/i, label: "Report a problem", to: "/student/complaints" },
  { re: /\b(room|swap|shift|bed|waitlist)\b/i, label: "Open my room", to: "/student/room" },
];

export async function askHostelHub(question: string, facts: string[], settings: Settings): Promise<Answer> {
  const action = ACTIONS.find((a) => a.re.test(question));
  const ai = await callAi<{ answer: string; cites: string[]; unknown: boolean }>("ask", {
    question: maskPersonal(question),
    facts: facts.slice(0, 30).map((f) => maskPersonal(f).slice(0, 300)),
  });
  const sections = rulebook(settings);
  if (ai) {
    return {
      text: ai.answer,
      cites: ai.cites.map((id) => sections.find((s) => s.id === id)).filter(Boolean).map((s) => ({ id: s!.id, title: s!.title })),
      action: ai.unknown ? undefined : action,
      source: "ai",
    };
  }
  // Fallback: keyword search over the rulebook, plus the student's own facts.
  const q = question.toLowerCase();
  const scored = sections
    .map((s) => ({ s, score: s.keywords.reduce((n, k) => n + (q.includes(k) ? k.length : 0), 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const factHit = facts.find((f) => {
    const key = f.split(":")[0].toLowerCase();
    return key.split(" ").some((w) => w.length > 3 && q.includes(w));
  });
  if (!scored.length && !factHit) {
    return {
      text: "I couldn't find that in the hostel rules. Ask your warden and they'll reply in the app.",
      cites: [],
      source: "rules",
    };
  }
  const top = scored[0]?.s;
  return {
    text: [factHit, top?.text].filter(Boolean).join("\n\n"),
    cites: top ? [{ id: top.id, title: top.title }] : [],
    action,
    source: "rules",
  };
}

/* ---------------- Warden brief ---------------- */

export interface BriefFacts {
  pendingLeaves: number;
  emergencyLeaves: number;
  parentTimeouts: number;
  overdueStudents: string[];
  slaBreaches: number;
  openIncidents: { title: string; reports: number }[];
  pendingBookings: number;
  swapsReady: number;
  expectedVisitors: number;
  lunchForecast: number;
  awayToday: number;
}

/** Every number in an AI sentence must exist in the facts, or the brief falls back. */
export function numbersAreGrounded(lines: string[], facts: BriefFacts) {
  const allowed = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "number") allowed.add(String(v));
    else if (typeof v === "string") (v.match(/\d+/g) ?? []).forEach((n) => allowed.add(n));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(facts);
  allowed.add("1");
  return lines.every((l) => (l.match(/\d+/g) ?? []).every((n) => allowed.has(n)));
}

export function briefByRules(f: BriefFacts): string[] {
  const lines: string[] = [];
  if (f.pendingLeaves) lines.push(`${f.pendingLeaves} leave ${f.pendingLeaves === 1 ? "request needs" : "requests need"} you${f.emergencyLeaves ? `, ${f.emergencyLeaves} marked emergency` : ""}${f.parentTimeouts ? `, ${f.parentTimeouts} where the parent didn't reply` : ""}.`);
  if (f.overdueStudents.length) lines.push(`Not back on time: ${f.overdueStudents.join(", ")}. Parents have been told.`);
  if (f.slaBreaches) lines.push(`${f.slaBreaches} ${f.slaBreaches === 1 ? "complaint is" : "complaints are"} past the fix-by time.`);
  f.openIncidents.slice(0, 1).forEach((i) => lines.push(`${i.title}: ${i.reports} reports grouped into 1 incident.`));
  if (f.pendingBookings || f.swapsReady) lines.push(`${f.pendingBookings} room ${f.pendingBookings === 1 ? "booking" : "bookings"} and ${f.swapsReady} ${f.swapsReady === 1 ? "swap" : "swaps"} waiting for approval.`);
  lines.push(`Lunch forecast: ${f.lunchForecast} plates (${f.awayToday} students away).`);
  return lines.slice(0, 5);
}

export async function wardenBrief(f: BriefFacts): Promise<{ lines: string[]; source: Source }> {
  const ai = await callAi<{ lines: string[] }>("brief", { facts: f });
  if (ai && ai.lines.length && ai.lines.length <= 6 && numbersAreGrounded(ai.lines, f)) return { lines: ai.lines, source: "ai" };
  return { lines: briefByRules(f), source: "rules" };
}

/* ---------------- Meal feedback digest ---------------- */

export interface Theme {
  theme: string;
  count: number;
  meal: string;
  tone: "bad" | "good";
}

export function digestByRules(comments: { meal: string; comment: string }[]): Theme[] {
  const map = new Map<string, Theme>();
  for (const c of comments) {
    const key = `${c.meal}:${c.comment.toLowerCase().replace(/\bagain\b/g, "").replace(/[^a-z ]/g, "").trim()}`;
    const good = /\b(good|great|nice|tasty|loved)\b/i.test(c.comment);
    const t = map.get(key) ?? { theme: c.comment.replace(/\s+again$/i, ""), count: 0, meal: c.meal, tone: good ? "good" : "bad" };
    t.count++;
    map.set(key, t);
  }
  return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 6);
}

export async function mealDigest(comments: { meal: string; comment: string }[]): Promise<{ themes: Theme[]; source: Source }> {
  if (comments.length === 0) return { themes: [], source: "rules" };
  const ai = await callAi<{ themes: Theme[] }>("digest", { comments: comments.slice(0, 300) });
  if (ai && ai.themes.length) return { themes: ai.themes.slice(0, 6), source: "ai" };
  return { themes: digestByRules(comments), source: "rules" };
}

/* ---------------- Roommate note conflicts ---------------- */

const NOTE_CONFLICTS: [RegExp, RegExp, string][] = [
  [/light sleeper|quiet/i, /guitar|music|late|night owl|coding|gaming|games/i, "One is a light sleeper; the other is up late or plays music"],
  [/allerg|dust/i, /pet|smok/i, "Allergy concern"],
  [/early gym|early/i, /night owl|late/i, "Very different mornings"],
];

export function noteConflict(a?: string, b?: string) {
  if (!a || !b) return undefined;
  for (const [x, y, why] of NOTE_CONFLICTS) if ((x.test(a) && y.test(b)) || (x.test(b) && y.test(a))) return why;
  return undefined;
}

export function habitSummary(h: Habits) {
  const sleep = { early: "sleeps early", normal: "sleeps around midnight", late: "sleeps late" }[h.sleep];
  const study = { silent: "studies in silence", music: "studies with music", group: "likes group study" }[h.study];
  const tidy = h.tidiness >= 4 ? "very tidy" : h.tidiness === 3 ? "fairly tidy" : "relaxed about tidiness";
  return `${sleep}, ${study}, ${tidy}`;
}

/* ---------------- Repeat-fault insight ---------------- */

export interface FaultCluster {
  fixture: string;
  rooms: string[];
  count: number;
  category: ComplaintCategory;
  avgRating: number | null;
  complaintIds: string[];
}

export async function insightText(c: FaultCluster): Promise<{ text: string; source: Source }> {
  const ai = await callAi<{ text: string }>("insight", { cluster: c });
  if (ai?.text && numbersAreGrounded([ai.text], { ...c, rooms: c.rooms } as unknown as BriefFacts)) return { text: ai.text, source: "ai" };
  return {
    text: `${c.rooms.join(", ")} share the ${c.fixture.split("-").slice(1).join(" ")} and logged ${c.count} ${CATEGORY_LABEL[c.category].toLowerCase()} complaints in 30 days. Patching each room hasn't stopped it. Replacing the shared fixture should end these repeat visits.`,
    source: "rules",
  };
}
