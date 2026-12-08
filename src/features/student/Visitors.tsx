import { Copy, Info, MessageCircle, MessageSquare, UserPlus, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { useDb, useStudentForUser } from "@/lib/store";
import { fmtDayTime, relTime, toLocalInput } from "@/lib/format";
import type { Visit } from "@/lib/types";
import { Alert, Button, Card, Dialog, Empty, Field, Input, PageHeader, Select } from "@/components/ui";
import { VisitBadge } from "@/components/status";

function nextSaturday4pm() {
  const d = new Date();
  const add = (6 - d.getDay() + 7) % 7 || 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add, 16, 0).getTime();
}

export function StudentVisitors() {
  const student = useStudentForUser();
  const visits = useDb((s) => s.db.visits);
  const settings = useDb((s) => s.db.settings);
  const hostDecision = useDb((s) => s.hostDecision);
  const cancelVisit = useDb((s) => s.cancelVisit);
  const [params, setParams] = useSearchParams();
  const [code, setCode] = useState<{ code: string; name: string } | null>(null);
  const open = params.get("new") === "1";
  const setOpen = (v: boolean) => {
    const p = new URLSearchParams(params);
    if (v) p.set("new", "1");
    else p.delete("new");
    setParams(p, { replace: true });
  };

  const mine = useMemo(() => visits.filter((v) => v.hostStudentId === student?.id).sort((a, b) => b.expectedAt - a.expectedAt), [visits, student?.id]);
  const waiting = mine.filter((v) => v.status === "awaiting_host");
  const current = mine.filter((v) => ["expected", "inside"].includes(v.status));
  const past = mine.filter((v) => ["left", "refused", "expired"].includes(v.status));
  if (!student) return null;

  return (
    <>
      <PageHeader
        title="Visitors"
        description={`Visiting hours are ${settings.visitingFrom} to ${settings.visitingTo}. Your visitor gets an SMS code to show at the gate.`}
        action={<Button onClick={() => setOpen(true)}><UserPlus className="size-4" aria-hidden />Register a visitor</Button>}
      />

      {waiting.map((v) => (
        <div key={v.id} className="mb-3">
          <Alert
            tone="warn"
            title={`${v.visitorName} (${v.relation}) is at the gate for you`}
            action={
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => { const r = hostDecision(v.id, false); if (r.ok) toast("Visitor declined"); else toast.error(r.error); }}>Decline</Button>
                <Button size="sm" onClick={() => { const r = hostDecision(v.id, true); if (r.ok) toast.success("Visitor let in"); else toast.error(r.error); }}>Let them in</Button>
              </div>
            }
          >
            Arrived {relTime(v.createdAt)} without a code. If you don't answer in 10 minutes, the warden decides.
          </Alert>
        </div>
      ))}

      <h2 className="mb-3 text-base font-semibold">Upcoming and inside</h2>
      {current.length === 0 ? (
        <Card><Empty icon={<Users />} title="No visitors expected" action={<Button variant="secondary" onClick={() => setOpen(true)}>Register a visitor</Button>}>Register visitors ahead so they get through the gate in seconds.</Empty></Card>
      ) : (
        <Card className="divide-y divide-border">{current.map((v) => <VisitRow key={v.id} v={v} onCancel={() => { cancelVisit(v.id); toast("Visit cancelled. The code no longer works."); }} />)}</Card>
      )}

      {past.length > 0 && (
        <>
          <h2 className="mt-6 mb-3 text-base font-semibold">Past visits</h2>
          <Card className="divide-y divide-border">{past.map((v) => <VisitRow key={v.id} v={v} />)}</Card>
        </>
      )}

      <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />At the gate we record only the visitor's ID type and its last 4 digits, never a photo of the ID.</p>

      <RegisterDialog open={open} onOpenChange={setOpen} studentId={student.id} onDone={(c, name) => setCode({ code: c, name })} />
      <Dialog open={Boolean(code)} onOpenChange={(v) => !v && setCode(null)} title="Visitor registered" footer={<Button onClick={() => setCode(null)}>Done</Button>}>
        <p className="text-sm text-muted-foreground">Send this code to {code?.name}. They show it at the gate. It works for 3 hours around the time you picked.</p>
        <p className="mt-3 text-center text-4xl font-semibold tracking-[0.2em] tnum">{code?.code}</p>
        {code && <ShareCode code={code.code} name={code.name} hostel={settings.hostelName} visit={visits.find((v) => v.code === code.code && v.hostStudentId === student.id)} />}
      </Dialog>
    </>
  );
}

