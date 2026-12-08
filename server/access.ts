// Who may do what, and what each person may see.
import type { ActionName } from "../src/lib/engine";
import type { Db, Student, User } from "../src/lib/types";

type Check = (db: Db, me: User, args: unknown[]) => string | null;

const NOT_YOURS = "You can't change someone else's record.";
const mine = (me: User, studentId: unknown) => (me.studentId && studentId === me.studentId ? null : NOT_YOURS);
const ownBooking = (db: Db, me: User, id: unknown) => mine(me, db.bookings.find((b) => b.id === id)?.studentId);
const staffRoles = new Set(["warden", "manager"]);

export function audience(me: User) {
  return [me.id, me.role === "warden" ? "wardens" : me.role === "manager" ? "managers" : `student:${me.studentId}`];
}

/** Rules per action. Students act only on their own records; wardens run daily operations; managers also run money and setup. */
const RULES: Record<ActionName, { roles: ("student" | "warden" | "manager")[]; check?: Check }> = {
  holdBed: { roles: ["student"], check: (_db, me, a) => mine(me, a[0]) },
  confirmBooking: { roles: ["student"], check: (db, me, a) => ownBooking(db, me, a[0]) },
  releaseHold: { roles: ["student"], check: (db, me, a) => ownBooking(db, me, a[0]) },
  cancelBooking: { roles: ["student", "warden", "manager"], check: (db, me, a) => (staffRoles.has(me.role) ? null : ownBooking(db, me, a[0])) },
  approveBooking: { roles: ["warden", "manager"] },
  rejectBooking: { roles: ["warden", "manager"] },
  acceptOffer: { roles: ["student"], check: (db, me, a) => ownBooking(db, me, a[0]) },
  declineOffer: { roles: ["student"], check: (db, me, a) => ownBooking(db, me, a[0]) },
  joinWaitlist: { roles: ["student"], check: (_db, me, a) => mine(me, (a[0] as { studentId?: string })?.studentId) },
  leaveWaitlist: { roles: ["student"], check: (db, me, a) => mine(me, db.waitlist.find((w) => w.id === a[0])?.studentId) },
  vacateBed: { roles: ["warden", "manager"] },
  postSwap: { roles: ["student"], check: (_db, me, a) => mine(me, a[0]) },
  withdrawSwap: { roles: ["student"], check: (db, me, a) => mine(me, db.swapRequests.find((r) => r.id === a[0])?.studentId) },
  acceptSwap: { roles: ["student"], check: (_db, me, a) => mine(me, a[1]) },
  declineSwap: { roles: ["student"], check: (_db, me, a) => mine(me, a[1]) },
  approveSwap: { roles: ["warden", "manager"] },
  rejectSwap: { roles: ["warden", "manager"] },
  createComplaint: { roles: ["student"], check: (_db, me, a) => mine(me, (a[0] as { studentId?: string })?.studentId) },
  assignComplaint: { roles: ["warden", "manager"] },
  startComplaint: { roles: ["warden", "manager"] },
  holdComplaint: { roles: ["warden", "manager"] },
  resumeComplaint: { roles: ["warden", "manager"] },
  resolveComplaint: { roles: ["warden", "manager"] },
  closeComplaint: { roles: ["student"], check: (db, me, a) => mine(me, db.complaints.find((c) => c.id === a[0])?.studentId) },
  reopenComplaint: { roles: ["student"], check: (db, me, a) => mine(me, db.complaints.find((c) => c.id === a[0])?.studentId) },
  rejectComplaint: { roles: ["warden", "manager"] },
  updateComplaintFields: { roles: ["warden", "manager"] },
  applyLeave: { roles: ["student"], check: (_db, me, a) => mine(me, (a[0] as { studentId?: string })?.studentId) },
  markParentLinkSent: { roles: ["warden", "manager"] },
  parentDecision: { roles: [] }, // only through the public parent page
  decideLeave: { roles: ["warden", "manager"] },
  cancelLeave: { roles: ["student", "warden", "manager"], check: (db, me, a) => (staffRoles.has(me.role) ? null : mine(me, db.leaves.find((l) => l.id === a[0])?.studentId)) },
  scanStudentPass: { roles: ["warden", "manager"] },
  syncGate: { roles: ["warden", "manager"] },
  registerVisit: { roles: ["student"], check: (_db, me, a) => mine(me, (a[0] as { hostStudentId?: string })?.hostStudentId) },
  checkInVisitor: { roles: ["warden", "manager"] },
  walkIn: { roles: ["warden", "manager"] },
  hostDecision: { roles: ["student", "warden", "manager"], check: (db, me, a) => (staffRoles.has(me.role) ? null : mine(me, db.visits.find((v) => v.id === a[0])?.hostStudentId)) },
  checkOutVisitor: { roles: ["warden", "manager"] },
  cancelVisit: { roles: ["student"], check: (db, me, a) => mine(me, db.visits.find((v) => v.id === a[0])?.hostStudentId) },
  payInvoice: { roles: ["student"], check: (db, me, a) => mine(me, db.invoices.find((i) => i.id === a[0])?.studentId) },
  verifyPayment: { roles: ["manager"] },
  recordGatewayPayment: { roles: [] }, // only the server, after Razorpay confirms
  recordCash: { roles: ["manager"] },
  refundCredit: { roles: ["manager"] },
  generateInvoices: { roles: ["manager"] },
  rateMeal: { roles: ["student"], check: (_db, me, a) => mine(me, a[0]) },
  postNotice: { roles: ["warden", "manager"] },
  markAllRead: { roles: ["student", "warden", "manager"], check: (_db, me, a) => (Array.isArray(a[0]) && a[0].every((x) => audience(me).includes(x)) ? null : NOT_YOURS) },
  updateProfile: { roles: ["student"], check: (_db, me, a) => mine(me, a[0]) },
  addBlock: { roles: ["manager"] },
  addRoom: { roles: ["manager"] },
  updateRoomRent: { roles: ["manager"] },
  setBedBlocked: { roles: ["warden", "manager"] },
  addStaff: { roles: ["manager"] },
  removeStaff: { roles: ["manager"] },
  setWardenBlocks: { roles: ["manager"] },
  removeMember: { roles: ["manager"] },
  updateSettings: { roles: ["manager"] },
};

