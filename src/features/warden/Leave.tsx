import { AlarmClock, CalendarClock, ChevronDown, Copy, DoorOpen, MessageCircle, MessageSquareText, Phone, Send } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useDb } from "@/lib/store";
import { MIN, invoiceState, isOverdue } from "@/lib/rules";
import { cn, duration, fmtDayTime, plural, relTime } from "@/lib/format";
import { Badge, Button, Card, Dialog, Empty, Field, PageHeader, TabPanel, Tabs, Textarea, useNow } from "@/components/ui";
import { LeaveBadge, PARENT_STATUS } from "@/components/status";
import { useWardenScope } from "./Today";
import { PAGE_CLS, StatTile } from "./bits";
import type { Invoice, LeaveRequest, Payment, Settings } from "@/lib/types";

/** Context a warden needs to decide in one glance: parent status, dues, return record. */
export function LeaveContextChips({
  leave,
  leaves,
  invoices,
  payments,
  settings,
  now,
}: {
  leave: LeaveRequest;
  leaves: LeaveRequest[];
  invoices: Invoice[];
  payments: Payment[];
  settings: Settings;
  now: number;
}) {
  const parent = PARENT_STATUS[leave.parentStatus];
  const dueTotal = invoices
    .filter((i) => i.studentId === leave.studentId)
    .reduce((sum, i) => sum + invoiceState(i, payments, now).due, 0);
  const past = leaves
    .filter((l) => l.studentId === leave.studentId && l.status === "returned" && l.inAt)
    .sort((a, b) => b.inAt! - a.inAt!)
    .slice(0, 4);
  const late = past.filter((l) => l.inAt! > l.to + settings.lateGraceMinutes * MIN).length;
  return (
    <div className="flex flex-wrap gap-1.5">
      <Badge tone={parent.tone}>{parent.label}</Badge>
      <Badge tone={dueTotal > 0 ? "warn" : "good"}>{dueTotal > 0 ? `₹${Math.round(dueTotal / 100).toLocaleString("en-IN")} due` : "No dues"}</Badge>
      {past.length === 0 ? (
        <Badge>First leave</Badge>
      ) : late ? (
        <Badge tone="warn">{plural(late, "late return")} of last {past.length}</Badge>
      ) : (
        <Badge>Last {past.length} returns on time</Badge>
      )}
    </div>
  );
}

