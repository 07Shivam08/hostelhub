import { QRCodeSVG } from "qrcode.react";
import { ArrowRight, DoorOpen, Home, Info, MapPin, Siren, Sunset } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { useDb, useStudentForUser } from "@/lib/store";
import { DAY, dailyMessRate, isOverdue, needsParentConsent, passCode, rebateForStay } from "@/lib/rules";
import { fmtDayTime, initials, money, relTime, toLocalInput } from "@/lib/format";
import type { LeaveRequest, LeaveType } from "@/lib/types";
import { Alert, Badge, Button, Card, Dialog, Field, Input, PageHeader, Segmented, Textarea, useNow } from "@/components/ui";
import { LeaveBadge, PARENT_STATUS } from "@/components/status";
import { IconChip, MiniEmpty, SectionTitle } from "./kit";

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
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title="Leave and gate pass"
        description={`Apply for leave or an outing. Away ${settings.rebateMinDays}+ days in a row and the mess rebate is added to your next bill on its own.`}
        action={<Button onClick={() => setOpen(true)}><DoorOpen className="size-4" aria-hidden />Apply for leave</Button>}
      />

      {active.map((l) => <GatePass key={l.id} leave={l} name={student.name} now={now} />)}

      <section>
        <SectionTitle title="Your requests" action={mine.length > 0 ? <span className="text-[13px] text-muted-foreground tnum">{mine.length} total</span> : undefined} />
        {mine.length === 0 ? (
          <Card>
            <MiniEmpty icon={DoorOpen} title="No leave requests yet" action={<Button variant="secondary" size="sm" onClick={() => setOpen(true)}>Apply for leave</Button>}>
              Going home or out for the evening? Apply here and your gate pass appears once it's approved.
            </MiniEmpty>
          </Card>
        ) : (
          <div className="flex flex-col gap-3">{mine.map((l) => <LeaveCard key={l.id} l={l} now={now} />)}</div>
        )}
      </section>

      <ApplyDialog open={open} onOpenChange={setOpen} studentId={student.id} />
    </div>
  );
}

