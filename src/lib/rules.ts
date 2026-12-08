// Pure business rules. No React, no store: everything here is easy to test and reuse on a server.
import type {
  Bed,
  Block,
  ComplaintCategory,
  Db,
  Habits,
  Invoice,
  LeaveRequest,
  Payment,
  Priority,
  Room,
  Settings,
  Student,
  SwapLeg,
  SwapRequest,
  SwapWant,
  WaitlistEntry,
} from "./types";

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

/* ---------------- Roommate compatibility ---------------- */

export interface Compatibility {
  score: number; // 0–100
  matches: string[];
  clashes: string[];
}

const SLEEP_ORDER = { early: 0, normal: 1, late: 2 } as const;
const GUEST_ORDER = { rarely: 0, sometimes: 1, often: 2 } as const;

export function habitCompatibility(a: Habits, b: Habits): Compatibility {
  const matches: string[] = [];
  const clashes: string[] = [];
  let score = 0;

  const sleepGap = Math.abs(SLEEP_ORDER[a.sleep] - SLEEP_ORDER[b.sleep]);
  score += [30, 15, 0][sleepGap];
  if (sleepGap === 0) matches.push(`Both sleep ${a.sleep === "late" ? "late" : a.sleep === "early" ? "early" : "around midnight"}`);
  if (sleepGap === 2) clashes.push("Early sleeper with a late sleeper");

  const tidyGap = Math.abs(a.tidiness - b.tidiness);
  score += [25, 18, 8, 0, 0][tidyGap];
  if (tidyGap <= 1) matches.push("Similar about tidiness");
  if (tidyGap >= 3) clashes.push("Very different about tidiness");

  if (a.study === b.study) {
    score += 20;
    matches.push(a.study === "silent" ? "Both study in silence" : a.study === "music" ? "Both study with music" : "Both like group study");
  } else if ((a.study === "silent" && b.study === "music") || (a.study === "music" && b.study === "silent")) {
    score += 5;
    clashes.push("Silent study vs music");
  } else score += 10;

  const guestGap = Math.abs(GUEST_ORDER[a.guests] - GUEST_ORDER[b.guests]);
  score += [15, 8, 0][guestGap];
  if (guestGap === 2) clashes.push("Rarely vs often has guests");

  if (a.diet === b.diet) {
    score += 10;
    matches.push(a.diet === "veg" ? "Both vegetarian" : "Same diet");
  } else if (a.diet === "egg" || b.diet === "egg") score += 7;
  else score += 3;

  return { score, matches, clashes };
}

/** Average compatibility between a student and the current occupants of a room. */
export function roomCompatibility(me: Habits, occupants: Habits[]): Compatibility | null {
  if (occupants.length === 0) return null;
  const parts = occupants.map((o) => habitCompatibility(me, o));
  const score = Math.round(parts.reduce((s, p) => s + p.score, 0) / parts.length);
  const uniq = (xs: string[]) => [...new Set(xs)];
  return {
    score,
    matches: uniq(parts.flatMap((p) => p.matches)).slice(0, 3),
    clashes: uniq(parts.flatMap((p) => p.clashes)).slice(0, 3),
  };
}

export function compatibilityLabel(score: number): { label: string; tone: "good" | "ok" | "poor" } {
  if (score >= 75) return { label: "Great match", tone: "good" };
  if (score >= 55) return { label: "Good match", tone: "ok" };
  return { label: "Some clashes", tone: "poor" };
}

/* ---------------- True monthly cost ---------------- */

export function dailyMessRate(settings: Settings) {
  return Math.round(settings.messMonthly / 30);
}

/** Rebate earned for one stretch away from the hostel, from actual gate scans. */
export function rebateForStay(outAt: number, inAt: number, settings: Settings) {
  const days = Math.floor((inAt - outAt) / DAY);
  if (days < settings.rebateMinDays) return { days, amount: 0 };
  return { days, amount: days * dailyMessRate(settings) };
}

/** Typical days away per month from the student's own leave history (approved + returned). */
export function typicalDaysAway(leaves: LeaveRequest[], studentId: string, now: number) {
  const recent = leaves.filter(
    (l) => l.studentId === studentId && l.status === "returned" && l.outAt && l.inAt && l.inAt > now - 120 * DAY,
  );
  const days = recent.reduce((s, l) => s + Math.floor((l.inAt! - l.outAt!) / DAY), 0);
  return Math.round(days / 4);
}

export function trueMonthlyCost(room: Room, settings: Settings, daysAwayPerMonth: number) {
  const rebateDays = daysAwayPerMonth >= settings.rebateMinDays ? daysAwayPerMonth : 0;
  const rebate = rebateDays * dailyMessRate(settings);
  return { rent: room.rent, mess: settings.messMonthly, rebate, total: room.rent + settings.messMonthly - rebate };
}

