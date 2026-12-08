// Domain model for HostelHub. Money is always integer paise. Times are epoch ms (UTC).

export type Role = "student" | "warden" | "manager";
export type Gender = "M" | "F";

export interface User {
  id: string;
  role: Role;
  name: string;
  phone: string;
  email: string;
  /** Wardens: blocks they look after. */
  blockIds?: string[];
  /** Students: link to the student record. */
  studentId?: string;
  title?: string;
}

export type SleepTime = "early" | "normal" | "late";
export type StudyStyle = "silent" | "music" | "group";
export type Guests = "rarely" | "sometimes" | "often";
export type Diet = "veg" | "nonveg" | "egg";

export interface Habits {
  sleep: SleepTime;
  /** 1 (relaxed) to 5 (very tidy) */
  tidiness: 1 | 2 | 3 | 4 | 5;
  study: StudyStyle;
  guests: Guests;
  diet: Diet;
  /** Free text, optional. "Light sleeper", "I play guitar"… */
  note?: string;
}

export interface Student {
  id: string;
  name: string;
  roll: string;
  course: string;
  year: 1 | 2 | 3 | 4;
  gender: Gender;
  phone: string;
  dob: string; // yyyy-mm-dd
  parentName: string;
  parentPhone: string;
  habits: Habits;
  /** Credit balance in paise from overpayments. */
  credit: number;
}

export interface Block {
  id: string;
  code: string; // "A"
  name: string; // "Aravali"
  gender: Gender;
  floors: number;
}

export type RoomType = "single" | "double" | "triple";

export interface Room {
  id: string;
  blockId: string;
  number: string; // "A-214"
  floor: number;
  type: RoomType;
  ac: boolean;
  attachedBath: boolean;
  balcony: boolean;
  /** Rent per bed per month, paise. */
  rent: number;
  /** Shared fixture (riser pipe, panel) – used by repeat-fault insights. */
  fixture: string;
}

export type BedStatus = "free" | "held" | "occupied" | "blocked";

export interface Bed {
  id: string;
  roomId: string;
  label: string; // "A" | "B" | "C"
  status: BedStatus;
  blockedReason?: string;
  /** When status is held/occupied: who. */
  studentId?: string;
  /** Held beds: when the hold lapses. */
  heldUntil?: number;
  /** Occupied beds: expected move-out (end of term), used for vacancy forecasts. */
  vacatesOn?: number;
}

export type BookingStatus =
  | "held" // student is on the checkout step, bed locked for N minutes
  | "pending" // submitted, waiting for warden
  | "offered" // auto-offered from the waitlist, waiting for student
  | "approved"
  | "rejected"
  | "expired"
  | "cancelled";

export interface Booking {
  id: string;
  studentId: string;
  bedId: string;
  status: BookingStatus;
  source: "browse" | "waitlist" | "swap";
  createdAt: number;
  heldUntil?: number;
  offerExpiresAt?: number;
  decidedAt?: number;
  decidedBy?: string;
  note?: string;
  matchScore?: number;
}

export interface WaitlistEntry {
  id: string;
  studentId: string;
  blockId?: string;
  roomType?: RoomType;
  acOnly?: boolean;
  maxRent?: number;
  priority: "normal" | "medical";
  reason?: string;
  createdAt: number;
  status: "waiting" | "offered" | "done" | "withdrawn";
}

/** What a student wants in exchange for their current bed. */
export interface SwapWant {
  blockId?: string;
  floor?: number;
  roomType?: RoomType;
  ac?: boolean;
  roomId?: string;
}

export interface SwapRequest {
  id: string;
  studentId: string;
  fromBedId: string;
  want: SwapWant;
  reason: string;
  status: "open" | "matched" | "done" | "withdrawn";
  createdAt: number;
}

export interface SwapLeg {
  studentId: string;
  fromBedId: string;
  toBedId: string;
}

export interface SwapProposal {
  id: string;
  legs: SwapLeg[]; // 2-way or 3-way cycle
  requestIds: string[];
  acceptedBy: string[];
  status: "proposed" | "ready" | "approved" | "rejected" | "cancelled";
  createdAt: number;
}

export type ComplaintCategory =
  | "plumbing"
  | "electrical"
  | "wifi"
  | "furniture"
  | "cleaning"
  | "pest"
  | "security"
  | "mess"
  | "other";

export type Priority = "P1" | "P2" | "P3" | "P4";

export type ComplaintStatus =
  | "submitted"
  | "triaged"
  | "assigned"
  | "in_progress"
  | "on_hold"
  | "resolved"
  | "closed"
  | "rejected"
  | "escalated"
  | "merged";

export interface ComplaintEvent {
  at: number;
  by: string; // user id or "system"
  status: ComplaintStatus | "note" | "reopened";
  note?: string;
}

export interface Complaint {
  id: string;
  code: string; // "C-1042"
  studentId: string;
  roomId: string;
  title: string;
  description: string;
  category: ComplaintCategory;
  priority: Priority;
  status: ComplaintStatus;
  aiSource: "ai" | "rules" | null;
  aboutWarden: boolean;
  incidentId?: string;
  assignedTo?: string; // staff id
  slaDueAt?: number;
  createdAt: number;
  holdReason?: string;
  resolvedAt?: number;
  rating?: number;
  reopenCount: number;
  photo?: string; // small data URL
  events: ComplaintEvent[];
}

export interface Incident {
  id: string;
  title: string;
  category: ComplaintCategory;
  blockId: string;
  floor: number;
  complaintIds: string[];
  status: "open" | "resolved";
  createdAt: number;
}

