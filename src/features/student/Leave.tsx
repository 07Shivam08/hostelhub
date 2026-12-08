import { QRCodeSVG } from "qrcode.react";
import { DoorOpen, Info } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { useDb, useStudentForUser } from "@/lib/store";
import { DAY, dailyMessRate, isOverdue, needsParentConsent, passCode, rebateForStay } from "@/lib/rules";
import { fmtDayTime, initials, money, relTime, toLocalInput } from "@/lib/format";
import type { LeaveRequest, LeaveType } from "@/lib/types";
import { Alert, Badge, Button, Card, Dialog, Empty, Field, Input, Meter, PageHeader, Segmented, Textarea, useNow } from "@/components/ui";
import { LeaveBadge, PARENT_STATUS } from "@/components/status";

function defaultsFor(type: LeaveType) {
  const d = new Date();
  if (type === "outing") {
    const from = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 17, 0).getTime();
    const start = from < Date.now() ? Date.now() + 10 * 60_000 : from;
    return { from: start, to: Math.max(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 21, 0).getTime(), start + 2 * 3_600_000) };
  }
  if (type === "emergency") return { from: Date.now() + 5 * 60_000, to: Date.now() + DAY };
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 9, 0).getTime();
  return { from, to: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3, 19, 0).getTime() };
}

export function StudentLeave() {
  const student = useStudentForUser();
  const leaves = useDb((s) => s.db.leaves);
  const settings = useDb((s) => s.db.settings);
  const [params, setParams] = useSearchParams();
  const now = useNow(1000);
  const open = params.get("new") === "1";
  const setOpen = (v: boolean) => {
    const p = new URLSearchParams(params);
    if (v) p.set("new", "1");
    else p.delete("new");
    setParams(p, { replace: true });
  };

  const mine = useMemo(() => leaves.filter((l) => l.studentId === student?.id).sort((a, b) => b.createdAt - a.createdAt), [leaves, student?.id]);
  const active = mine.filter((l) => ["approved", "out"].includes(l.status) && l.passSecret);
  if (!student) return null;

  return (
    <>
      <PageHeader
        title="Leave and gate pass"
        description={`Apply for leave or an outing. Away ${settings.rebateMinDays}+ days in a row and the mess rebate is added to your next bill on its own.`}
        action={<Button onClick={() => setOpen(true)}><DoorOpen className="size-4" aria-hidden />Apply for leave</Button>}
      />

      {active.map((l) => <GatePass key={l.id} leave={l} name={student.name} now={now} />)}

      <h2 className="mt-6 mb-3 text-base font-semibold">Your requests</h2>
      {mine.length === 0 ? (
        <Card><Empty icon={<DoorOpen />} title="No leave requests yet" action={<Button variant="secondary" onClick={() => setOpen(true)}>Apply for leave</Button>}>Going home or out for the evening? Apply here and your gate pass appears once it's approved.</Empty></Card>
      ) : (
        <div className="flex flex-col gap-3">{mine.map((l) => <LeaveCard key={l.id} l={l} now={now} />)}</div>
      )}

      <ApplyDialog open={open} onOpenChange={setOpen} studentId={student.id} />
    </>
  );
}

function GatePass({ leave, name, now }: { leave: LeaveRequest; name: string; now: number }) {
  const code = passCode(leave.passSecret!, now);
  const secondsLeft = 30 - Math.floor((now % 30_000) / 1000);
  return (
    <Card className="mb-4 overflow-hidden">
      <div className="grid gap-5 p-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
        <div className="mx-auto rounded-xl bg-white p-3 ring-1 ring-border">
          <QRCodeSVG value={`HH:${code}`} size={168} fgColor="#131A2B" bgColor="#FFFFFF" level="M" aria-label={`Gate pass QR code ${code}`} />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex size-9 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary" aria-hidden>{initials(name)}</span>
            <div>
              <p className="font-semibold leading-tight">{name}</p>
              <p className="text-[13px] text-muted-foreground">{leave.status === "out" ? "Out now · scan again when you're back" : "Pass ready · scan when you leave"}</p>
            </div>
          </div>
          <p className="mt-4 text-[13px] text-muted-foreground">Gate code</p>
          <p className="text-4xl font-semibold tracking-[0.2em] tnum" aria-live="polite">{code.slice(0, 3)} {code.slice(3)}</p>
          <div className="mt-2 flex items-center gap-3">
            <div className="flex-1"><Meter value={(secondsLeft / 30) * 100} label="Time until the code changes" tone={secondsLeft <= 5 ? "warn" : "info"} /></div>
            <span className="text-xs text-muted-foreground tnum">{secondsLeft}s</span>
          </div>
          <p className="mt-3 text-[13px]"><span className="text-muted-foreground">Valid </span>{fmtDayTime(leave.from)} → {fmtDayTime(leave.to)}</p>
          <p className="mt-2 text-xs text-muted-foreground">Show this at the gate. The code changes every 30 seconds, so screenshots won't work.</p>
        </div>
      </div>
    </Card>
  );
}