export function canRun(name: string, db: Db, me: User, args: unknown[]): string | null {
  const rule = RULES[name as ActionName];
  if (!rule) return "Unknown action.";
  if (!rule.roles.includes(me.role)) return "Your role can't do this.";
  return rule.check ? rule.check(db, me, args) : null;
}

/** Actions a browser may ask for. Ones with no roles are run only by the server itself. */
export const isAction = (name: string): name is ActionName => Object.hasOwn(RULES, name) && RULES[name as ActionName].roles.length > 0;

/** Allowed to send a client-side timestamp (scans queued while the gate had no network). */
export const OFFLINE_ACTIONS = new Set<ActionName>(["scanStudentPass", "checkInVisitor", "syncGate"]);

/* ---------------- What each role can see ---------------- */

function anonymous(s: Student): Student {
  return { ...s, name: "Student", roll: "", phone: "", dob: "", parentName: "", parentPhone: "", credit: 0, course: s.course, habits: { ...s.habits, note: s.habits.note } };
}

/** The slice of the hostel a person may see. Students get their own records plus what booking and swaps need, anonymised. */
export function project(db: Db, me: User, aiCallsToday: number): Db {
  if (me.role === "manager") return { ...db, aiCallsToday };
  if (me.role === "warden") {
    // Wardens never see complaints about staff (they go to the manager only), or the audit log.
    return {
      ...db,
      complaints: db.complaints.filter((c) => !c.aboutWarden),
      notifications: db.notifications.filter((n) => n.userId !== "managers"),
      audit: [],
      aiCallsToday,
    };
  }
  const sid = me.studentId ?? "";
  const myBed = db.beds.find((b) => b.studentId === sid && b.status === "occupied");
  const roommates = new Set(myBed ? db.beds.filter((b) => b.roomId === myBed.roomId && b.studentId).map((b) => b.studentId!) : []);
  const ids = new Set(audience(me));
  const myComplaints = db.complaints.filter((c) => c.studentId === sid);
  const myIncidents = new Set(myComplaints.map((c) => c.incidentId).filter(Boolean));
  const myVisits = db.visits.filter((v) => v.hostStudentId === sid);
  const myVisitIds = new Set(myVisits.map((v) => v.id));
  return {
    ...db,
    users: db.users.filter((u) => u.id === me.id || u.role !== "student").map((u) => (u.id === me.id ? u : { ...u, phone: "", email: "" })),
    students: db.students.map((s) => (s.id === sid ? s : roommates.has(s.id) ? { ...anonymous(s), name: s.name, course: s.course } : anonymous(s))),
    bookings: db.bookings.filter((b) => b.studentId === sid),
    waitlist: db.waitlist.map((w) => (w.studentId === sid ? w : { ...w, studentId: "", reason: undefined })),
    swapRequests: db.swapRequests.filter((r) => r.studentId === sid || r.status === "open").map((r) => (r.studentId === sid ? r : { ...r, reason: "" })),
    swapProposals: db.swapProposals.filter((p) => p.legs.some((l) => l.studentId === sid)),
    complaints: myComplaints,
    incidents: db.incidents.filter((i) => myIncidents.has(i.id)),
    staff: db.staff.map((s) => ({ ...s, phone: "" })),
    leaves: db.leaves.filter((l) => l.studentId === sid).map((l) => ({ ...l, parentToken: undefined })),
    gateEvents: db.gateEvents.filter((g) => g.studentId === sid || (g.visitId && myVisitIds.has(g.visitId))),
    visits: myVisits,
    invoices: db.invoices.filter((i) => i.studentId === sid),
    payments: db.payments.filter((p) => p.studentId === sid),
    ledger: db.ledger.filter((l) => l.studentId === sid),
    ratings: db.ratings.map((r) => (r.studentId === sid ? r : { ...r, studentId: "", comment: undefined })),
    notices: db.notices.filter((n) => n.audience === "all" || (myBed && db.rooms.find((r) => r.id === myBed.roomId)?.blockId === n.audience)),
    notifications: db.notifications.filter((n) => ids.has(n.userId)).slice(0, 200),
    audit: [],
    aiCallsToday: 0,
  };
}