export interface Staff {
  id: string;
  name: string;
  trade: ComplaintCategory;
  phone: string;
  /** False once removed; kept so old complaints still show who fixed them. */
  active?: boolean;
}

export type LeaveType = "home" | "outing" | "emergency";
export type LeaveStatus =
  | "awaiting_parent"
  | "awaiting_warden"
  | "approved" // pass issued, not yet left
  | "out"
  | "returned"
  | "rejected"
  | "cancelled";

export type ParentStatus = "not_required" | "pending" | "approved" | "declined" | "timed_out";

export interface LeaveEvent {
  at: number;
  by: string;
  text: string;
}

export interface LeaveRequest {
  id: string;
  studentId: string;
  type: LeaveType;
  from: number;
  to: number;
  destination: string;
  reason: string;
  status: LeaveStatus;
  parentStatus: ParentStatus;
  parentToken?: string;
  parentLinkExpiresAt?: number;
  /** When the warden sent the approval link to the parent. */
  parentLinkSentAt?: number;
  decidedBy?: string;
  decisionNote?: string;
  passSecret?: string;
  outAt?: number;
  inAt?: number;
  lateAlertedAt?: number;
  createdAt: number;
  events: LeaveEvent[];
}

export interface GateEvent {
  id: string;
  at: number;
  direction: "out" | "in";
  kind: "student" | "visitor";
  studentId?: string;
  visitId?: string;
  leaveId?: string;
  result: "ok" | "refused";
  reason?: string;
  offline: boolean;
  syncedAt?: number;
}

export type VisitStatus = "expected" | "awaiting_host" | "inside" | "left" | "refused" | "expired";

export interface Visit {
  id: string;
  hostStudentId: string;
  visitorName: string;
  visitorPhone: string;
  relation: string;
  expectedAt: number;
  code: string;
  status: VisitStatus;
  walkIn: boolean;
  idType?: string;
  idLast4?: string;
  checkInAt?: number;
  checkOutAt?: number;
  overstayAlerted?: boolean;
  createdAt: number;
}

export type InvoiceLineKind = "rent" | "mess" | "rebate" | "late_fee" | "adjustment" | "credit";

export interface InvoiceLine {
  kind: InvoiceLineKind;
  label: string;
  amount: number; // paise, negative = credit
}

export interface Invoice {
  id: string;
  number: string; // "INV-2612-0042"
  studentId: string;
  period: string; // "2026-12"
  lines: InvoiceLine[];
  dueAt: number;
  issuedAt: number;
}

export type PaymentStatus = "verifying" | "captured" | "failed" | "refunded";

export interface Payment {
  id: string;
  invoiceId: string;
  studentId: string;
  amount: number;
  method: "upi" | "card" | "cash" | "netbanking" | "wallet" | "online";
  status: PaymentStatus;
  gatewayRef: string;
  idempotencyKey: string;
  createdAt: number;
  settledAt?: number;
  /** UPI: the 12-digit UTR the student entered. Cash: receipt number. */
  note?: string;
  verifiedBy?: string;
}

export interface LedgerEntry {
  id: string;
  at: number;
  studentId: string;
  kind: "invoice" | "payment" | "refund" | "credit" | "adjustment";
  ref: string;
  debit: number;
  credit: number;
  note: string;
}

export type Meal = "breakfast" | "lunch" | "snacks" | "dinner";

export interface MealRating {
  id: string;
  studentId: string;
  date: string; // yyyy-mm-dd
  meal: Meal;
  rating: 1 | 2 | 3 | 4 | 5;
  comment?: string;
  at: number;
}

export interface Notice {
  id: string;
  title: string;
  body: string;
  audience: "all" | string; // block id
  urgent: boolean;
  at: number;
  by: string;
}

export interface Notification {
  id: string;
  userId: string; // user id, "wardens", "managers"
  title: string;
  body: string;
  level: "urgent" | "today" | "digest";
  at: number;
  read: boolean;
  link?: string;
}

export interface AuditEntry {
  id: string;
  at: number;
  actor: string;
  action: string;
  detail: string;
}

export interface SlaRule {
  respondMin: number;
  fixMin: number;
}

export interface Settings {
  hostelName: string;
  holdMinutes: number;
  offerHours: number;
  parentConsentForAdults: boolean;
  parentTimeoutHours: number;
  lateGraceMinutes: number;
  rebateMinDays: number;
  messMonthly: number; // paise
  lateFeePerDay: number; // paise
  visitingFrom: string; // "09:00"
  visitingTo: string; // "19:00"
  aiDailyBudget: number; // calls
  sla: Record<Priority, SlaRule>;
  /** IANA zone the hostel runs on. */
  timezone: string;
  city?: string;
  /** UPI VPA students pay to, e.g. sunrise@okhdfc. Empty = pay at the office only. */
  upiId?: string;
  /** Name shown in the UPI app. */
  upiName?: string;
}

export interface Db {
  version: number;
  seededAt: number;
  settings: Settings;
  users: User[];
  students: Student[];
  blocks: Block[];
  rooms: Room[];
  beds: Bed[];
  bookings: Booking[];
  waitlist: WaitlistEntry[];
  swapRequests: SwapRequest[];
  swapProposals: SwapProposal[];
  complaints: Complaint[];
  incidents: Incident[];
  staff: Staff[];
  leaves: LeaveRequest[];
  gateEvents: GateEvent[];
  visits: Visit[];
  invoices: Invoice[];
  payments: Payment[];
  ledger: LedgerEntry[];
  ratings: MealRating[];
  notices: Notice[];
  notifications: Notification[];
  audit: AuditEntry[];
  aiCallsToday: number;
  counters: { complaint: number; invoice: number };
}