function LeaveCard({ l, now }: { l: LeaveRequest; now: number }) {
  const settings = useDb((s) => s.db.settings);
  const cancelLeave = useDb((s) => s.cancelLeave);
  const student = useStudentForUser();
  const overdue = isOverdue(l, settings, now);
  const parent = PARENT_STATUS[l.parentStatus];
  const rebate = l.status === "returned" && l.outAt && l.inAt ? rebateForStay(l.outAt, l.inAt, settings) : null;
  const plannedDays = Math.floor((l.to - l.from) / DAY);
  const canCancel = ["awaiting_parent", "awaiting_warden", "approved"].includes(l.status);
  const typeLabel = l.type === "home" ? "Home leave" : l.type === "outing" ? "Outing" : "Emergency leave";

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold">{typeLabel} · {l.destination}</h3>
          <p className="text-[13px] text-muted-foreground tnum">{fmtDayTime(l.from)} → {fmtDayTime(l.to)}</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">{l.reason}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <LeaveBadge status={l.status} overdue={overdue} />
          {l.parentStatus !== "not_required" && <Badge tone={parent.tone}>{parent.label}</Badge>}
        </div>
      </div>

      {l.status === "awaiting_parent" && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted px-3 py-2 text-[13px]">
          <span className="text-muted-foreground">
            Waiting for {student?.parentName || "your parent"}. Your warden sends them an approval link. They approve with one tap, no app or login.
          </span>
          {l.parentLinkSentAt && <span className="font-medium text-secondary-foreground">Link sent {relTime(l.parentLinkSentAt, now)}</span>}
        </div>
      )}
      {l.status === "rejected" && l.decisionNote && <p className="mt-3 rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">Warden: {l.decisionNote}</p>}
      {rebate && (
        <p className="mt-3 text-[13px]">
          {rebate.amount > 0 ? <span className="text-success">Mess rebate {money(rebate.amount)} for {rebate.days} days, added as credit to your next bill.</span> : <span className="text-muted-foreground">Away {rebate.days} {rebate.days === 1 ? "day" : "days"}: rebates start at {settings.rebateMinDays} days.</span>}
        </p>
      )}
      {!rebate && l.type === "home" && plannedDays >= settings.rebateMinDays && !["rejected", "cancelled"].includes(l.status) && (
        <p className="mt-3 text-[13px] text-muted-foreground">If you're away the full {plannedDays} days, you'll get about {money(plannedDays * dailyMessRate(settings))} mess rebate, worked out from your gate scans.</p>
      )}

      <details className="mt-3 text-[13px]">
        <summary className="cursor-pointer font-medium text-primary">History</summary>
        <ol className="mt-2 flex flex-col gap-1.5 border-l border-border pl-4">
          {l.events.map((e, i) => (
            <li key={i}><span className="font-medium">{e.text}</span> <span className="text-muted-foreground">· {fmtDayTime(e.at)}</span></li>
          ))}
        </ol>
      </details>

      {canCancel && (
        <div className="mt-3 flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const r = cancelLeave(l.id);
              if (r.ok) toast.success("Leave cancelled", { description: l.status === "approved" ? "Your gate pass no longer works." : undefined });
              else toast.error(r.error);
            }}
          >
            Cancel request
          </Button>
        </div>
      )}
    </Card>
  );
}

function ApplyDialog({ open, onOpenChange, studentId }: { open: boolean; onOpenChange: (v: boolean) => void; studentId: string }) {
  const applyLeave = useDb((s) => s.applyLeave);
  const student = useDb((s) => s.db.students.find((x) => x.id === studentId));
  const settings = useDb((s) => s.db.settings);
  const [type, setType] = useState<LeaveType>("home");
  const [from, setFrom] = useState(() => toLocalInput(defaultsFor("home").from));
  const [to, setTo] = useState(() => toLocalInput(defaultsFor("home").to));
  const [destination, setDestination] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const changeType = (t: LeaveType) => {
    setType(t);
    const d = defaultsFor(t);
    setFrom(toLocalInput(d.from));
    setTo(toLocalInput(d.to));
  };
  const needsParent = student ? needsParentConsent(student, settings, type, Date.now()) : false;

  const submit = () => {
    setError(null);
    if (!reason.trim()) return setError("Add a short reason.");
    const r = applyLeave({ studentId, type, from: new Date(from).getTime(), to: new Date(to).getTime(), destination: destination.trim(), reason: reason.trim() });
    if (!r.ok) return setError(r.error);
    toast.success("Leave request sent", { description: needsParent ? `Your warden sends ${student?.parentName || "your parent"} an approval link.` : "The warden has been told." });
    setDestination("");
    setReason("");
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Apply for leave"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit}>Send request</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Segmented label="Type of leave" value={type} onChange={changeType} options={[{ value: "home", label: "Home" }, { value: "outing", label: "Outing" }, { value: "emergency", label: "Emergency" }]} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Leaving" htmlFor="lv-from"><Input id="lv-from" type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Back by" htmlFor="lv-to"><Input id="lv-to" type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <Field label="Where are you going?" htmlFor="lv-dest"><Input id="lv-dest" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Home, Pune" /></Field>
        <Field label="Reason" htmlFor="lv-reason"><Textarea id="lv-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-16" placeholder="Sister's birthday" /></Field>
        {type === "emergency" ? (
          <Alert tone="warn" title="Emergency leave goes straight to the warden">It doesn't wait for your parent's approval. Call home when you can.</Alert>
        ) : needsParent ? (
          <p className="flex items-start gap-2 text-[13px] text-muted-foreground"><Info className="mt-0.5 size-4 shrink-0" aria-hidden />Your warden sends {student?.parentName || "your parent"} a link to approve. If they don't reply in {settings.parentTimeoutHours} hours, the warden decides.</p>
        ) : (
          <p className="flex items-start gap-2 text-[13px] text-muted-foreground"><Info className="mt-0.5 size-4 shrink-0" aria-hidden />No parent approval needed. It goes straight to the warden.</p>
        )}
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