/** Approve with a reason (needed when the parent didn't reply) or reject with a reason. */
export function LeaveDecisionDialog({ leave, approve, onClose }: { leave: LeaveRequest; approve: boolean; onClose: () => void }) {
  const decideLeave = useDb((s) => s.decideLeave);
  const name = useDb((s) => s.db.students.find((x) => x.id === leave.studentId)?.name ?? "Student");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const needsNote = !approve || leave.parentStatus === "timed_out";
  const submit = () => {
    const r = decideLeave(leave.id, approve, note.trim() || undefined);
    if (!r.ok) return setError(r.error);
    toast.success(approve ? `Approved. ${name}'s gate pass is ready.` : `Rejected. ${name} has been told why.`);
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={approve ? `Approve ${name}'s leave` : `Reject ${name}'s leave`}
      description={`${leave.destination} · ${fmtDayTime(leave.from)} → ${fmtDayTime(leave.to)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={approve ? "primary" : "danger"} onClick={submit} disabled={needsNote && !note.trim()}>
            {approve ? "Approve" : "Reject"}
          </Button>
        </>
      }
    >
      {leave.parentStatus === "timed_out" && approve && (
        <p className="mb-3 rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning">The parent didn't reply within the time limit, so a reason is required. It's saved in the audit log.</p>
      )}
      <Field label={needsNote ? "Reason" : "Note (optional)"} htmlFor="leave-note" error={error ?? undefined} hint={approve ? undefined : "The student sees this."}>
        <Textarea id="leave-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={approve ? "Called the parent, confirmed travel" : "Exams on Monday; apply after the 15th"} autoFocus />
      </Field>
    </Dialog>
  );
}

type Tab = "decide" | "out" | "upcoming" | "history";

export function WardenLeave() {
  const scope = useWardenScope();
  const now = useNow(30_000);
  const leaves = useDb((s) => s.db.leaves);
  const settings = useDb((s) => s.db.settings);
  const invoices = useDb((s) => s.db.invoices);
  const payments = useDb((s) => s.db.payments);
  const decideLeave = useDb((s) => s.decideLeave);
  const [tab, setTab] = useState<Tab>("decide");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [decision, setDecision] = useState<{ leave: LeaveRequest; approve: boolean } | null>(null);

  const mine = useMemo(() => leaves.filter((l) => scope.inScopeStudent(l.studentId)), [leaves, scope]);
  const decide = useMemo(
    () => mine.filter((l) => l.status === "awaiting_warden").sort((a, b) => (a.type === "emergency" ? -1 : b.type === "emergency" ? 1 : a.from - b.from)),
    [mine],
  );
  const awaitingParent = useMemo(() => mine.filter((l) => l.status === "awaiting_parent").sort((a, b) => a.from - b.from), [mine]);
  const toSend = awaitingParent.filter((l) => !l.parentLinkSentAt);
  const waitingParent = awaitingParent.filter((l) => l.parentLinkSentAt);
  const out = useMemo(
    () =>
      mine
        .filter((l) => l.status === "out")
        .sort((a, b) => Number(isOverdue(b, settings, now)) - Number(isOverdue(a, settings, now)) || a.to - b.to),
    [mine, settings, now],
  );
  const upcoming = useMemo(() => mine.filter((l) => l.status === "approved").sort((a, b) => a.from - b.from), [mine]);
  const history = useMemo(
    () =>
      mine
        .filter((l) => ["returned", "rejected", "cancelled"].includes(l.status))
        .sort((a, b) => (b.inAt ?? b.createdAt) - (a.inAt ?? a.createdAt))
        .slice(0, 50),
    [mine],
  );

  const bulkable = decide.filter((l) => l.parentStatus === "approved" || l.parentStatus === "not_required");
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const approveSelected = () => {
    let ok = 0;
    const failed: string[] = [];
    for (const id of selected) {
      const r = decideLeave(id, true);
      if (r.ok) ok++;
      else failed.push(r.error);
    }
    setSelected(new Set());
    if (ok) toast.success(`Approved ${plural(ok, "leave request")}. Gate passes are ready.`);
    if (failed.length) toast.error(`${failed.length} couldn't be approved: ${failed[0]}`);
  };
  const approveOne = (l: LeaveRequest) => {
    if (l.parentStatus === "timed_out") return setDecision({ leave: l, approve: true });
    const r = decideLeave(l.id, true);
    if (!r.ok) toast.error(r.error);
    else toast.success(`Approved. ${scope.studentName(l.studentId)}'s gate pass is ready.`);
  };
  const overdueCount = out.filter((l) => isOverdue(l, settings, now)).length;

  return (
    <div className={PAGE_CLS}>
      <PageHeader title="Leave" description="Approve requests, see who is out, and spot late returns." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile icon={<DoorOpen aria-hidden />} tone={decide.length ? "warn" : "primary"} label="Waiting for you" value={decide.length} hint={decide.length ? `${bulkable.length} ready for one-tap approval` : "All caught up"} />
        <StatTile icon={<Send aria-hidden />} tone={toSend.length ? "bad" : "ai"} label="Parent links to send" value={toSend.length} hint={toSend.length ? "Parents can't answer until you send them" : `${waitingParent.length} waiting on a parent`} hintTone={toSend.length ? "bad" : undefined} />
        <StatTile icon={<AlarmClock aria-hidden />} tone={overdueCount ? "bad" : "good"} label="Out now" value={out.length} hint={overdueCount ? `${overdueCount} late back` : "Nobody late"} hintTone={overdueCount ? "bad" : undefined} />
        <StatTile icon={<CalendarClock aria-hidden />} label="Approved, not left yet" value={upcoming.length} hint="Their gate pass is ready" />
      </div>
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as Tab)}
        tabs={[
          { value: "decide", label: <>Needs you <Count n={decide.length + toSend.length} bad={toSend.length > 0} /></> },
          { value: "out", label: <>Out now <Count n={out.length} bad={overdueCount > 0} /></> },
          { value: "upcoming", label: <>Upcoming <Count n={upcoming.length} /></> },
          { value: "history", label: "History" },
        ]}
      >
        <TabPanel value="decide" className="flex flex-col gap-6">
          {toSend.length > 0 && (
            <section aria-labelledby="send-h">
              <h2 id="send-h" className="mb-1 text-base font-semibold">
                Send the approval link to the parent <span className="text-sm font-normal text-muted-foreground">· {toSend.length}</span>
              </h2>
              <p className="mb-2 text-[13px] text-muted-foreground">Parents can't approve until they get the link. Send it from your phone on WhatsApp or SMS; they don't need an app or login.</p>
              <Card className="border-warning/50">
                <ul className="divide-y divide-border">
                  {toSend.map((l) => (
                    <LeaveRow key={l.id} leave={l} now={now} context={<ParentLinkActions leave={l} now={now} />} />
                  ))}
                </ul>
              </Card>
            </section>
          )}

          <Card>
            {bulkable.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2.5">
                <label className="flex items-center gap-2 text-[13px] font-medium">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--primary)]"
                    checked={bulkable.length > 0 && bulkable.every((l) => selected.has(l.id))}
                    onChange={(e) => setSelected(e.target.checked ? new Set(bulkable.map((l) => l.id)) : new Set())}
                  />
                  Select all with parent approval
                </label>
                <Button size="sm" className="ml-auto" disabled={selected.size === 0} onClick={approveSelected}>
                  Approve selected{selected.size ? ` (${selected.size})` : ""}
                </Button>
              </div>
            )}
            {decide.length === 0 ? (
              <Empty icon={<DoorOpen />} title="All caught up">No leave requests are waiting for you.</Empty>
            ) : (
              <ul className="divide-y divide-border">
                {decide.map((l) => (
                  <LeaveRow
                    key={l.id}
                    leave={l}
                    now={now}
                    selectable={bulkable.includes(l)}
                    selected={selected.has(l.id)}
                    onSelect={() => toggle(l.id)}
                    context={<LeaveContextChips leave={l} leaves={leaves} invoices={invoices} payments={payments} settings={settings} now={now} />}
                    actions={
                      <>
                        <Button size="sm" variant="secondary" onClick={() => setDecision({ leave: l, approve: false })}>
                          Reject
                        </Button>
                        <Button size="sm" onClick={() => approveOne(l)}>
                          Approve
                        </Button>
                      </>
                    }
                  />
                ))}
              </ul>
            )}
          </Card>

          <section aria-labelledby="wp-h">
            <h2 id="wp-h" className="mb-2 text-base font-semibold">
              Waiting for parent <span className="text-sm font-normal text-muted-foreground">· {waitingParent.length}</span>
            </h2>
            <Card>
              {waitingParent.length === 0 ? (
                <p className="px-4 py-5 text-sm text-muted-foreground">No sent links are waiting on a parent's answer.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {waitingParent.map((l) => (
                    <LeaveRow
                      key={l.id}
                      leave={l}
                      now={now}
                      context={<ParentLinkActions leave={l} now={now} />}
                    />
                  ))}
                </ul>
              )}
            </Card>
          </section>
        </TabPanel>

        <TabPanel value="out">
          <Card>
            {out.length === 0 ? (
              <Empty icon={<DoorOpen />} title="Everyone is in">Students who scan out at the gate appear here.</Empty>
            ) : (
              <ul className="divide-y divide-border">
                {out.map((l) => {
                  const late = isOverdue(l, settings, now);
                  const parentPhone = scope.studentById.get(l.studentId)?.parentPhone;
                  return (
                    <LeaveRow
                      key={l.id}
                      leave={l}
                      now={now}
                      overdue={late}
                      context={
                        <p className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs", late ? "text-danger" : "text-muted-foreground")}>
                          <span>{late ? `${duration(now - l.to)} late` : now > l.to ? `Due back ${relTime(l.to, now)}` : `Due back in ${duration(l.to - now)}`}</span>
                          {parentPhone && (
                            <span className="inline-flex items-center gap-1 text-secondary-foreground">
                              <Phone className="size-3" aria-hidden /> Parent <span className="select-all tnum">{parentPhone}</span>
                            </span>
                          )}
                        </p>
                      }
                    />
                  );
                })}
              </ul>
            )}
          </Card>
        </TabPanel>

        <TabPanel value="upcoming">
          <Card>
            {upcoming.length === 0 ? (
              <Empty icon={<DoorOpen />} title="No approved leave coming up" />
            ) : (
              <ul className="divide-y divide-border">
                {upcoming.map((l) => (
                  <LeaveRow key={l.id} leave={l} now={now} context={<p className="text-xs text-muted-foreground">Leaves {relTime(l.from, now)}</p>} />
                ))}
              </ul>
            )}
          </Card>
        </TabPanel>

        <TabPanel value="history">
          <Card>
            {history.length === 0 ? (
              <Empty icon={<DoorOpen />} title="No past leave yet" />
            ) : (
              <ul className="divide-y divide-border">
                {history.map((l) => (
                  <LeaveRow key={l.id} leave={l} now={now} />
                ))}
              </ul>
            )}
          </Card>
        </TabPanel>
      </Tabs>

      {decision && <LeaveDecisionDialog leave={decision.leave} approve={decision.approve} onClose={() => setDecision(null)} />}
    </div>
  );
}