/* ---------------- Matching beds to wants ---------------- */

export function roomMatchesWant(room: Room, want: SwapWant) {
  if (want.roomId && want.roomId !== room.id) return false;
  if (want.blockId && want.blockId !== room.blockId) return false;
  if (want.floor !== undefined && want.floor !== room.floor) return false;
  if (want.roomType && want.roomType !== room.type) return false;
  if (want.ac !== undefined && want.ac !== room.ac) return false;
  return true;
}

export function waitlistMatches(entry: WaitlistEntry, room: Room, block: Block, student: Student) {
  if (block.gender !== student.gender) return false;
  if (entry.blockId && entry.blockId !== room.blockId) return false;
  if (entry.roomType && entry.roomType !== room.type) return false;
  if (entry.acOnly && !room.ac) return false;
  if (entry.maxRent && room.rent > entry.maxRent) return false;
  return true;
}

/** Medical first, then oldest. */
export function waitlistOrder(a: WaitlistEntry, b: WaitlistEntry) {
  if (a.priority !== b.priority) return a.priority === "medical" ? -1 : 1;
  return a.createdAt - b.createdAt;
}

/* ---------------- Swap cycles (2-way and 3-way) ---------------- */

/**
 * Builds a "wants" graph: an edge X→Y means Y's current room satisfies X's wish.
 * Every cycle of length 2 or 3 is a swap where everyone gets what they asked for.
 */