function GatePass({ leave, name, now }: { leave: LeaveRequest; name: string; now: number }) {
  const code = passCode(leave.passSecret!, now);
  const secondsLeft = 30 - Math.floor((now % 30_000) / 1000);
  const r = 20;
  const c = 2 * Math.PI * r;
  const out = leave.status === "out";
  return (
    <section aria-label="Gate pass" className="mx-auto w-full max-w-[720px] overflow-hidden rounded-2xl border border-border bg-card shadow-lift">
      {/* Ticket head */}
      <div className="relative bg-gradient-to-br from-primary to-[oklch(0.42_0.17_295)] px-6 py-5 text-primary-foreground dark:from-[oklch(0.34_0.12_270)] dark:to-[oklch(0.27_0.1_298)] dark:text-[oklch(0.97_0.01_270)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-full bg-white/15 text-sm font-bold ring-1 ring-white/25" aria-hidden>
              {initials(name)}
            </span>
            <div>
              <p className="text-[17px] leading-tight font-semibold">{name}</p>
              <p className="text-[13px] opacity-80">{leave.type === "outing" ? "Outing" : leave.type === "emergency" ? "Emergency leave" : "Home leave"} · {leave.destination}</p>
            </div>
          </div>
          <span className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ${out ? "bg-warning text-[oklch(0.2_0.03_270)]" : "bg-white/18 ring-1 ring-white/30"}`}>
            <span className={`size-1.5 rounded-full ${out ? "bg-[oklch(0.2_0.03_270)]" : "animate-pulse bg-white motion-reduce:animate-none"}`} aria-hidden />
            {out ? "Out now · scan when back" : "Ready · scan when leaving"}
          </span>
        </div>
      </div>
      {/* Perforation */}
      <div className="relative h-0 border-t-2 border-dashed border-border" aria-hidden>
        <span className="absolute -top-3 -left-3 size-6 rounded-full border border-border bg-background" />
        <span className="absolute -top-3 -right-3 size-6 rounded-full border border-border bg-background" />
      </div>
      {/* Ticket body */}
      <div className="grid gap-6 p-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
        <div className="mx-auto rounded-2xl bg-white p-3 shadow-card ring-1 ring-border">
          <QRCodeSVG value={`HH:${code}`} size={160} fgColor="#141826" bgColor="#FFFFFF" level="M" aria-label={`Gate pass QR code ${code}`} />
        </div>
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-muted-foreground">Gate code</p>
          <div className="mt-1 flex items-center gap-4">
            <p className="text-[44px] leading-none font-bold tracking-[0.14em] tnum" aria-live="polite">
              {code.slice(0, 3)}
              <span className="text-faint"> </span>
              {code.slice(3)}
            </p>
            <span className="relative inline-flex size-12 items-center justify-center" aria-label={`Changes in ${secondsLeft} seconds`}>
              <svg width="48" height="48" className="-rotate-90" aria-hidden>
                <circle cx="24" cy="24" r={r} fill="none" stroke="var(--muted-2)" strokeWidth="4" />
                <circle cx="24" cy="24" r={r} fill="none" stroke={secondsLeft <= 5 ? "var(--warning)" : "var(--primary)"} strokeWidth="4" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - secondsLeft / 30)} className="transition-[stroke-dashoffset] duration-1000 ease-linear" />
              </svg>
              <span className="absolute text-xs font-bold tnum">{secondsLeft}s</span>
            </span>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl bg-muted p-3.5 text-[13px]">
            <div>
              <p className="text-xs text-muted-foreground">Leaves</p>
              <p className="font-semibold tnum">{fmtDayTime(leave.from)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Back by</p>
              <p className="font-semibold tnum">{fmtDayTime(leave.to)}</p>
            </div>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Show this at the gate. The code changes every 30 seconds, so screenshots won't work.</p>
        </div>
      </div>
    </section>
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
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3.5">
          <IconChip icon={l.type === "home" ? Home : l.type === "outing" ? Sunset : Siren} tone={l.type === "emergency" ? "bad" : l.type === "outing" ? "warn" : "primary"} />
          <div className="min-w-0">
            <h3 className="font-semibold">{typeLabel}</h3>
            <p className="mt-0.5 flex items-center gap-1 text-[13px] text-secondary-foreground">
              <MapPin className="size-3.5 shrink-0 text-muted-foreground" aria-hidden /> {l.destination}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground tnum">
              {fmtDayTime(l.from)} <ArrowRight className="size-3.5" aria-hidden /> {fmtDayTime(l.to)}
            </p>
            {l.reason && <p className="mt-1 text-[13px] text-muted-foreground">{l.reason}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <LeaveBadge status={l.status} overdue={overdue} />
          {l.parentStatus !== "not_required" && <Badge tone={parent.tone}>{parent.label}</Badge>}
        </div>
      </div>

      {l.status === "awaiting_parent" && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted px-4 py-3 text-[13px]">
          <span className="text-muted-foreground">
            Waiting for {student?.parentName || "your parent"}. Your warden sends them an approval link. They approve with one tap, no app or login.
          </span>
          {l.parentLinkSentAt && <span className="font-medium text-secondary-foreground">Link sent {relTime(l.parentLinkSentAt, now)}</span>}
        </div>
      )}
      {l.status === "rejected" && l.decisionNote && <p className="mt-4 rounded-xl bg-danger-soft px-4 py-3 text-[13px] text-danger">Warden: {l.decisionNote}</p>}
      {rebate && (
        <p className="mt-3 text-[13px]">
          {rebate.amount > 0 ? <span className="text-success">Mess rebate {money(rebate.amount)} for {rebate.days} days, added as credit to your next bill.</span> : <span className="text-muted-foreground">Away {rebate.days} {rebate.days === 1 ? "day" : "days"}: rebates start at {settings.rebateMinDays} days.</span>}
        </p>
      )}
      {!rebate && l.type === "home" && plannedDays >= settings.rebateMinDays && !["rejected", "cancelled"].includes(l.status) && (
        <p className="mt-3 text-[13px] text-muted-foreground">If you're away the full {plannedDays} days, you'll get about {money(plannedDays * dailyMessRate(settings))} mess rebate, worked out from your gate scans.</p>
      )}

      <details className="group mt-4 border-t border-border pt-3 text-[13px]">
        <summary className="flex cursor-pointer list-none items-center gap-1 font-semibold text-primary">
          History <ArrowRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />
        </summary>
        <ol className="mt-3 flex flex-col gap-3">
          {l.events.map((e, i) => (
            <li key={i} className="relative pl-5">
              <span className={`absolute top-1.5 left-0 size-2 rounded-full ${i === l.events.length - 1 ? "bg-primary" : "bg-border-strong"}`} aria-hidden />
              {i < l.events.length - 1 && <span className="absolute top-4 left-[3.5px] h-[calc(100%-4px)] w-px bg-border" aria-hidden />}
              <span className="font-medium">{e.text}</span> <span className="text-muted-foreground">· {fmtDayTime(e.at)}</span>
            </li>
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