/** WhatsApp, SMS or copy: the parent's single-use approval link. */
function ParentLinkActions({ leave: l, now }: { leave: LeaveRequest; now: number }) {
  const student = useDb((s) => s.db.students.find((x) => x.id === l.studentId));
  const hostelName = useDb((s) => s.db.settings.hostelName);
  const markSent = useDb((s) => s.markParentLinkSent);
  if (!l.parentToken || !student) return null;
  const link = `${window.location.origin}/consent/${l.parentToken}`;
  const first = student.name.split(" ")[0];
  const msg = `${first} has asked for leave from ${fmtDayTime(l.from)} to ${fmtDayTime(l.to)} (${l.destination}). Please approve or decline: ${link}  – ${hostelName}`;
  const phone = student.parentPhone.replace(/\D/g, "").slice(-10);
  const record = (channel: "whatsapp" | "sms" | "copied") => {
    const r = markSent(l.id, channel);
    if (!r.ok) toast.error(r.error);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(msg);
      toast.success("Message with link copied");
      record("copied");
    } catch {
      toast.error("Couldn't copy. Select the link and copy it yourself.");
    }
  };
  const expires = l.parentLinkExpiresAt ? (l.parentLinkExpiresAt > now ? `Link expires in ${duration(l.parentLinkExpiresAt - now)}. After that you decide.` : "Link expired. You can decide now.") : "";
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">
        {student.parentName ? `${student.parentName} · ` : ""}
        <span className="tnum">{phone || "No parent number"}</span>
        {l.parentLinkSentAt ? ` · Link sent ${relTime(l.parentLinkSentAt, now)}` : ""}
        {expires ? ` · ${expires}` : ""}
      </p>
      <div className="flex flex-wrap gap-2">
        {phone && (
          <>
            <a
              href={`https://wa.me/91${phone}?text=${encodeURIComponent(msg)}`}
              target="_blank"
              rel="noreferrer"
              onClick={() => record("whatsapp")}
              className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium", l.parentLinkSentAt ? "border border-border-strong bg-card hover:bg-muted" : "bg-primary text-primary-foreground hover:opacity-90")}
            >
              <MessageCircle className="size-4" aria-hidden /> {l.parentLinkSentAt ? "Send again on WhatsApp" : "Send on WhatsApp"}
            </a>
            <a href={`sms:+91${phone}?body=${encodeURIComponent(msg)}`} onClick={() => record("sms")} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-card px-3 text-[13px] font-medium hover:bg-muted">
              <MessageSquareText className="size-4" aria-hidden /> SMS
            </a>
          </>
        )}
        <Button size="sm" variant="secondary" onClick={() => void copy()}>
          <Copy className="size-4" aria-hidden /> Copy link
        </Button>
      </div>
    </div>
  );
}