export function findSwapCycles(
  requests: SwapRequest[],
  beds: Bed[],
  rooms: Room[],
  blocks: Block[],
  students: Student[],
): { legs: SwapLeg[]; requestIds: string[] }[] {
  const open = requests.filter((r) => r.status === "open");
  const bedById = new Map(beds.map((b) => [b.id, b]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const blockById = new Map(blocks.map((b) => [b.id, b]));
  const studentById = new Map(students.map((s) => [s.id, s]));

  const wants = (x: SwapRequest, y: SwapRequest) => {
    if (x.studentId === y.studentId) return false;
    const yBed = bedById.get(y.fromBedId);
    const yRoom = yBed && roomById.get(yBed.roomId);
    const yBlock = yRoom && blockById.get(yRoom.blockId);
    const xs = studentById.get(x.studentId);
    if (!yRoom || !yBlock || !xs || yBlock.gender !== xs.gender) return false;
    const xBed = bedById.get(x.fromBedId);
    if (xBed && xBed.roomId === yRoom.id) return false; // same room, pointless
    return roomMatchesWant(yRoom, x.want);
  };

  const out: { legs: SwapLeg[]; requestIds: string[] }[] = [];
  const seen = new Set<string>();
  const key = (ids: string[]) => [...ids].sort().join("|");
  const legsFor = (cycle: SwapRequest[]) =>
    cycle.map((r, i) => ({ studentId: r.studentId, fromBedId: r.fromBedId, toBedId: cycle[(i + 1) % cycle.length].fromBedId }));

  for (const a of open)
    for (const b of open) {
      if (!wants(a, b)) continue;
      if (wants(b, a)) {
        const k = key([a.id, b.id]);
        if (!seen.has(k)) {
          seen.add(k);
          out.push({ legs: legsFor([a, b]), requestIds: [a.id, b.id] });
        }
      }
      for (const c of open) {
        if (c.id === a.id || c.id === b.id) continue;
        if (wants(b, c) && wants(c, a)) {
          const k = key([a.id, b.id, c.id]);
          if (!seen.has(k)) {
            seen.add(k);
            out.push({ legs: legsFor([a, b, c]), requestIds: [a.id, b.id, c.id] });
          }
        }
      }
    }
  // Prefer 2-way swaps, and never reuse a request in two proposals.
  out.sort((x, y) => x.legs.length - y.legs.length);
  const used = new Set<string>();
  return out.filter((c) => {
    if (c.requestIds.some((id) => used.has(id))) return false;
    c.requestIds.forEach((id) => used.add(id));
    return true;
  });
}

/* ---------------- Complaints ---------------- */

export function slaDueAt(priority: Priority, from: number, settings: Settings) {
  return from + settings.sla[priority].fixMin * MIN;
}

const CATEGORY_WORDS: [ComplaintCategory, RegExp][] = [
  ["plumbing", /\b(tap|leak|water|pipe|flush|toilet|drain|geyser|shower|bathroom|nal|paani|pani)\b/i],
  ["electrical", /\b(switch|spark|light|fan|socket|plug|power|bulb|tube ?light|wire|shock|bijli|ac)\b/i],
  ["wifi", /\b(wi-?fi|internet|network|router|lan|net)\b/i],
  ["furniture", /\b(bed|chair|table|cupboard|almirah|door|window|lock|mattress|shelf)\b/i],
  ["cleaning", /\b(clean|dirty|garbage|dust|smell|washroom|sweep|kachra)\b/i],
  ["pest", /\b(rat|mouse|cockroach|bed ?bug|mosquito|lizard|termite|pest)\b/i],
  ["security", /\b(theft|stolen|stranger|harass|unsafe|cctv|guard)\b/i],
  ["mess", /\b(food|mess|dal|roti|rice|meal|breakfast|lunch|dinner|khana)\b/i],
];

const SAFETY = /\b(spark|sparking|shock|smoke|fire|gas|flood|flooding|short circuit|stuck in lift|collapsed|harass)\b/i;
const ESSENTIAL = /\b(no water|no power|no electricity|lock(ed)? (broken|not working)|door (broken|won'?t lock)|toilet (blocked|choked)|geyser)\b/i;

export function triageByRules(text: string): {
  category: ComplaintCategory;
  priority: Priority;
  title: string;
} {
  const category = CATEGORY_WORDS.find(([, re]) => re.test(text))?.[0] ?? "other";
  const priority: Priority = SAFETY.test(text) ? "P1" : ESSENTIAL.test(text) ? "P2" : category === "furniture" || category === "other" ? "P4" : "P3";
  const clean = text.replace(/\s+/g, " ").trim();
  const first = clean.split(/[.!?\n]/)[0] ?? clean;
  const title = first.length > 48 ? first.slice(0, 46).trimEnd() + "…" : first;
  return { category, priority, title: title.charAt(0).toUpperCase() + title.slice(1) };
}

export const CATEGORY_LABEL: Record<ComplaintCategory, string> = {
  plumbing: "Plumbing",
  electrical: "Electrical",
  wifi: "Wi-Fi",
  furniture: "Furniture",
  cleaning: "Cleaning",
  pest: "Pests",
  security: "Security",
  mess: "Mess",
  other: "Other",
};

/* ---------------- Leave ---------------- */

export function ageOn(dob: string, now: number) {
  const d = new Date(dob);
  const n = new Date(now);
  let age = n.getFullYear() - d.getFullYear();
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) age--;
  return age;
}

export function needsParentConsent(student: Student, settings: Settings, type: string, now: number) {
  if (type === "emergency") return false;
  if (ageOn(student.dob, now) < 18) return true;
  return settings.parentConsentForAdults;
}

export function overlappingLeave(leaves: LeaveRequest[], studentId: string, from: number, to: number) {
  return leaves.find(
    (l) =>
      l.studentId === studentId &&
      !["rejected", "cancelled", "returned"].includes(l.status) &&
      l.from < to &&
      from < l.to,
  );
}

/** A leave that is out past its end + grace. */
export function isOverdue(l: LeaveRequest, settings: Settings, now: number) {
  return l.status === "out" && now > l.to + settings.lateGraceMinutes * MIN;
}

/* ---------------- Rotating pass code ---------------- */

/** 6-digit code that changes every 30 s. Real build: Ed25519-signed QR; here: deterministic hash. */
export function passCode(secret: string, now: number, windowMs = 30_000) {
  const slot = Math.floor(now / windowMs);
  let h = 2166136261;
  const s = `${secret}:${slot}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return String(Math.abs(h) % 1_000_000).padStart(6, "0");
}

/** Accepts the current and previous window, so a code scanned at the boundary still works. */
export function verifyPassCode(secret: string, code: string, now: number) {
  return passCode(secret, now) === code || passCode(secret, now - 30_000) === code;
}

/* ---------------- Money ---------------- */

export function invoiceTotal(inv: Invoice) {
  return inv.lines.reduce((s, l) => s + l.amount, 0);
}

export function paidAgainst(invoiceId: string, payments: Payment[]) {
  return payments.filter((p) => p.invoiceId === invoiceId && p.status === "captured").reduce((s, p) => s + p.amount, 0);
}

export function invoiceState(inv: Invoice, payments: Payment[], now: number) {
  const total = invoiceTotal(inv);
  const paid = paidAgainst(inv.id, payments);
  const verifying = payments.some((p) => p.invoiceId === inv.id && p.status === "verifying");
  const due = Math.max(0, total - paid);
  const status = due === 0 ? "paid" : verifying ? "verifying" : paid > 0 ? "part_paid" : now > inv.dueAt ? "overdue" : "open";
  return { total, paid, due, status } as const;
}

/* ---------------- Lookups ---------------- */

export function bedContext(db: Pick<Db, "beds" | "rooms" | "blocks">, bedId: string) {
  const bed = db.beds.find((b) => b.id === bedId);
  const room = bed && db.rooms.find((r) => r.id === bed.roomId);
  const block = room && db.blocks.find((b) => b.id === room.blockId);
  return { bed, room, block };
}

export function currentBedOf(db: Pick<Db, "beds">, studentId: string) {
  return db.beds.find((b) => b.status === "occupied" && b.studentId === studentId);
}
