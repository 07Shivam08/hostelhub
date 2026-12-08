// The rules engine. Every state change in HostelHub goes through one of these functions.
// The server runs them as the source of truth (inside a per-hostel lock, then saves the diff to Postgres).
// The browser runs the same functions on its copy first, so the UI responds instantly and the gate keeps
// working without network; the server's answer then replaces the local guess.
//
// Rules for code in this file: mutate `db` only after every check has passed, take time from ctx.now,
// and make ids with ctx.id / ctx.code6 / ctx.secret so the server can replay them.
import {
  DAY,
  HOUR,
  MIN,
  bedContext,
  currentBedOf,
  findSwapCycles,
  invoiceState,
  invoiceTotal,
  isOverdue,
  needsParentConsent,
  overlappingLeave,
  rebateForStay,
  slaDueAt,
  verifyPassCode,
  waitlistMatches,
  waitlistOrder,
} from "./rules";
import { clockText, dayTimeText, daysInMonth, periodOf, todayAt, zonedParts, zonedTime, DEFAULT_TZ } from "./time";
import type {
  Complaint,
  ComplaintCategory,
  Db,
  Gender,
  Habits,
  Invoice,
  LeaveRequest,
  LeaveType,
  Notification,
  Priority,
  RoomType,
  Settings,
  Staff,
  SwapWant,
  User,
  WaitlistEntry,
} from "./types";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

export interface Ctx {
  now: number;
  /** User id of whoever is acting, or "system" / "parent" / "gate". */
  actor: string;
  /** New record id like "cmp-Ab3dE9xQ". Replayable: the browser's ids are reused by the server when valid. */
  id(prefix: string): string;
  /** 6-digit code shown to people (visitor codes). Replayable. */
  code6(): string;
  /** Secret token (parent links, gate pass seeds). Never taken from the browser. */
  secret(len: number): string;
}

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export function defaultSettings(hostelName = "My hostel"): Settings {
  return {
    hostelName,
    holdMinutes: 10,
    offerHours: 48,
    parentConsentForAdults: true,
    parentTimeoutHours: 12,
    lateGraceMinutes: 30,
    rebateMinDays: 3,
    messMonthly: 2600_00,
    lateFeePerDay: 50_00,
    visitingFrom: "09:00",
    visitingTo: "19:00",
    aiDailyBudget: 500,
    sla: {
      P1: { respondMin: 30, fixMin: 24 * 60 },
      P2: { respondMin: 120, fixMin: 48 * 60 },
      P3: { respondMin: 24 * 60, fixMin: 5 * 24 * 60 },
      P4: { respondMin: 48 * 60, fixMin: 10 * 24 * 60 },
    },
    timezone: DEFAULT_TZ,
    upiId: "",
    upiName: "",
  };
}

export function emptyDb(settings: Settings = defaultSettings()): Db {
  return {
    version: 0,
    seededAt: 0,
    settings,
    users: [],
    students: [],
    blocks: [],
    rooms: [],
    beds: [],
    bookings: [],
    waitlist: [],
    swapRequests: [],
    swapProposals: [],
    complaints: [],
    incidents: [],
    staff: [],
    leaves: [],
    gateEvents: [],
    visits: [],
    invoices: [],
    payments: [],
    ledger: [],
    ratings: [],
    notices: [],
    notifications: [],
    audit: [],
    aiCallsToday: 0,
    counters: { complaint: 1001, invoice: 1 },
  };
}

/** Collections stored as rows. Order matters only for display; see server/store.ts for sorting. */
export const COLLECTIONS = [
  "users",
  "students",
  "blocks",
  "rooms",
  "beds",
  "bookings",
  "waitlist",
  "swapRequests",
  "swapProposals",
  "complaints",
  "incidents",
  "staff",
  "leaves",
  "gateEvents",
  "visits",
  "invoices",
  "payments",
  "ledger",
  "ratings",
  "notices",
  "notifications",
  "audit",
] as const;
export type CollectionName = (typeof COLLECTIONS)[number];

/* ---------------- helpers (operate on a draft) ---------------- */

const tz = (db: Db) => db.settings.timezone || DEFAULT_TZ;

function audit(db: Db, ctx: Ctx, action: string, detail: string) {
  db.audit.unshift({ id: ctx.id("au"), at: ctx.now, actor: ctx.actor, action, detail });
  if (db.audit.length > 5000) db.audit.length = 5000;
}
function notify(db: Db, ctx: Ctx, userId: string, title: string, body: string, level: Notification["level"] = "today", link?: string) {
  db.notifications.unshift({ id: ctx.id("nf"), userId, title, body, level, at: ctx.now, read: false, link });
  if (db.notifications.length > 5000) db.notifications.length = 5000;
}
const userOfStudent = (db: Db, studentId: string) => db.users.find((u) => u.studentId === studentId)?.id ?? `student:${studentId}`;
const studentName = (db: Db, studentId: string) => db.students.find((s) => s.id === studentId)?.name ?? "Student";
const roomLabel = (db: Db, bedId: string) => {
  const { bed, room } = bedContext(db, bedId);
  return room && bed ? `${room.number} · bed ${bed.label}` : bedId;
};

/** A bed just became free: offer it to the first matching student on the waitlist. */
function offerToWaitlist(db: Db, ctx: Ctx, bedId: string) {
  const { bed, room, block } = bedContext(db, bedId);
  if (!bed || !room || !block || bed.status !== "free") return;
  const next = db.waitlist
    .filter((w) => w.status === "waiting")
    .sort(waitlistOrder)
    .find((w) => {
      const s = db.students.find((x) => x.id === w.studentId);
      return s && !currentBedOf(db, s.id) && waitlistMatches(w, room, block, s);
    });
  if (!next) return;
  next.status = "offered";
  bed.status = "held";
  bed.studentId = next.studentId;
  bed.heldUntil = ctx.now + db.settings.offerHours * HOUR;
  db.bookings.unshift({ id: ctx.id("bk"), studentId: next.studentId, bedId, status: "offered", source: "waitlist", createdAt: ctx.now, offerExpiresAt: bed.heldUntil });
  notify(db, ctx, userOfStudent(db, next.studentId), "A bed is waiting for you", `${roomLabel(db, bedId)} matches your waitlist request. Accept within ${db.settings.offerHours} hours.`, "urgent", "/student/room");
  audit(db, ctx, "Waitlist offer", `${studentName(db, next.studentId)} offered ${roomLabel(db, bedId)}`);
}

function freeBed(db: Db, ctx: Ctx, bedId: string) {
  const bed = db.beds.find((b) => b.id === bedId);
  if (!bed) return;
  bed.status = "free";
  bed.studentId = undefined;
  bed.heldUntil = undefined;
  bed.vacatesOn = undefined;
  offerToWaitlist(db, ctx, bedId);
}

function newInvoiceNumber(db: Db, period: string) {
  const n = db.counters.invoice++;
  return `INV-${period.replace("-", "").slice(2)}-${String(n).padStart(4, "0")}`;
}

function occupy(db: Db, ctx: Ctx, bedId: string, studentId: string) {
  const bed = db.beds.find((b) => b.id === bedId)!;
  bed.status = "occupied";
  bed.studentId = studentId;
  bed.heldUntil = undefined;
  bed.vacatesOn = ctx.now + 180 * DAY;
  // First bill, prorated to the day (in the hostel's time zone).
  const p = zonedParts(ctx.now, tz(db));
  const dim = daysInMonth(p.y, p.m);
  const remaining = dim - p.d + 1;
  const room = db.rooms.find((r) => r.id === bed.roomId)!;
  const period = periodOf(ctx.now, tz(db));
  if (!db.invoices.some((i) => i.studentId === studentId && i.period === period)) {
    const inv: Invoice = {
      id: ctx.id("inv"),
      number: newInvoiceNumber(db, period),
      studentId,
      period,
      lines: [
        { kind: "rent", label: `Rent · ${room.number} · ${remaining} of ${dim} days`, amount: Math.round((room.rent * remaining) / dim) },
        { kind: "mess", label: `Mess · ${remaining} days`, amount: Math.round((db.settings.messMonthly * remaining) / dim) },
      ],
      issuedAt: ctx.now,
      dueAt: ctx.now + 7 * DAY,
    };
    db.invoices.push(inv);
    db.ledger.unshift({ id: ctx.id("lg"), at: ctx.now, studentId, kind: "invoice", ref: inv.number, debit: invoiceTotal(inv), credit: 0, note: "First bill (prorated)" });
  }
}