function ShareCode({ code, name, hostel, visit }: { code: string; name: string; hostel: string; visit?: Visit }) {
  const text = `Hi ${name.split(" ")[0]}, your entry code for ${hostel} is ${code}${visit ? ` for ${fmtDayTime(visit.expectedAt)}` : ""}. Show it to the guard at the gate with a photo ID.`;
  const phone = visit?.visitorPhone ? `91${visit.visitorPhone}` : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Message copied");
    } catch {
      toast.error("Couldn't copy. Note the code down instead.");
    }
  };
  const link = "inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-card px-3.5 text-sm font-medium hover:bg-muted";
  return (
    <div className="mt-4 flex flex-wrap justify-center gap-2">
      <a className={link} href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
        <MessageCircle className="size-4" aria-hidden /> WhatsApp
      </a>
      {phone && (
        <a className={link} href={`sms:+${phone}?body=${encodeURIComponent(text)}`}>
          <MessageSquare className="size-4" aria-hidden /> SMS
        </a>
      )}
      <Button variant="secondary" onClick={copy}>
        <Copy className="size-4" aria-hidden /> Copy message
      </Button>
    </div>
  );
}

function VisitRow({ v, onCancel }: { v: Visit; onCancel?: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="font-medium">{v.visitorName} <span className="font-normal text-muted-foreground">· {v.relation}</span></p>
        <p className="text-[13px] text-muted-foreground tnum">
          {v.status === "inside" && v.checkInAt ? `Checked in ${fmtDayTime(v.checkInAt)}` : v.status === "left" && v.checkInAt && v.checkOutAt ? `${fmtDayTime(v.checkInAt)} → ${fmtDayTime(v.checkOutAt)}` : `Expected ${fmtDayTime(v.expectedAt)}`}
          {v.walkIn ? " · walk-in" : ""}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {v.status === "expected" && <span className="rounded-md bg-muted px-2 py-1 text-sm font-semibold tracking-wider tnum" title="Entry code">{v.code}</span>}
        <VisitBadge status={v.status} />
        {onCancel && v.status === "expected" && <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
      </div>
    </div>
  );
}

function RegisterDialog({ open, onOpenChange, studentId, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; studentId: string; onDone: (code: string, name: string) => void }) {
  const registerVisit = useDb((s) => s.registerVisit);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [relation, setRelation] = useState("Parent");
  const [when, setWhen] = useState(() => toLocalInput(nextSaturday4pm()));
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    setError(null);
    const r = registerVisit({ hostStudentId: studentId, visitorName: name.trim(), visitorPhone: phone.replace(/\D/g, ""), relation, expectedAt: new Date(when).getTime() });
    if (!r.ok) return setError(r.error);
    onOpenChange(false);
    onDone(r.code, name.trim());
    setName("");
    setPhone("");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Register a visitor" footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={submit}>Send code</Button></>}>
      <div className="flex flex-col gap-4">
        <Field label="Visitor's name" htmlFor="v-name"><Input id="v-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mobile number" htmlFor="v-phone" hint="10 digits, the code goes here"><Input id="v-phone" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={10} /></Field>
          <Field label="Relation" htmlFor="v-rel">
            <Select id="v-rel" value={relation} onChange={(e) => setRelation(e.target.value)}>
              {["Parent", "Sibling", "Relative", "Guardian", "Friend", "Other"].map((r) => <option key={r}>{r}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Expected at" htmlFor="v-when"><Input id="v-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