function Count({ n, bad }: { n: number; bad?: boolean }) {
  if (!n) return null;
  return <span className={cn("rounded-full px-1.5 text-xs tnum", bad ? "bg-danger-soft text-danger" : "bg-muted text-muted-foreground")}>{n}</span>;
}

function LeaveRow({
  leave: l,
  overdue,
  context,
  actions,
  selectable,
  selected,
  onSelect,
}: {
  leave: LeaveRequest;
  now: number;
  overdue?: boolean;
  context?: ReactNode;
  actions?: ReactNode;
  selectable?: boolean;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const scope = useWardenScope();
  const [open, setOpen] = useState(false);
  const room = scope.roomOfStudent(l.studentId);
  const name = scope.studentName(l.studentId);
  return (
    <li className="flex gap-3 px-4 py-3">
      {onSelect !== undefined && (
        <div className="w-4 shrink-0 pt-1">
          {selectable && <input type="checkbox" aria-label={`Select ${name}`} className="size-4 accent-[var(--primary)]" checked={selected} onChange={onSelect} />}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              {name}
              <span className="font-normal text-muted-foreground">{room?.number ?? "No room"}</span>
              {l.type === "emergency" && <Badge tone="bad">Emergency</Badge>}
              {l.type === "outing" && <Badge>Outing</Badge>}
            </p>
            <p className="text-[13px] text-secondary-foreground">
              {l.destination} · <span className="tnum">{fmtDayTime(l.from)} → {fmtDayTime(l.to)}</span>
            </p>
            <p className="text-[13px] text-muted-foreground">{l.reason}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <LeaveBadge status={l.status} overdue={overdue} />
            {actions}
          </div>
        </div>
        {context}
        <button onClick={() => setOpen((o) => !o)} className="inline-flex w-fit items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground" aria-expanded={open}>
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
          Timeline
        </button>
        {open && (
          <ol className="ml-1 flex flex-col gap-1 border-l border-border pl-3 text-xs">
            {l.events.map((e, i) => (
              <li key={i}>
                <span className="text-muted-foreground tnum">{fmtDayTime(e.at)}</span> · {e.text}
              </li>
            ))}
          </ol>
        )}
      </div>
    </li>
  );
}