function detectSwaps(db: Db, ctx: Ctx) {
  const cycles = findSwapCycles(db.swapRequests, db.beds, db.rooms, db.blocks, db.students);
  for (const c of cycles) {
    db.swapProposals.unshift({ id: ctx.id("sp"), legs: c.legs, requestIds: c.requestIds, acceptedBy: [], status: "proposed", createdAt: ctx.now });
    c.requestIds.forEach((rid) => {
      const r = db.swapRequests.find((x) => x.id === rid);
      if (r) r.status = "matched";
    });
    c.legs.forEach((l) =>
      notify(db, ctx, userOfStudent(db, l.studentId), `${c.legs.length}-way swap found`, `You could move to ${roomLabel(db, l.toBedId)}. Everyone involved gets what they asked for.`, "urgent", "/student/room"),
    );
    audit(db, ctx, "Swap matched", `${c.legs.length}-way cycle: ${c.legs.map((l) => studentName(db, l.studentId)).join(" → ")}`);
  }
}

const complaintEvent = (ctx: Ctx, c: Complaint, status: Complaint["events"][number]["status"], note?: string) => c.events.push({ at: ctx.now, by: ctx.actor, status, note });
const findComplaint = (db: Db, cid: string) => db.complaints.find((c) => c.id === cid);

/** Same block, floor and category within 6 hours → one incident. */
function groupIntoIncident(db: Db, ctx: Ctx, c: Complaint) {
  const room = db.rooms.find((r) => r.id === c.roomId);
  if (!room || c.aboutWarden || !["plumbing", "electrical", "wifi", "cleaning", "pest"].includes(c.category)) return undefined;
  const since = ctx.now - 6 * HOUR;
  const existing = db.incidents.find((i) => i.status === "open" && i.category === c.category && i.blockId === room.blockId && i.floor === room.floor && i.createdAt > since);
  if (existing) {
    existing.complaintIds.push(c.id);
    c.incidentId = existing.id;
    c.status = "merged";
    return existing;
  }
  const sibling = db.complaints.find((o) => {
    if (o.id === c.id || o.category !== c.category || o.createdAt < since || o.incidentId) return false;
    if (["closed", "resolved", "rejected"].includes(o.status)) return false;
    const or = db.rooms.find((r) => r.id === o.roomId);
    return or && or.blockId === room.blockId && or.floor === room.floor && or.id !== room.id;
  });
  if (!sibling) return undefined;
  const block = db.blocks.find((b) => b.id === room.blockId)!;
  const inc = {
    id: ctx.id("inc"),
    title: `${c.category === "plumbing" ? "Water problem" : c.category === "electrical" ? "Power problem" : c.category === "wifi" ? "Wi-Fi outage" : "Issue"} on ${block.name} floor ${room.floor}`,
    category: c.category,
    blockId: room.blockId,
    floor: room.floor,
    complaintIds: [sibling.id, c.id],
    status: "open" as const,
    createdAt: ctx.now,
  };
  db.incidents.unshift(inc);
  sibling.incidentId = inc.id;
  c.incidentId = inc.id;
  c.status = "merged";
  return inc;
}

const leaveEvent = (ctx: Ctx, l: LeaveRequest, text: string, by = ctx.actor) => l.events.push({ at: ctx.now, by, text });

/** Capture a payment that has been confirmed (UPI verified by the office, or cash). */
function capturePayment(db: Db, ctx: Ctx, paymentId: string) {
  const p = db.payments.find((x) => x.id === paymentId)!;
  const inv = db.invoices.find((i) => i.id === p.invoiceId)!;
  const others = db.payments.filter((x) => x.invoiceId === inv.id && x.status === "captured" && x.id !== p.id).reduce((a, x) => a + x.amount, 0);
  p.status = "captured";
  p.settledAt = ctx.now;
  p.verifiedBy = ctx.actor;
  const over = Math.max(0, others + p.amount - invoiceTotal(inv));
  db.ledger.unshift({ id: ctx.id("lg"), at: ctx.now, studentId: p.studentId, kind: "payment", ref: p.gatewayRef, debit: 0, credit: p.amount, note: `${p.method.toUpperCase()} payment for ${inv.number}` });
  if (over > 0) {
    const st = db.students.find((x) => x.id === p.studentId);
    if (st) st.credit += over;
    db.ledger.unshift({ id: ctx.id("lg"), at: ctx.now, studentId: p.studentId, kind: "credit", ref: p.gatewayRef, debit: 0, credit: 0, note: `Paid more than the bill: ${rupees(over)} kept as credit` });
    notify(db, ctx, userOfStudent(db, p.studentId), "You paid more than the bill", `${rupees(over)} is saved as credit for your next bill. You can ask the office for a refund instead.`, "today", "/student/payments");
  } else notify(db, ctx, userOfStudent(db, p.studentId), "Payment confirmed", `Receipt for ${inv.number} is ready.`, "today", "/student/payments");
}

/* ---------------- Scheduled work (the server runs this every minute and before each read) ---------------- */

export function tick(db: Db, ctx: Ctx) {
  const now = ctx.now;
  const sys: Ctx = { ...ctx, actor: "system" };
  for (const b of db.bookings) {
    if (b.status === "held" && b.heldUntil && now > b.heldUntil) {
      b.status = "expired";
      const bed = db.beds.find((x) => x.id === b.bedId);
      if (bed && bed.status === "held" && bed.studentId === b.studentId) freeBed(db, sys, b.bedId);
    }
    if (b.status === "offered" && b.offerExpiresAt && now > b.offerExpiresAt) {
      b.status = "expired";
      const w = db.waitlist.find((x) => x.studentId === b.studentId && x.status === "offered");
      if (w) w.status = "waiting";
      notify(db, sys, userOfStudent(db, b.studentId), "Bed offer expired", `${roomLabel(db, b.bedId)} went to the next student. You're still on the waitlist.`);
      const bed = db.beds.find((x) => x.id === b.bedId);
      if (bed && bed.status === "held") freeBed(db, sys, b.bedId);
    }
  }
  for (const l of db.leaves) {
    if (l.status === "awaiting_parent" && l.parentLinkExpiresAt && now > l.parentLinkExpiresAt) {
      l.parentStatus = "timed_out";
      l.status = "awaiting_warden";
      l.parentToken = undefined;
      leaveEvent(sys, l, `No reply from parent in ${db.settings.parentTimeoutHours} h. Warden to decide.`, "system");
      notify(db, sys, "wardens", "Parent didn't reply", `${studentName(db, l.studentId)}'s leave needs your decision.`, "today", "/warden/leave");
    }
    if (isOverdue(l, db.settings, now) && !l.lateAlertedAt) {
      l.lateAlertedAt = now;
      leaveEvent(sys, l, `Not back ${db.settings.lateGraceMinutes} min after return time. Warden alerted.`, "system");
      notify(db, sys, "wardens", "Student not back", `${studentName(db, l.studentId)} was due back at ${clockText(l.to, tz(db))}.`, "urgent", "/warden/leave");
    }
  }
  for (const c of db.complaints) {
    if (["triaged", "assigned", "in_progress"].includes(c.status) && c.slaDueAt && now > c.slaDueAt) {
      c.status = "escalated";
      c.events.push({ at: now, by: "system", status: "escalated", note: "Fix-by time passed" });
      notify(db, sys, "managers", `${c.code} missed its deadline`, `${c.title} (${c.priority}) is past its fix-by time.`, "urgent", "/manager/complaints");
    }
  }
  const close = todayAt(now, db.settings.visitingTo, tz(db));
  for (const v of db.visits) {
    if (v.status === "inside" && !v.overstayAlerted && now > close && (v.checkInAt ?? 0) < close) {
      v.overstayAlerted = true;
      notify(db, sys, "wardens", "Visitor still inside", `${v.visitorName} (visiting ${studentName(db, v.hostStudentId)}) is inside after visiting hours.`, "urgent", "/warden/gate");
    }
    if (v.status === "expected" && now - v.expectedAt > 6 * HOUR) v.status = "expired";
    if (v.status === "awaiting_host" && now - v.createdAt > 30 * MIN) v.status = "expired";
  }
  detectSwaps(db, sys);
}

/* ---------------- Actions ---------------- */

