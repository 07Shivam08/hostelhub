// One place that maps every status to a label + tone, so the same state looks the same everywhere.
import { AlertTriangle, CheckCircle2, Clock, CircleDashed, PauseCircle, XCircle } from "lucide-react";
import { Badge, type Tone } from "./ui";
import type { BookingStatus, ComplaintStatus, LeaveStatus, ParentStatus, PaymentStatus, Priority, VisitStatus } from "@/lib/types";
import { duration } from "@/lib/format";

const icon = (tone: Tone) => {
  const cls = "size-3.5";
  if (tone === "good") return <CheckCircle2 className={cls} aria-hidden />;
  if (tone === "bad") return <AlertTriangle className={cls} aria-hidden />;
  if (tone === "warn") return <Clock className={cls} aria-hidden />;
  if (tone === "neutral") return <CircleDashed className={cls} aria-hidden />;
  return undefined;
};

export const COMPLAINT_STATUS: Record<ComplaintStatus, { label: string; tone: Tone }> = {
  submitted: { label: "Submitted", tone: "neutral" },
  triaged: { label: "Waiting to assign", tone: "neutral" },
  assigned: { label: "Assigned", tone: "info" },
  in_progress: { label: "In progress", tone: "info" },
  on_hold: { label: "On hold", tone: "warn" },
  resolved: { label: "Fixed, confirm?", tone: "good" },
  closed: { label: "Closed", tone: "neutral" },
  rejected: { label: "Closed without action", tone: "neutral" },
  escalated: { label: "Past deadline", tone: "bad" },
  merged: { label: "Grouped", tone: "info" },
};

export function ComplaintBadge({ status }: { status: ComplaintStatus }) {
  const s = COMPLAINT_STATUS[status];
  return (
    <Badge tone={s.tone} icon={status === "on_hold" ? <PauseCircle className="size-3.5" aria-hidden /> : icon(s.tone)}>
      {s.label}
    </Badge>
  );
}

export function PriorityBadge({ p }: { p: Priority }) {
  const map: Record<Priority, { tone: Tone; label: string }> = {
    P1: { tone: "bad", label: "P1 Safety" },
    P2: { tone: "warn", label: "P2 Essential" },
    P3: { tone: "neutral", label: "P3 Comfort" },
    P4: { tone: "neutral", label: "P4 Minor" },
  };
  return <Badge tone={map[p].tone}>{map[p].label}</Badge>;
}

/** Deadline chip: "6 h left", "2 h over". */
export function SlaChip({ dueAt, now, paused }: { dueAt?: number; now: number; paused?: boolean }) {
  if (!dueAt) return null;
  if (paused) return <Badge tone="warn" icon={<PauseCircle className="size-3.5" aria-hidden />}>Clock paused</Badge>;
  const left = dueAt - now;
  if (left < 0) return <Badge tone="bad" icon={icon("bad")}>{duration(left)} over</Badge>;
  return <Badge tone={left < 4 * 3_600_000 ? "warn" : "neutral"} icon={<Clock className="size-3.5" aria-hidden />}>{duration(left)} left</Badge>;
}

export const LEAVE_STATUS: Record<LeaveStatus, { label: string; tone: Tone }> = {
  awaiting_parent: { label: "Waiting for parent", tone: "warn" },
  awaiting_warden: { label: "Waiting for warden", tone: "warn" },
  approved: { label: "Approved · pass ready", tone: "good" },
  out: { label: "Out", tone: "info" },
  returned: { label: "Returned", tone: "neutral" },
  rejected: { label: "Rejected", tone: "bad" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export function LeaveBadge({ status, overdue }: { status: LeaveStatus; overdue?: boolean }) {
  if (overdue) return <Badge tone="bad" icon={icon("bad")}>Overdue</Badge>;
  const s = LEAVE_STATUS[status];
  return <Badge tone={s.tone} icon={icon(s.tone)}>{s.label}</Badge>;
}

export const PARENT_STATUS: Record<ParentStatus, { label: string; tone: Tone }> = {
  not_required: { label: "Parent not needed", tone: "neutral" },
  pending: { label: "Parent hasn't replied", tone: "warn" },
  approved: { label: "Parent approved", tone: "good" },
  declined: { label: "Parent declined", tone: "bad" },
  timed_out: { label: "Parent didn't reply", tone: "warn" },
};

export function BookingBadge({ status }: { status: BookingStatus }) {
  const map: Record<BookingStatus, { label: string; tone: Tone }> = {
    held: { label: "On hold for you", tone: "warn" },
    pending: { label: "Waiting for warden", tone: "warn" },
    offered: { label: "Offered to you", tone: "info" },
    approved: { label: "Confirmed", tone: "good" },
    rejected: { label: "Not approved", tone: "bad" },
    expired: { label: "Expired", tone: "neutral" },
    cancelled: { label: "Cancelled", tone: "neutral" },
  };
  return <Badge tone={map[status].tone} icon={icon(map[status].tone)}>{map[status].label}</Badge>;
}

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const map: Record<PaymentStatus, { label: string; tone: Tone }> = {
    verifying: { label: "Office checking", tone: "warn" },
    captured: { label: "Paid", tone: "good" },
    failed: { label: "Failed", tone: "bad" },
    refunded: { label: "Refunded", tone: "neutral" },
  };
  return <Badge tone={map[status].tone} icon={status === "failed" ? <XCircle className="size-3.5" aria-hidden /> : icon(map[status].tone)}>{map[status].label}</Badge>;
}

export function InvoiceBadge({ status }: { status: "paid" | "verifying" | "part_paid" | "overdue" | "open" }) {
  const map = {
    paid: { label: "Paid", tone: "good" as Tone },
    verifying: { label: "Office checking", tone: "warn" as Tone },
    part_paid: { label: "Part paid", tone: "warn" as Tone },
    overdue: { label: "Overdue", tone: "bad" as Tone },
    open: { label: "Due", tone: "info" as Tone },
  }[status];
  return <Badge tone={map.tone} icon={icon(map.tone)}>{map.label}</Badge>;
}

export function VisitBadge({ status }: { status: VisitStatus }) {
  const map: Record<VisitStatus, { label: string; tone: Tone }> = {
    expected: { label: "Code sent", tone: "info" },
    awaiting_host: { label: "At the gate, needs you", tone: "warn" },
    inside: { label: "Inside", tone: "good" },
    left: { label: "Left", tone: "neutral" },
    refused: { label: "Not allowed", tone: "bad" },
    expired: { label: "Cancelled", tone: "neutral" },
  };
  return <Badge tone={map[status].tone} icon={icon(map[status].tone)}>{map[status].label}</Badge>;
}
