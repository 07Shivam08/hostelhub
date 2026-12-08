import { ArrowDownLeft, ArrowUpRight, DoorOpen, MonitorSmartphone, UserRoundCheck } from "lucide-react";
import { useMemo } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useDb } from "@/lib/store";
import { isOverdue } from "@/lib/rules";
import { duration, fmtTime, plural, relTime, todayKey } from "@/lib/format";
import { Badge, Button, Card, CardHeader, Empty, PageHeader, useNow } from "@/components/ui";
import { useWardenScope } from "./Today";

export function WardenGate() {
  const scope = useWardenScope();
  const navigate = useNavigate();
  const now = useNow(15_000);
  const visits = useDb((s) => s.db.visits);
  const leaves = useDb((s) => s.db.leaves);
  const gateEvents = useDb((s) => s.db.gateEvents);
  const settings = useDb((s) => s.db.settings);
  const checkOut = useDb((s) => s.checkOutVisitor);
  const hostDecision = useDb((s) => s.hostDecision);

  const mine = useMemo(() => visits.filter((v) => scope.inScopeStudent(v.hostStudentId)), [visits, scope]);
  const inside = mine.filter((v) => v.status === "inside");
  const waiting = mine.filter((v) => v.status === "awaiting_host");
  const day = todayKey(now);
  const expected = mine.filter((v) => v.status === "expected" && todayKey(v.expectedAt) === day).sort((a, b) => a.expectedAt - b.expectedAt);
  const out = useMemo(() => leaves.filter((l) => l.status === "out" && scope.inScopeStudent(l.studentId)).sort((a, b) => a.to - b.to), [leaves, scope]);
  const recent = gateEvents.slice(0, 15);

  const who = (g: (typeof gateEvents)[number]) => {
    if (g.kind === "visitor") {
      const v = visits.find((x) => x.id === g.visitId);
      return v ? `${v.visitorName} (visitor)` : "Visitor";
    }
    return g.studentId ? scope.studentName(g.studentId) : "Unknown pass";
  };

  return (
    <div className="page-enter">
      <PageHeader
        title="Gate and visitors"
        description="Who is inside, who is out, and every scan at the gate."
        action={
          <Button onClick={() => navigate("/gate")}>
            <MonitorSmartphone className="size-4" aria-hidden /> Open gate device mode
          </Button>
        }
      />

      {waiting.length > 0 && (
        <Card className="mb-6 border-warning/50">
          <CardHeader title="Walk-ins waiting for their host" description="If the host doesn't answer within 10 minutes, you can decide." />
          <ul className="mt-2 divide-y divide-border">
            {waiting.map((v) => {
              const waited = now - v.createdAt;
              const canDecide = waited > 10 * 60_000;
              return (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {v.visitorName} <span className="font-normal text-muted-foreground">· {v.relation}</span>
                    </p>
                    <p className="text-[13px] text-muted-foreground">
                      For {scope.studentName(v.hostStudentId)} ({scope.roomOfStudent(v.hostStudentId)?.number}) · {v.idType} ending {v.idLast4} · waiting {duration(waited)}
                    </p>
                  </div>
                  {canDecide ? (
                    <div className="flex gap-2">
                      <Button size="sm" variant="secondary" onClick={() => { const r = hostDecision(v.id, false); r.ok ? toast.success("Visitor turned away") : toast.error(r.error); }}>
                        Decline
                      </Button>
                      <Button size="sm" onClick={() => { const r = hostDecision(v.id, true); r.ok ? toast.success(`${v.visitorName} allowed in`) : toast.error(r.error); }}>
                        Allow in
                      </Button>
                    </div>
                  ) : (
                    <Badge tone="warn">Host has {duration(10 * 60_000 - waited)} to answer</Badge>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Visitors inside now" description={inside.length ? plural(inside.length, "visitor") : undefined} />
          {inside.length === 0 ? (
            <Empty icon={<UserRoundCheck />} title="No visitors inside" />
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {inside.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium">{v.visitorName}</p>
                    <p className="text-[13px] text-muted-foreground">
                      {v.relation} of {scope.studentName(v.hostStudentId)} · in since {v.checkInAt ? fmtTime(v.checkInAt) : "—"}
                      {v.overstayAlerted && <span className="text-danger"> · past visiting hours</span>}
                    </p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => { const r = checkOut(v.id); r.ok ? toast.success(`${v.visitorName} checked out`) : toast.error(r.error); }}>
                    Check out
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-border px-4 py-3">
            <h3 className="mb-1.5 text-[13px] font-semibold text-secondary-foreground">Expected later today</h3>
            {expected.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">No more visitors expected today.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-[13px]">
                {expected.map((v) => (
                  <li key={v.id}>
                    <span className="tnum font-medium">{fmtTime(v.expectedAt)}</span> · {v.visitorName} for {scope.studentName(v.hostStudentId)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Students out now" description={out.length ? plural(out.length, "student") : undefined} />
          {out.length === 0 ? (
            <Empty icon={<DoorOpen />} title="Everyone is in" />
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {out.map((l) => {
                const late = isOverdue(l, settings, now);
                return (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{scope.studentName(l.studentId)}</span>
                      <span className="block text-xs text-muted-foreground">{l.destination}</span>
                    </span>
                    {late ? <Badge tone="bad">{duration(now - l.to)} late</Badge> : <Badge>Back {relTime(l.to, now)}</Badge>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Recent gate scans" />
        {recent.length === 0 ? (
          <Empty title="No scans yet" />
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {recent.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                {g.direction === "out" ? <ArrowUpRight className="size-4 text-muted-foreground" aria-label="Out" /> : <ArrowDownLeft className="size-4 text-muted-foreground" aria-label="In" />}
                <span className="min-w-0 flex-1 truncate">
                  {who(g)}
                  {g.reason && <span className="text-muted-foreground"> · {g.reason}</span>}
                </span>
                {g.offline && <Badge tone={g.syncedAt ? "neutral" : "warn"}>{g.syncedAt ? "Offline scan, synced" : "Offline, not synced"}</Badge>}
                <Badge tone={g.result === "ok" ? "good" : "bad"}>{g.result === "ok" ? (g.direction === "out" ? "Out" : "In") : "Refused"}</Badge>
                <span className="w-20 text-right text-xs text-muted-foreground tnum">{relTime(g.at, now)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
