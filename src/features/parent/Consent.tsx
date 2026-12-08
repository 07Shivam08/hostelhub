import { CheckCircle2, Clock, ShieldCheck, XCircle } from "lucide-react";
import { useState } from "react";
import { useParams } from "react-router";
import { useDb } from "@/lib/store";
import { Button, Card } from "@/components/ui";
import { duration, fmtDayTime } from "@/lib/format";

/** What a parent sees from the SMS link: no app, no login, only what they need to decide. */
export function ParentConsent() {
  const { token = "" } = useParams();
  const leave = useDb((s) => s.db.leaves.find((l) => l.parentToken === token));
  const student = useDb((s) => (leave ? s.db.students.find((x) => x.id === leave.studentId) : undefined));
  const hostel = useDb((s) => s.db.settings.hostelName);
  const parentDecision = useDb((s) => s.parentDecision);
  const [done, setDone] = useState<null | "approved" | "declined">(null);
  const [error, setError] = useState<string | null>(null);

  const decide = (approve: boolean) => {
    const r = parentDecision(token, approve);
    if (!r.ok) setError(r.error);
    else setDone(approve ? "approved" : "declined");
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-5 flex items-center gap-2.5">
        <img src="/favicon.svg" alt="" className="size-8" />
        <div>
          <p className="font-semibold leading-tight">{hostel}</p>
          <p className="text-xs text-muted-foreground">Leave approval for parents</p>
        </div>
      </div>

      {done ? (
        <Card className="p-6 text-center">
          {done === "approved" ? <CheckCircle2 className="mx-auto mb-3 size-10 text-success" aria-hidden /> : <XCircle className="mx-auto mb-3 size-10 text-danger" aria-hidden />}
          <h1 className="text-lg font-semibold">{done === "approved" ? "Thank you. Leave approved." : "Leave declined."}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {done === "approved" ? "The warden will now issue the gate pass. You'll get an SMS when your child leaves and when they're back." : "We've let your child know. They can talk to you and apply again."}
          </p>
        </Card>
      ) : !leave || !student ? (
        <Card className="p-6 text-center">
          <Clock className="mx-auto mb-3 size-9 text-faint" aria-hidden />
          <h1 className="text-lg font-semibold">This link has been used or has expired</h1>
          <p className="mt-1 text-sm text-muted-foreground">Each link works once. If you still need to respond, please call the hostel office.</p>
        </Card>
      ) : (
        <Card className="p-6">
          <p className="text-sm text-muted-foreground">Your child has asked for leave:</p>
          <h1 className="mt-1 text-xl font-semibold">{student.name}</h1>
          <dl className="mt-4 grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Going to</dt>
            <dd className="font-medium">{leave.destination}</dd>
            <dt className="text-muted-foreground">Leaves</dt>
            <dd className="font-medium">{fmtDayTime(leave.from)}</dd>
            <dt className="text-muted-foreground">Back by</dt>
            <dd className="font-medium">{fmtDayTime(leave.to)}</dd>
            <dt className="text-muted-foreground">Reason</dt>
            <dd>{leave.reason}</dd>
          </dl>
          {error && <p className="mt-4 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
          <div className="mt-6 grid grid-cols-2 gap-2">
            <Button variant="danger" size="lg" onClick={() => decide(false)}>
              Decline
            </Button>
            <Button size="lg" onClick={() => decide(true)}>
              Approve
            </Button>
          </div>
          <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            This link works once and expires in {leave.parentLinkExpiresAt ? duration(leave.parentLinkExpiresAt - Date.now()) : "12 h"}. If you don't reply, the warden decides.
          </p>
        </Card>
      )}
    </div>
  );
}