export const actions = {
  /* ----- Rooms & booking ----- */
  holdBed(db: Db, ctx: Ctx, studentId: string, bedId: string, matchScore?: number): Result<{ bookingId: string }> {
    const student = db.students.find((s) => s.id === studentId);
    const { bed, room, block } = bedContext(db, bedId);
    if (!student || !bed || !room || !block) return fail("That bed no longer exists.");
    if (currentBedOf(db, studentId)) return fail("You already have a bed. Use a room swap to move.");
    if (db.bookings.some((b) => b.studentId === studentId && ["held", "pending", "offered"].includes(b.status)))
      return fail("You already have a booking in progress. Finish or cancel it first.");
    if (block.gender !== student.gender) return fail(`${block.name} is a ${block.gender === "F" ? "girls'" : "boys'"} block.`);
    if (bed.status !== "free") return fail(`Bed ${room.number}-${bed.label} was just taken. Pick another.`);
    const bookingId = ctx.id("bk");
    const heldUntil = ctx.now + db.settings.holdMinutes * MIN;
    bed.status = "held";
    bed.studentId = studentId;
    bed.heldUntil = heldUntil;
    db.bookings.unshift({ id: bookingId, studentId, bedId, status: "held", source: "browse", createdAt: ctx.now, heldUntil, matchScore });
    return { ok: true, bookingId };
  },

  confirmBooking(db: Db, ctx: Ctx, bookingId: string, note?: string): Result {
    const bk = db.bookings.find((x) => x.id === bookingId);
    if (!bk || bk.status !== "held") return fail("This hold has expired. Pick the bed again.");
    if (bk.heldUntil && ctx.now > bk.heldUntil) return fail("This hold has expired. Pick the bed again.");
    bk.status = "pending";
    bk.note = note;
    bk.heldUntil = undefined;
    const bed = db.beds.find((x) => x.id === bk.bedId);
    if (bed) bed.heldUntil = undefined;
    notify(db, ctx, "wardens", "New room booking", `${studentName(db, bk.studentId)} asked for ${roomLabel(db, bk.bedId)}.`, "today", "/warden/rooms");
    audit(db, ctx, "Booking requested", `${studentName(db, bk.studentId)} → ${roomLabel(db, bk.bedId)}`);
    return { ok: true };
  },

  releaseHold(db: Db, ctx: Ctx, bookingId: string): void {
    const bk = db.bookings.find((x) => x.id === bookingId);
    if (!bk || bk.status !== "held") return;
    bk.status = "cancelled";
    freeBed(db, ctx, bk.bedId);
  },

  cancelBooking(db: Db, ctx: Ctx, bookingId: string): Result {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b || !["held", "pending"].includes(b.status)) return fail("This booking can't be cancelled now.");
    b.status = "cancelled";
    freeBed(db, ctx, b.bedId);
    audit(db, ctx, "Booking cancelled", roomLabel(db, b.bedId));
    return { ok: true };
  },

  approveBooking(db: Db, ctx: Ctx, bookingId: string): Result {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b || b.status !== "pending") return fail("This booking was already decided.");
    if (currentBedOf(db, b.studentId)) return fail("This student already has a bed.");
    b.status = "approved";
    b.decidedAt = ctx.now;
    b.decidedBy = ctx.actor;
    occupy(db, ctx, b.bedId, b.studentId);
    db.waitlist.filter((w) => w.studentId === b.studentId && w.status !== "done").forEach((w) => (w.status = "done"));
    notify(db, ctx, userOfStudent(db, b.studentId), "Room confirmed", `${roomLabel(db, b.bedId)} is yours. Your first bill is prorated to today.`, "urgent", "/student/room");
    audit(db, ctx, "Booking approved", `${studentName(db, b.studentId)} → ${roomLabel(db, b.bedId)}`);
    return { ok: true };
  },

  rejectBooking(db: Db, ctx: Ctx, bookingId: string, reason: string): Result {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b || b.status !== "pending") return fail("This booking was already decided.");
    if (!reason.trim()) return fail("Give the student a reason.");
    b.status = "rejected";
    b.note = reason;
    b.decidedAt = ctx.now;
    b.decidedBy = ctx.actor;
    freeBed(db, ctx, b.bedId);
    notify(db, ctx, userOfStudent(db, b.studentId), "Booking not approved", reason, "today", "/student/room");
    audit(db, ctx, "Booking rejected", `${studentName(db, b.studentId)}: ${reason}`);
    return { ok: true };
  },

  acceptOffer(db: Db, ctx: Ctx, bookingId: string): Result {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b || b.status !== "offered") return fail("This offer is no longer open.");
    if (b.offerExpiresAt && ctx.now > b.offerExpiresAt) return fail("This offer has expired.");
    b.status = "approved";
    b.decidedAt = ctx.now;
    occupy(db, ctx, b.bedId, b.studentId);
    db.waitlist.filter((w) => w.studentId === b.studentId).forEach((w) => (w.status = "done"));
    notify(db, ctx, "wardens", "Waitlist offer accepted", `${studentName(db, b.studentId)} moved into ${roomLabel(db, b.bedId)}.`);
    audit(db, ctx, "Offer accepted", `${studentName(db, b.studentId)} → ${roomLabel(db, b.bedId)}`);
    return { ok: true };
  },

  declineOffer(db: Db, ctx: Ctx, bookingId: string): Result {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b || b.status !== "offered") return fail("This offer is no longer open.");
    b.status = "cancelled";
    const w = db.waitlist.find((x) => x.studentId === b.studentId && x.status === "offered");
    if (w) w.status = "waiting";
    freeBed(db, ctx, b.bedId);
    return { ok: true };
  },

  joinWaitlist(db: Db, ctx: Ctx, entry: Omit<WaitlistEntry, "id" | "createdAt" | "status">): Result {
    if (currentBedOf(db, entry.studentId)) return fail("You already have a bed.");
    if (db.waitlist.some((w) => w.studentId === entry.studentId && ["waiting", "offered"].includes(w.status))) return fail("You're already on the waitlist.");
    db.waitlist.push({ ...entry, id: ctx.id("wl"), createdAt: ctx.now, status: "waiting" });
    audit(db, ctx, "Joined waitlist", studentName(db, entry.studentId));
    for (const b of db.beds.filter((x) => x.status === "free")) {
      offerToWaitlist(db, ctx, b.id);
      if (db.waitlist.find((w) => w.studentId === entry.studentId && w.status !== "withdrawn" && w.status !== "done")?.status === "offered") break;
    }
    return { ok: true };
  },

  leaveWaitlist(db: Db, _ctx: Ctx, entryId: string): void {
    const w = db.waitlist.find((x) => x.id === entryId);
    if (w) w.status = "withdrawn";
  },

  vacateBed(db: Db, ctx: Ctx, studentId: string, reason: string): Result {
    const bed = currentBedOf(db, studentId);
    if (!bed) return fail("This student has no bed.");
    audit(db, ctx, "Bed vacated", `${studentName(db, studentId)} left ${roomLabel(db, bed.id)}: ${reason}`);
    freeBed(db, ctx, bed.id);
    return { ok: true };
  },

  /* ----- Swaps ----- */
  postSwap(db: Db, ctx: Ctx, studentId: string, want: SwapWant, reason: string): Result {
    const bed = currentBedOf(db, studentId);
    if (!bed) return fail("You need a bed before you can swap it.");
    if (db.swapRequests.some((r) => r.studentId === studentId && ["open", "matched"].includes(r.status))) return fail("You already have an open swap request.");
    if (!want.blockId && want.floor === undefined && !want.roomType && want.ac === undefined) return fail("Pick at least one thing you want.");
    db.swapRequests.unshift({ id: ctx.id("sw"), studentId, fromBedId: bed.id, want, reason, status: "open", createdAt: ctx.now });
    audit(db, ctx, "Swap posted", studentName(db, studentId));
    detectSwaps(db, ctx);
    return { ok: true };
  },

  withdrawSwap(db: Db, _ctx: Ctx, requestId: string): void {
    const r = db.swapRequests.find((x) => x.id === requestId);
    if (!r) return;
    r.status = "withdrawn";
    db.swapProposals
      .filter((p) => p.requestIds.includes(requestId) && ["proposed", "ready"].includes(p.status))
      .forEach((p) => {
        p.status = "cancelled";
        p.requestIds.forEach((rid) => {
          const o = db.swapRequests.find((x) => x.id === rid);
          if (o && o.id !== requestId && o.status === "matched") o.status = "open";
        });
      });
  },

  acceptSwap(db: Db, ctx: Ctx, proposalId: string, studentId: string): Result {
    const sp = db.swapProposals.find((x) => x.id === proposalId);
    if (!sp || sp.status !== "proposed") return fail("This swap is no longer open.");
    if (!sp.legs.some((l) => l.studentId === studentId)) return fail("You're not part of this swap.");
    if (!sp.acceptedBy.includes(studentId)) sp.acceptedBy.push(studentId);
    if (sp.legs.every((l) => sp.acceptedBy.includes(l.studentId))) {
      sp.status = "ready";
      notify(db, ctx, "wardens", "Swap ready to approve", `${sp.legs.length} students agreed to swap beds.`, "today", "/warden/rooms");
    }
    return { ok: true };
  },

  declineSwap(db: Db, ctx: Ctx, proposalId: string, studentId: string): Result {
    const sp = db.swapProposals.find((x) => x.id === proposalId);
    if (!sp || !["proposed", "ready"].includes(sp.status)) return fail("This swap is no longer open.");
    sp.status = "cancelled";
    sp.requestIds.forEach((rid) => {
      const r = db.swapRequests.find((x) => x.id === rid);
      if (r) r.status = r.studentId === studentId ? "withdrawn" : "open";
    });
    sp.legs.filter((l) => l.studentId !== studentId).forEach((l) => notify(db, ctx, userOfStudent(db, l.studentId), "Swap fell through", "Someone in the swap said no. Your request is open again."));
    return { ok: true };
  },

  approveSwap(db: Db, ctx: Ctx, proposalId: string): Result {
    const sp = db.swapProposals.find((x) => x.id === proposalId);
    if (!sp || sp.status !== "ready") return fail("Everyone has to accept before you approve.");
    // All-or-nothing: every bed must still hold the student we expect.
    const stale = sp.legs.find((l) => {
      const b = db.beds.find((x) => x.id === l.fromBedId);
      return !b || b.status !== "occupied" || b.studentId !== l.studentId;
    });
    if (stale) return fail("A bed in this swap changed since it was matched. Cancel and let it re-match.");
    for (const l of sp.legs) db.beds.find((b) => b.id === l.toBedId)!.studentId = l.studentId;
    sp.status = "approved";
    sp.requestIds.forEach((rid) => {
      const r = db.swapRequests.find((x) => x.id === rid);
      if (r) r.status = "done";
    });
    sp.legs.forEach((l) => notify(db, ctx, userOfStudent(db, l.studentId), "Swap approved", `Move to ${roomLabel(db, l.toBedId)}. Collect your new key from the warden office.`, "urgent", "/student/room"));
    audit(db, ctx, "Swap approved", sp.legs.map((l) => `${studentName(db, l.studentId)} → ${roomLabel(db, l.toBedId)}`).join("; "));
    return { ok: true };
  },

  /** Rejecting a swap reopens everyone's request, so they can match again with someone else. */
  rejectSwap(db: Db, ctx: Ctx, proposalId: string, reason: string): Result {
    const sp = db.swapProposals.find((x) => x.id === proposalId);
    if (!sp || !["proposed", "ready"].includes(sp.status)) return fail("This swap is no longer open.");
    if (!reason.trim()) return fail("Give the students a reason.");
    sp.status = "rejected";
    sp.requestIds.forEach((rid) => {
      const r = db.swapRequests.find((x) => x.id === rid);
      if (r && r.status === "matched") r.status = "withdrawn";
    });
    sp.legs.forEach((l) => notify(db, ctx, userOfStudent(db, l.studentId), "Swap not approved", `${reason} Post a new request if you still want to move.`));
    audit(db, ctx, "Swap rejected", reason);
    return { ok: true };
  },

  /* ----- Complaints ----- */
  createComplaint(
    db: Db,
    ctx: Ctx,
    c: { studentId: string; title: string; description: string; category: ComplaintCategory; priority: Priority; aiSource: "ai" | "rules" | null; aboutWarden: boolean; photo?: string },
  ): Result<{ complaintId: string; mergedInto?: string; incidentId?: string }> {
    const bed = currentBedOf(db, c.studentId);
    if (!bed) return fail("You need a room before you can report a room problem.");
    if (c.description.trim().length < 8) return fail("Describe the problem in a few more words.");
    if (c.photo && c.photo.length > 400_000) return fail("That photo is too large. Try a smaller one.");
    const n = db.counters.complaint++;
    const complaint: Complaint = {
      id: ctx.id("cmp"),
      code: `C-${n}`,
      studentId: c.studentId,
      roomId: bed.roomId,
      title: c.title.slice(0, 120),
      description: c.description.slice(0, 4000),
      category: c.category,
      priority: c.priority,
      status: "triaged",
      aiSource: c.aiSource,
      aboutWarden: c.aboutWarden,
      slaDueAt: slaDueAt(c.priority, ctx.now, db.settings),
      createdAt: ctx.now,
      reopenCount: 0,
      photo: c.photo,
      events: [
        { at: ctx.now, by: ctx.actor, status: "submitted" },
        { at: ctx.now, by: "system", status: "triaged", note: `${c.category} · ${c.priority}${c.aiSource === "ai" ? " (AI)" : ""}` },
      ],
    };
    db.complaints.unshift(complaint);
    const inc = groupIntoIncident(db, ctx, complaint);
    if (inc) complaint.events.push({ at: ctx.now, by: "system", status: "merged", note: inc.title });
    notify(
      db,
      ctx,
      c.aboutWarden ? "managers" : "wardens",
      c.priority === "P1" ? `Safety issue: ${complaint.title}` : inc ? `${inc.complaintIds.length} reports: ${inc.title}` : `New complaint: ${complaint.title}`,
      `${roomLabel(db, bed.id)} · ${c.priority}`,
      c.priority === "P1" ? "urgent" : "today",
      c.aboutWarden ? "/manager/complaints" : "/warden/complaints",
    );
    audit(db, ctx, "Complaint raised", `${complaint.code} ${complaint.title}`);
    return { ok: true, complaintId: complaint.id, mergedInto: inc?.title, incidentId: inc?.id };
  },

  assignComplaint(db: Db, ctx: Ctx, cid: string, staffId: string): Result {
    const x = findComplaint(db, cid);
    if (!x) return fail("Complaint not found.");
    const staff = db.staff.find((st) => st.id === staffId);
    if (!staff) return fail("Pick someone from the staff list.");
    x.assignedTo = staffId;
    if (x.status === "escalated") x.slaDueAt = ctx.now + db.settings.sla[x.priority].fixMin * MIN * 0.5;
    x.status = "assigned";
    complaintEvent(ctx, x, "assigned", staff.name);
    const inc = x.incidentId ? db.incidents.find((i) => i.id === x.incidentId) : undefined;
    for (const rid of inc ? inc.complaintIds : [x.id]) {
      const rc = findComplaint(db, rid);
      if (rc) notify(db, ctx, userOfStudent(db, rc.studentId), `${rc.code}: assigned`, `${staff.name} will handle it.`, "digest", "/student/complaints");
    }
    return { ok: true };
  },

  startComplaint(db: Db, ctx: Ctx, cid: string): Result {
    const x = findComplaint(db, cid);
    if (!x) return fail("Complaint not found.");
    x.status = "in_progress";
    complaintEvent(ctx, x, "in_progress");
    return { ok: true };
  },

  holdComplaint(db: Db, ctx: Ctx, cid: string, reason: string): Result {
    if (!reason.trim()) return fail("Say why it's on hold. The student sees this.");
    const x = findComplaint(db, cid);
    if (!x) return fail("Complaint not found.");
    x.status = "on_hold";
    x.holdReason = reason;
    complaintEvent(ctx, x, "on_hold", reason);
    notify(db, ctx, userOfStudent(db, x.studentId), `${x.code} on hold`, reason, "today", "/student/complaints");
    return { ok: true };
  },

  resumeComplaint(db: Db, ctx: Ctx, cid: string): Result {
    const x = findComplaint(db, cid);
    if (!x) return fail("Complaint not found.");
    const held = x.events.filter((e) => e.status === "on_hold").pop();
    if (held && x.slaDueAt) x.slaDueAt += ctx.now - held.at; // the clock was paused
    x.status = "in_progress";
    x.holdReason = undefined;
    complaintEvent(ctx, x, "in_progress", "Work resumed");
    return { ok: true };
  },

  resolveComplaint(db: Db, ctx: Ctx, cid: string, note: string): Result {
    const x = findComplaint(db, cid);
    if (!x) return fail("Complaint not found.");
    const ids = x.incidentId ? db.incidents.find((i) => i.id === x.incidentId)?.complaintIds ?? [x.id] : [x.id];
    for (const rid of ids) {
      const rc = findComplaint(db, rid);
      if (!rc || ["closed", "rejected"].includes(rc.status)) continue;
      rc.status = "resolved";
      rc.resolvedAt = ctx.now;
      complaintEvent(ctx, rc, "resolved", note || "Fixed");
      notify(db, ctx, userOfStudent(db, rc.studentId), `${rc.code} fixed`, "Check it and confirm, or reopen within 7 days.", "today", "/student/complaints");
    }
    if (x.incidentId) {
      const inc = db.incidents.find((i) => i.id === x.incidentId);
      if (inc) inc.status = "resolved";
    }
    audit(db, ctx, "Complaint resolved", `${x.code}${ids.length > 1 ? ` and ${ids.length - 1} grouped reports` : ""}`);
    return { ok: true };
  },

  closeComplaint(db: Db, ctx: Ctx, cid: string, rating: number): Result {
    const x = findComplaint(db, cid);
    if (!x || x.status !== "resolved") return fail("Only a fixed complaint can be confirmed.");
    x.status = "closed";
    x.rating = Math.max(1, Math.min(5, Math.round(rating)));
    complaintEvent(ctx, x, "closed", `Rated ${x.rating}/5`);
    return { ok: true };
  },

  reopenComplaint(db: Db, ctx: Ctx, cid: string, note: string): Result {
    const c = findComplaint(db, cid);
    if (!c || !c.resolvedAt) return fail("Only fixed complaints can be reopened.");
    if (ctx.now - c.resolvedAt > 7 * DAY) return fail("It's been more than 7 days. Raise a new complaint instead.");
    if (!note.trim()) return fail("Tell us what's still wrong.");
    c.status = "assigned";
    c.reopenCount++;
    c.slaDueAt = slaDueAt(c.priority, ctx.now, db.settings);
    c.events.push({ at: ctx.now, by: ctx.actor, status: "reopened", note });
    notify(db, ctx, c.aboutWarden ? "managers" : "wardens", `${c.code} reopened`, note, "today", "/warden/complaints");
    return { ok: true };
  },

  rejectComplaint(db: Db, ctx: Ctx, cid: string, reason: string): Result {
    if (!reason.trim()) return fail("Give the student a reason.");
    const x = findComplaint(db, cid);
    if (!x) return fail("Complaint not found.");
    x.status = "rejected";
    complaintEvent(ctx, x, "rejected", reason);
    notify(db, ctx, userOfStudent(db, x.studentId), `${x.code} closed without action`, reason, "today", "/student/complaints");
    return { ok: true };
  },

  updateComplaintFields(db: Db, ctx: Ctx, cid: string, patch: { category?: ComplaintCategory; priority?: Priority; title?: string }): void {
    const x = findComplaint(db, cid);
    if (!x) return;
    if (patch.category) x.category = patch.category;
    if (patch.title) x.title = patch.title.slice(0, 120);
    if (patch.priority) {
      x.priority = patch.priority;
      x.slaDueAt = slaDueAt(patch.priority, x.createdAt, db.settings);
    }
    complaintEvent(ctx, x, "note", `Edited: ${Object.entries(patch).map(([k, v]) => `${k} → ${v}`).join(", ")}`);
  },

  /* ----- Leave & gate ----- */
  applyLeave(db: Db, ctx: Ctx, l: { studentId: string; type: LeaveType; from: number; to: number; destination: string; reason: string }): Result<{ leaveId: string }> {
    const student = db.students.find((s) => s.id === l.studentId);
    if (!student) return fail("Student not found.");
    if (!currentBedOf(db, l.studentId)) return fail("Leave is for students living in the hostel.");
    if (!["home", "outing", "emergency"].includes(l.type)) return fail("Pick a leave type.");
    if (l.to <= l.from) return fail("Return time must be after the leaving time.");
    if (l.type !== "emergency" && l.from < ctx.now - 5 * MIN) return fail("Leaving time is in the past.");
    if (l.to - l.from > 30 * DAY) return fail("Leave longer than 30 days needs the manager. Contact the office.");
    if (!l.destination.trim()) return fail("Add where you're going.");
    const clash = overlappingLeave(db.leaves, l.studentId, l.from, l.to);
    if (clash) return fail(`These dates overlap your leave to ${clash.destination}.`);
    const needsParent = needsParentConsent(student, db.settings, l.type, ctx.now);
    const leaveId = ctx.id("lv");
    const lr: LeaveRequest = {
      studentId: l.studentId,
      type: l.type,
      from: l.from,
      to: l.to,
      destination: l.destination.slice(0, 120),
      reason: l.reason.slice(0, 1000),
      id: leaveId,
      status: needsParent ? "awaiting_parent" : "awaiting_warden",
      parentStatus: needsParent ? "pending" : "not_required",
      parentToken: needsParent ? ctx.secret(20) : undefined,
      parentLinkExpiresAt: needsParent ? ctx.now + db.settings.parentTimeoutHours * HOUR : undefined,
      createdAt: ctx.now,
      events: [{ at: ctx.now, by: ctx.actor, text: l.type === "emergency" ? "Applied (emergency)" : "Applied" }],
    };
    if (needsParent) lr.events.push({ at: ctx.now, by: "system", text: `Approval link ready for ${student.parentName}` });
    db.leaves.unshift(lr);
    notify(db, ctx, "wardens", l.type === "emergency" ? "Emergency leave" : needsParent ? "Send parent link" : "Leave request", `${student.name} · ${l.destination}`, l.type === "emergency" || needsParent ? "urgent" : "digest", "/warden/leave");
    audit(db, ctx, "Leave applied", `${student.name} → ${l.destination}`);
    return { ok: true, leaveId };
  },

  /** Warden recorded that the approval link went to the parent (WhatsApp or SMS from their phone). */
  markParentLinkSent(db: Db, ctx: Ctx, lid: string, channel: "whatsapp" | "sms" | "copied"): Result {
    const l = db.leaves.find((x) => x.id === lid);
    if (!l || l.status !== "awaiting_parent") return fail("This request isn't waiting for a parent.");
    l.parentLinkSentAt = ctx.now;
    leaveEvent(ctx, l, channel === "copied" ? "Parent link copied to send" : `Parent link sent on ${channel === "whatsapp" ? "WhatsApp" : "SMS"}`);
    return { ok: true };
  },

  parentDecision(db: Db, ctx: Ctx, token: string, approve: boolean): Result {
    const x = db.leaves.find((y) => y.parentToken === token);
    if (!x) return fail("This link isn't valid or was already used.");
    if (x.status !== "awaiting_parent") return fail("This request was already answered.");
    if (x.parentLinkExpiresAt && ctx.now > x.parentLinkExpiresAt) return fail("This link has expired. The warden will decide.");
    x.parentStatus = approve ? "approved" : "declined";
    x.status = approve ? "awaiting_warden" : "rejected";
    x.parentToken = undefined; // single use
    leaveEvent(ctx, x, approve ? "Parent approved" : "Parent declined", "parent");
    notify(db, ctx, userOfStudent(db, x.studentId), approve ? "Parent approved your leave" : "Parent declined your leave", approve ? "Now waiting for the warden." : "Talk to your parent, then apply again.", "today", "/student/leave");
    if (approve) notify(db, ctx, "wardens", "Leave ready for you", `${studentName(db, x.studentId)} · parent approved`, "digest", "/warden/leave");
    return { ok: true };
  },

  decideLeave(db: Db, ctx: Ctx, lid: string, approve: boolean, note?: string): Result {
    const x = db.leaves.find((y) => y.id === lid);
    if (!x || !["awaiting_warden", "awaiting_parent"].includes(x.status)) return fail("This request was already decided.");
    if (x.parentStatus === "pending" && x.type !== "emergency") return fail("Still waiting for the parent. You can decide after the link times out.");
    if (x.parentStatus === "timed_out" && !note?.trim()) return fail("The parent didn't reply, so a reason is required.");
    if (!approve && !note?.trim()) return fail("Give the student a reason.");
    x.status = approve ? "approved" : "rejected";
    x.decidedBy = ctx.actor;
    x.decisionNote = note;
    x.parentToken = undefined;
    if (approve) x.passSecret = ctx.secret(24);
    leaveEvent(ctx, x, approve ? `Approved${note ? `: ${note}` : ""}` : `Rejected: ${note}`);
    notify(db, ctx, userOfStudent(db, x.studentId), approve ? "Leave approved" : "Leave rejected", approve ? "Your gate pass is ready in the Leave tab." : note ?? "", "urgent", "/student/leave");
    audit(db, ctx, approve ? "Leave approved" : "Leave rejected", `${studentName(db, x.studentId)} → ${x.destination}`);
    return { ok: true };
  },

  cancelLeave(db: Db, ctx: Ctx, lid: string): Result {
    const x = db.leaves.find((y) => y.id === lid);
    if (!x || !["awaiting_parent", "awaiting_warden", "approved"].includes(x.status)) return fail("This leave can't be cancelled now.");
    x.status = "cancelled";
    x.passSecret = undefined;
    x.parentToken = undefined;
    leaveEvent(ctx, x, "Cancelled; pass revoked");
    return { ok: true };
  },

  scanStudentPass(db: Db, ctx: Ctx, code: string, offline: boolean): Result<{ message: string; studentId: string; direction: "out" | "in" }> {
    const now = ctx.now;
    const clean = code.replace(/\D/g, "");
    const leave = db.leaves.find((l) => l.passSecret && ["approved", "out"].includes(l.status) && verifyPassCode(l.passSecret, clean, now));
    if (!leave) {
      db.gateEvents.unshift({ id: ctx.id("ge"), at: now, direction: "out", kind: "student", result: "refused", reason: "Code not valid or expired", offline });
      return fail("Code not valid. Ask the student to refresh the pass.");
    }
    const name = studentName(db, leave.studentId);
    if (leave.status === "approved") {
      if (now < leave.from - 2 * HOUR) return fail(`Pass starts ${dayTimeText(leave.from, tz(db))}.`);
      if (now > leave.to) return fail("This pass has expired.");
    }
    const direction = leave.status === "approved" ? "out" : "in";
    db.gateEvents.unshift({ id: ctx.id("ge"), at: now, direction, kind: "student", studentId: leave.studentId, leaveId: leave.id, result: "ok", offline });
    if (direction === "out") {
      leave.status = "out";
      leave.outAt = now;
      leaveEvent(ctx, leave, `Scanned out${offline ? " (no network, synced later)" : ""}`, "gate");
    } else {
      leave.status = "returned";
      leave.inAt = now;
      leave.passSecret = undefined;
      leaveEvent(ctx, leave, `Scanned in${offline ? " (no network, synced later)" : ""}`, "gate");
      if (leave.lateAlertedAt) notify(db, ctx, "wardens", "Student back", `${name} is back on campus.`);
      const rb = rebateForStay(leave.outAt ?? leave.from, now, db.settings);
      if (rb.amount > 0) {
        const st = db.students.find((y) => y.id === leave.studentId);
        if (st) {
          st.credit += rb.amount;
          db.ledger.unshift({ id: ctx.id("lg"), at: now, studentId: st.id, kind: "credit", ref: leave.id, debit: 0, credit: 0, note: `Mess rebate: ${rb.days} days away, ${rupees(rb.amount)} on next bill` });
          leaveEvent(ctx, leave, `Mess rebate ${rupees(rb.amount)} for ${rb.days} days`, "system");
        }
      }
    }
    return { ok: true, message: `${name} · ${direction === "out" ? "leaving" : "back"}`, studentId: leave.studentId, direction };
  },

  syncGate(db: Db, ctx: Ctx): number {
    let n = 0;
    for (const g of db.gateEvents)
      if (g.offline && !g.syncedAt) {
        g.syncedAt = ctx.now;
        n++;
      }
    return n;
  },

  /* ----- Visitors ----- */
  registerVisit(db: Db, ctx: Ctx, v: { hostStudentId: string; visitorName: string; visitorPhone: string; relation: string; expectedAt: number }): Result<{ code: string }> {
    if (!/^\d{10}$/.test(v.visitorPhone)) return fail("Enter a 10-digit mobile number.");
    if (!v.visitorName.trim()) return fail("Add the visitor's name.");
    if (v.expectedAt < ctx.now - HOUR) return fail("Pick a time that hasn't passed.");
    if (v.expectedAt > ctx.now + 30 * DAY) return fail("Register visitors up to 30 days ahead.");
    let code = ctx.code6();
    while (db.visits.some((x) => x.code === code && ["expected", "awaiting_host"].includes(x.status))) code = ctx.code6();
    db.visits.unshift({ id: ctx.id("vis"), hostStudentId: v.hostStudentId, visitorName: v.visitorName.slice(0, 80), visitorPhone: v.visitorPhone, relation: v.relation.slice(0, 40), expectedAt: v.expectedAt, code, status: "expected", walkIn: false, createdAt: ctx.now });
    audit(db, ctx, "Visitor registered", `${v.visitorName} for ${studentName(db, v.hostStudentId)}`);
    return { ok: true, code };
  },

  checkInVisitor(db: Db, ctx: Ctx, code: string, idType: string, idLast4: string, offline: boolean): Result<{ visitId: string }> {
    const x = db.visits.find((y) => y.code === code && y.status === "expected");
    if (!x) return fail("No visitor with that code today.");
    if (Math.abs(ctx.now - x.expectedAt) > 3 * HOUR) return fail("This code is outside its 3-hour window. Use walk-in instead.");
    if (!/^\d{4}$/.test(idLast4)) return fail("Enter the last 4 digits of the ID.");
    x.status = "inside";
    x.checkInAt = ctx.now;
    x.idType = idType;
    x.idLast4 = idLast4;
    db.gateEvents.unshift({ id: ctx.id("ge"), at: ctx.now, direction: "in", kind: "visitor", visitId: x.id, result: "ok", offline });
    notify(db, ctx, userOfStudent(db, x.hostStudentId), "Your visitor is here", `${x.visitorName} just checked in at the gate.`, "urgent", "/student/visitors");
    return { ok: true, visitId: x.id };
  },

  walkIn(db: Db, ctx: Ctx, v: { hostStudentId: string; visitorName: string; visitorPhone: string; relation: string; idType: string; idLast4: string }): Result<{ visitId: string }> {
    if (!db.students.some((s) => s.id === v.hostStudentId)) return fail("Pick the student they're visiting.");
    if (!v.visitorName.trim()) return fail("Add the visitor's name.");
    if (!/^\d{10}$/.test(v.visitorPhone)) return fail("Enter a 10-digit mobile number.");
    if (!/^\d{4}$/.test(v.idLast4)) return fail("Enter the last 4 digits of the ID.");
    const visitId = ctx.id("vis");
    db.visits.unshift({ id: visitId, hostStudentId: v.hostStudentId, visitorName: v.visitorName.slice(0, 80), visitorPhone: v.visitorPhone, relation: v.relation.slice(0, 40), expectedAt: ctx.now, code: ctx.code6(), status: "awaiting_host", walkIn: true, idType: v.idType, idLast4: v.idLast4, createdAt: ctx.now });
    notify(db, ctx, userOfStudent(db, v.hostStudentId), "Someone is at the gate for you", `${v.visitorName} (${v.relation}). Approve or decline in Visitors.`, "urgent", "/student/visitors");
    return { ok: true, visitId };
  },

  hostDecision(db: Db, ctx: Ctx, visitId: string, approve: boolean): Result {
    const x = db.visits.find((y) => y.id === visitId);
    if (!x || x.status !== "awaiting_host") return fail("This request was already answered.");
    x.status = approve ? "inside" : "refused";
    if (approve) {
      x.checkInAt = ctx.now;
      db.gateEvents.unshift({ id: ctx.id("ge"), at: ctx.now, direction: "in", kind: "visitor", visitId, result: "ok", offline: false });
    }
    audit(db, ctx, approve ? "Walk-in approved" : "Walk-in declined", `${x.visitorName} for ${studentName(db, x.hostStudentId)}`);
    return { ok: true };
  },

  checkOutVisitor(db: Db, ctx: Ctx, visitId: string): Result {
    const x = db.visits.find((y) => y.id === visitId);
    if (!x || x.status !== "inside") return fail("This visitor isn't inside.");
    x.status = "left";
    x.checkOutAt = ctx.now;
    db.gateEvents.unshift({ id: ctx.id("ge"), at: ctx.now, direction: "out", kind: "visitor", visitId, result: "ok", offline: false });
    return { ok: true };
  },

  cancelVisit(db: Db, _ctx: Ctx, visitId: string): void {
    const x = db.visits.find((y) => y.id === visitId);
    if (x && x.status === "expected") x.status = "expired";
  },

  /* ----- Money ----- */
  /** Student paid by UPI and entered the 12-digit UTR. The office confirms it against the bank statement. */
  payInvoice(db: Db, ctx: Ctx, invoiceId: string, utr: string, amount?: number): Result<{ paymentId: string; reused: boolean }> {
    const inv = db.invoices.find((i) => i.id === invoiceId);
    if (!inv) return fail("Bill not found.");
    const ref = utr.replace(/\s/g, "");
    if (!/^\d{12}$/.test(ref)) return fail("The UTR is the 12-digit number in your UPI app's payment details.");
    const sameRef = db.payments.find((p) => p.gatewayRef === ref && p.status !== "failed");
    if (sameRef && sameRef.invoiceId === invoiceId) return { ok: true, paymentId: sameRef.id, reused: true }; // double tap
    if (sameRef) return fail("This UTR was already used for another bill.");
    const st = invoiceState(inv, db.payments, ctx.now);
    const pay = amount && amount > 0 ? Math.round(amount) : st.due > 0 ? st.due : invoiceTotal(inv);
    const paymentId = ctx.id("pay");
    db.payments.unshift({
      id: paymentId,
      invoiceId,
      studentId: inv.studentId,
      amount: pay,
      method: "upi",
      status: "verifying",
      gatewayRef: ref,
      idempotencyKey: `${invoiceId}-${ref}`,
      createdAt: ctx.now,
    });
    notify(db, ctx, "managers", "Payment to confirm", `${studentName(db, inv.studentId)} paid ${rupees(pay)} for ${inv.number} (UTR ${ref}).`, "today", "/manager/money");
    audit(db, ctx, "Payment submitted", `${inv.number} ${rupees(pay)} UTR ${ref}`);
    return { ok: true, paymentId, reused: false };
  },

  /** Online payment through the gateway (Razorpay). Only the server calls this, after checking the signature
   *  and asking the gateway itself that the money was captured. Safe to call twice for the same payment. */
  recordGatewayPayment(db: Db, ctx: Ctx, p: { invoiceId: string; amount: number; ref: string; orderId: string; method: string }): Result<{ paymentId: string; duplicate: boolean }> {
    const inv = db.invoices.find((i) => i.id === p.invoiceId);
    if (!inv) return fail("Bill not found.");
    const existing = db.payments.find((x) => x.gatewayRef === p.ref);
    if (existing) return { ok: true, paymentId: existing.id, duplicate: true };
    const method = (["upi", "card", "netbanking", "wallet"].includes(p.method) ? p.method : "online") as "upi";
    const paymentId = ctx.id("pay");
    db.payments.unshift({ id: paymentId, invoiceId: inv.id, studentId: inv.studentId, amount: p.amount, method, status: "verifying", gatewayRef: p.ref, idempotencyKey: p.orderId, createdAt: ctx.now, note: `Razorpay order ${p.orderId}` });
    capturePayment(db, ctx, paymentId);
    audit(db, ctx, "Online payment", `${inv.number} ${rupees(p.amount)} via ${method} (${p.ref})`);
    return { ok: true, paymentId, duplicate: false };
  },

  /** Office checks the UTR against the bank statement. */
  verifyPayment(db: Db, ctx: Ctx, paymentId: string, approve: boolean, note?: string): Result {
    const p = db.payments.find((x) => x.id === paymentId);
    if (!p || p.status !== "verifying") return fail("This payment was already checked.");
    if (!approve && !note?.trim()) return fail("Tell the student why, so they can fix it.");
    if (approve) capturePayment(db, ctx, paymentId);
    else {
      p.status = "failed";
      p.settledAt = ctx.now;
      p.note = note;
      p.verifiedBy = ctx.actor;
      notify(db, ctx, userOfStudent(db, p.studentId), "Payment not found", `${note} If money left your account, show the UPI receipt at the office.`, "urgent", "/student/payments");
    }
    audit(db, ctx, approve ? "Payment confirmed" : "Payment not matched", `${p.gatewayRef} ${rupees(p.amount)}${note ? `: ${note}` : ""}`);
    return { ok: true };
  },

  recordCash(db: Db, ctx: Ctx, invoiceId: string, amount: number, receipt: string): Result {
    if (amount <= 0) return fail("Enter an amount.");
    if (!receipt.trim()) return fail("Enter the receipt number.");
    const inv = db.invoices.find((i) => i.id === invoiceId);
    if (!inv) return fail("Bill not found.");
    if (db.payments.some((p) => p.gatewayRef === `cash-${receipt}`)) return fail(`Receipt ${receipt} is already recorded.`);
    const id = ctx.id("pay");
    db.payments.unshift({ id, invoiceId, studentId: inv.studentId, amount, method: "cash", status: "verifying", gatewayRef: `cash-${receipt}`, idempotencyKey: `cash-${receipt}`, createdAt: ctx.now, note: `Receipt ${receipt}` });
    capturePayment(db, ctx, id);
    audit(db, ctx, "Cash recorded", `${inv.number} ${rupees(amount)}`);
    return { ok: true };
  },

  refundCredit(db: Db, ctx: Ctx, studentId: string, reference?: string): Result {
    const x = db.students.find((s) => s.id === studentId);
    if (!x || x.credit <= 0) return fail("No credit to refund.");
    db.ledger.unshift({ id: ctx.id("lg"), at: ctx.now, studentId, kind: "refund", ref: reference?.trim() || ctx.id("rfnd"), debit: x.credit, credit: 0, note: "Credit refunded by the office" });
    notify(db, ctx, userOfStudent(db, studentId), "Refund sent", `${rupees(x.credit)} has been refunded by the office${reference ? ` (ref ${reference})` : ""}.`);
    audit(db, ctx, "Refund", `${x.name} ${rupees(x.credit)}`);
    x.credit = 0;
    return { ok: true };
  },

  generateInvoices(db: Db, ctx: Ctx, period: string): Result<{ count: number }> {
    if (!/^\d{4}-\d{2}$/.test(period)) return fail("Pick a month.");
    const todo = db.beds.filter((b) => b.status === "occupied" && b.studentId && !db.invoices.some((i) => i.studentId === b.studentId && i.period === period));
    if (todo.length === 0) return fail(`Bills for ${period} already exist for everyone.`);
    const [y, m] = period.split("-").map(Number);
    const start = zonedTime(y, m, 1, 0, 0, tz(db));
    for (const b of todo) {
      const room = db.rooms.find((r) => r.id === b.roomId)!;
      const st = db.students.find((x) => x.id === b.studentId);
      if (!st) continue;
      const lines: Invoice["lines"] = [
        { kind: "rent", label: `Rent · ${room.number}`, amount: room.rent },
        { kind: "mess", label: "Mess", amount: db.settings.messMonthly },
      ];
      if (st.credit > 0) {
        const use = Math.min(st.credit, room.rent + db.settings.messMonthly);
        lines.push({ kind: "credit", label: "Credit and mess rebates", amount: -use });
        st.credit -= use;
      }
      const inv: Invoice = { id: ctx.id("inv"), number: newInvoiceNumber(db, period), studentId: st.id, period, lines, issuedAt: ctx.now, dueAt: start + 5 * DAY + 23 * HOUR + 59 * MIN };
      db.invoices.push(inv);
      db.ledger.unshift({ id: ctx.id("lg"), at: ctx.now, studentId: st.id, kind: "invoice", ref: inv.number, debit: invoiceTotal(inv), credit: 0, note: `Bill for ${period}` });
      notify(db, ctx, userOfStudent(db, st.id), "New bill", `${inv.number} is ready.`, "digest", "/student/payments");
    }
    audit(db, ctx, "Bills generated", `${todo.length} bills for ${period}`);
    return { ok: true, count: todo.length };
  },

  /* ----- Mess, notices, notifications ----- */
  rateMeal(db: Db, ctx: Ctx, studentId: string, date: string, meal: "breakfast" | "lunch" | "snacks" | "dinner", rating: number, comment?: string): void {
    const r = Math.max(1, Math.min(5, Math.round(rating))) as 1;
    const text = comment?.slice(0, 500);
    const existing = db.ratings.find((x) => x.studentId === studentId && x.date === date && x.meal === meal);
    if (existing) {
      existing.rating = r;
      existing.comment = text;
      existing.at = ctx.now;
    } else db.ratings.push({ id: ctx.id("rt"), studentId, date, meal, rating: r, comment: text, at: ctx.now });
  },

  postNotice(db: Db, ctx: Ctx, n: { title: string; body: string; audience: string; urgent: boolean }): void {
    db.notices.unshift({ id: ctx.id("nt"), title: n.title.slice(0, 120), body: n.body.slice(0, 4000), audience: n.audience, urgent: n.urgent, at: ctx.now, by: ctx.actor });
    audit(db, ctx, "Notice posted", n.title);
  },

  markAllRead(db: Db, _ctx: Ctx, userIds: string[]): void {
    db.notifications.forEach((n) => {
      if (!n.read && userIds.includes(n.userId)) n.read = true;
    });
  },

  /* ----- Student profile ----- */
  updateProfile(db: Db, ctx: Ctx, studentId: string, patch: { phone?: string; parentName?: string; parentPhone?: string; habits?: Habits; course?: string; year?: 1 | 2 | 3 | 4 }): Result {
    const st = db.students.find((s) => s.id === studentId);
    if (!st) return fail("Student not found.");
    if (patch.phone !== undefined && !/^\d{10}$/.test(patch.phone)) return fail("Enter a 10-digit mobile number.");
    if (patch.parentPhone !== undefined && !/^\d{10}$/.test(patch.parentPhone)) return fail("Enter your parent's 10-digit mobile number.");
    if (patch.phone !== undefined) st.phone = patch.phone;
    if (patch.parentPhone !== undefined) st.parentPhone = patch.parentPhone;
    if (patch.parentName !== undefined) st.parentName = patch.parentName.slice(0, 80);
    if (patch.course !== undefined) st.course = patch.course.slice(0, 60);
    if (patch.year !== undefined) st.year = patch.year;
    if (patch.habits) st.habits = { ...patch.habits, note: patch.habits.note?.slice(0, 120) };
    const u = db.users.find((x) => x.studentId === studentId);
    if (u && patch.phone) u.phone = patch.phone;
    audit(db, ctx, "Profile updated", st.name);
    return { ok: true };
  },

  /* ----- Inventory, people & settings ----- */
  addBlock(
    db: Db,
    ctx: Ctx,
    b: { code: string; name: string; gender: Gender; floors: number; roomsPerFloor: number; type: RoomType; rent: number; ac: boolean; attachedBath: boolean },
  ): Result<{ blockId: string; rooms: number }> {
    const code = b.code.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,3}$/.test(code)) return fail("Use a short block code like A or B2.");
    if (!b.name.trim()) return fail("Name the block.");
    if (db.blocks.some((x) => x.code === code)) return fail(`Block ${code} already exists.`);
    if (b.floors < 1 || b.floors > 30) return fail("Floors must be 1 to 30.");
    if (b.roomsPerFloor < 0 || b.roomsPerFloor > 60) return fail("Rooms per floor must be 0 to 60.");
    if (b.roomsPerFloor > 0 && b.rent <= 0) return fail("Set the monthly rent per bed.");
    const blockId = ctx.id("blk");
    db.blocks.push({ id: blockId, code, name: b.name.trim().slice(0, 40), gender: b.gender, floors: b.floors });
    const beds = b.type === "single" ? 1 : b.type === "double" ? 2 : 3;
    for (let f = 1; f <= b.floors; f++)
      for (let i = 1; i <= b.roomsPerFloor; i++) {
        const rid = ctx.id("rm");
        const pos = String(i).padStart(2, "0");
        db.rooms.push({ id: rid, blockId, number: `${code}-${f}${pos}`, floor: f, type: b.type, ac: b.ac, attachedBath: b.attachedBath, balcony: false, rent: b.rent, fixture: `${code}-x${pos}` });
        for (let k = 0; k < beds; k++) db.beds.push({ id: `${rid}-${"ABC"[k]}`, roomId: rid, label: "ABC"[k], status: "free" });
      }
    audit(db, ctx, "Block added", `${code} ${b.name}: ${b.floors * b.roomsPerFloor} rooms`);
    for (const bed of db.beds.filter((x) => x.status === "free")) offerToWaitlist(db, ctx, bed.id);
    return { ok: true, blockId, rooms: b.floors * b.roomsPerFloor };
  },

  addRoom(db: Db, ctx: Ctx, r: { blockId: string; floor: number; number: string; type: RoomType; ac: boolean; attachedBath: boolean; balcony: boolean; rent: number }): Result {
    const block = db.blocks.find((b) => b.id === r.blockId);
    if (!block) return fail("Pick a block.");
    if (r.floor < 1 || r.floor > block.floors) return fail(`${block.name} has floors 1 to ${block.floors}.`);
    const bare = r.number.trim().replace(new RegExp(`^${block.code}-?`, "i"), "");
    if (!bare) return fail("Enter a room number.");
    const number = `${block.code}-${bare}`;
    if (db.rooms.some((x) => x.number.toLowerCase() === number.toLowerCase())) return fail(`Room ${number} already exists.`);
    if (r.rent <= 0) return fail("Set a monthly rent.");
    const rid = ctx.id("rm");
    const pos = bare.slice(-2);
    db.rooms.push({ id: rid, blockId: r.blockId, number, floor: r.floor, type: r.type, ac: r.ac, attachedBath: r.attachedBath, balcony: r.balcony, rent: r.rent, fixture: `${block.code}-x${pos}` });
    const n = r.type === "single" ? 1 : r.type === "double" ? 2 : 3;
    for (let i = 0; i < n; i++) db.beds.push({ id: `${rid}-${"ABC"[i]}`, roomId: rid, label: "ABC"[i], status: "free" });
    audit(db, ctx, "Room added", `${number} (${r.type})`);
    for (let i = 0; i < n; i++) offerToWaitlist(db, ctx, `${rid}-${"ABC"[i]}`);
    return { ok: true };
  },

  updateRoomRent(db: Db, ctx: Ctx, roomId: string, rent: number): void {
    const r = db.rooms.find((x) => x.id === roomId);
    if (!r || rent <= 0) return;
    audit(db, ctx, "Rent changed", `${r.number}: ${rupees(r.rent)} → ${rupees(rent)}`);
    r.rent = rent;
  },

  setBedBlocked(db: Db, ctx: Ctx, bedId: string, reason: string | null): Result {
    const b = db.beds.find((x) => x.id === bedId);
    if (!b) return fail("Bed not found.");
    if (reason !== null && b.status !== "free") return fail("Only a free bed can be blocked.");
    if (reason !== null && !reason.trim()) return fail("Say why the bed is blocked.");
    if (reason === null) {
      if (b.status !== "blocked") return fail("This bed isn't blocked.");
      b.blockedReason = undefined;
      audit(db, ctx, "Bed unblocked", roomLabel(db, bedId));
      freeBed(db, ctx, bedId);
    } else {
      b.status = "blocked";
      b.blockedReason = reason;
      audit(db, ctx, "Bed blocked", `${roomLabel(db, bedId)}: ${reason}`);
    }
    return { ok: true };
  },

  addStaff(db: Db, ctx: Ctx, s: { name: string; trade: ComplaintCategory; phone: string }): Result {
    if (!s.name.trim()) return fail("Add their name.");
    if (!/^\d{10}$/.test(s.phone)) return fail("Enter a 10-digit mobile number.");
    const staff: Staff = { id: ctx.id("stf"), name: s.name.trim().slice(0, 60), trade: s.trade, phone: s.phone, active: true };
    db.staff.push(staff);
    audit(db, ctx, "Staff added", `${staff.name} (${s.trade})`);
    return { ok: true };
  },

  removeStaff(db: Db, ctx: Ctx, staffId: string): Result {
    const s = db.staff.find((x) => x.id === staffId);
    if (!s || s.active === false) return fail("Already removed.");
    s.active = false;
    audit(db, ctx, "Staff removed", s.name);
    return { ok: true };
  },

  setWardenBlocks(db: Db, ctx: Ctx, userId: string, blockIds: string[], title?: string): Result {
    const u = db.users.find((x) => x.id === userId);
    if (!u || u.role !== "warden") return fail("Warden not found.");
    u.blockIds = blockIds.filter((id) => db.blocks.some((b) => b.id === id));
    if (title !== undefined) u.title = title.slice(0, 40);
    audit(db, ctx, "Warden blocks changed", `${u.name}: ${u.blockIds.length ? u.blockIds.map((id) => db.blocks.find((b) => b.id === id)?.code).join(", ") : "all blocks"}`);
    return { ok: true };
  },

  /** Remove someone's access. Students keep their history; their bed is freed. */
  removeMember(db: Db, ctx: Ctx, userId: string): Result {
    const u = db.users.find((x) => x.id === userId);
    if (!u) return fail("Person not found.");
    if (u.id === ctx.actor) return fail("You can't remove yourself.");
    if (u.role === "manager" && db.users.filter((x) => x.role === "manager").length <= 1) return fail("A hostel needs at least one manager.");
    if (u.studentId) {
      const bed = currentBedOf(db, u.studentId);
      if (bed) freeBed(db, ctx, bed.id);
      db.bookings.filter((b) => b.studentId === u.studentId && ["held", "pending", "offered"].includes(b.status)).forEach((b) => {
        b.status = "cancelled";
        const hb = db.beds.find((x) => x.id === b.bedId);
        if (hb && hb.status === "held" && hb.studentId === u.studentId) freeBed(db, ctx, hb.id);
      });
      db.waitlist.filter((w) => w.studentId === u.studentId && ["waiting", "offered"].includes(w.status)).forEach((w) => (w.status = "withdrawn"));
    }
    db.users = db.users.filter((x) => x.id !== userId);
    audit(db, ctx, "Access removed", `${u.name} (${u.role})`);
    return { ok: true };
  },

  updateSettings(db: Db, ctx: Ctx, patch: Partial<Settings>): void {
    const allowed: (keyof Settings)[] = ["hostelName", "holdMinutes", "offerHours", "parentConsentForAdults", "parentTimeoutHours", "lateGraceMinutes", "rebateMinDays", "messMonthly", "lateFeePerDay", "visitingFrom", "visitingTo", "aiDailyBudget", "sla", "timezone", "city", "upiId", "upiName"];
    const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k as keyof Settings)));
    Object.assign(db.settings, clean);
    audit(db, ctx, "Settings changed", Object.keys(clean).join(", "));
  },
};

export type Actions = typeof actions;
export type ActionName = keyof Actions;
export type ActionArgs<N extends ActionName> = Actions[N] extends (db: Db, ctx: Ctx, ...args: infer A) => unknown ? A : never;
export type ActionReturn<N extends ActionName> = ReturnType<Actions[N]>;

/** Add a person to a hostel (used by the server when someone accepts an invite or creates a hostel). */
export function addMember(db: Db, ctx: Ctx, user: User, student?: Omit<import("./types").Student, "credit">) {
  if (student) {
    db.students.push({ ...student, credit: 0 });
    user.studentId = student.id;
  }
  db.users = db.users.filter((u) => u.id !== user.id);
  db.users.push(user);
  if (user.role !== "manager") notify(db, ctx, "managers", `${user.name} joined`, user.role === "student" ? "New student account. They can now book a bed." : `Joined as ${user.title || "warden"}.`, "digest", "/manager/people");
  audit(db, ctx, "Joined", `${user.name} (${user.role})`);
}
