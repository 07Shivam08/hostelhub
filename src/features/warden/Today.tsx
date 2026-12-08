import { ArrowRight, BedDouble, Building2, DoorOpen, Send, Sparkles, UserRoundCheck, Wrench } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCurrentUser, useDb } from "@/lib/store";
import { api } from "@/lib/api";
import { isOverdue } from "@/lib/rules";
import { wardenBrief, type BriefFacts, type Source } from "@/lib/ai";
import { fmtDayTime, plural, relTime, todayKey } from "@/lib/format";
import { AiChip, Avatar, Badge, Button, Card, CardHeader, Empty, PageHeader, useNow } from "@/components/ui";
import { InviteCode } from "@/components/InviteCode";
import { HeaderLink, StatTile, PAGE_CLS } from "./bits";
import { PriorityBadge, SlaChip, COMPLAINT_STATUS } from "@/components/status";
import { LeaveContextChips, LeaveDecisionDialog } from "./Leave";
import type { LeaveRequest, Room } from "@/lib/types";

/** Which students, rooms and beds the signed-in warden looks after. Managers see everything. */
export function useWardenScope() {
  const user = useCurrentUser();
  const blocks = useDb((s) => s.db.blocks);
  const rooms = useDb((s) => s.db.rooms);
  const beds = useDb((s) => s.db.beds);
  const students = useDb((s) => s.db.students);
  return useMemo(() => {
    const isWarden = user?.role === "warden";
    // A warden with no blocks assigned looks after the whole hostel.
    const blockIds = new Set(isWarden && user?.blockIds?.length ? user.blockIds : blocks.map((b) => b.id));
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const blockById = new Map(blocks.map((b) => [b.id, b]));
    const bedById = new Map(beds.map((b) => [b.id, b]));
    const studentById = new Map(students.map((s) => [s.id, s]));
    const bedByStudent = new Map(beds.filter((b) => b.status === "occupied" && b.studentId).map((b) => [b.studentId!, b]));
    const roomOfStudent = (sid: string): Room | undefined => {
      const b = bedByStudent.get(sid);
      return b ? roomById.get(b.roomId) : undefined;
    };
    const inScopeRoom = (roomId: string) => {
      const r = roomById.get(roomId);
      return !!r && blockIds.has(r.blockId);
    };
    const inScopeBed = (bedId: string) => {
      const b = bedById.get(bedId);
      return !!b && inScopeRoom(b.roomId);
    };
    const inScopeStudent = (sid: string) => {
      const r = roomOfStudent(sid);
      return r ? blockIds.has(r.blockId) : !isWarden;
    };
    const bedLabel = (bedId: string) => {
      const b = bedById.get(bedId);
      const r = b && roomById.get(b.roomId);
      return r && b ? `${r.number} · ${b.label}` : "Unknown bed";
    };
    return {
      user,
      isWarden,
      blockIds,
      roomById,
      blockById,
      bedById,
      studentById,
      bedByStudent,
      roomOfStudent,
      inScopeRoom,
      inScopeBed,
      inScopeStudent,
      bedLabel,
      studentName: (sid: string) => studentById.get(sid)?.name ?? "Student",
      scopedBlocks: blocks.filter((b) => blockIds.has(b.id)),
    };
  }, [user, blocks, rooms, beds, students]);
}

const briefCache = new Map<string, { lines: string[]; source: Source }>();

const OPEN = ["submitted", "triaged", "assigned", "in_progress", "on_hold", "escalated"];

export function WardenToday() {
  const scope = useWardenScope();
  const navigate = useNavigate();
  const now = useNow(30_000);
  const leaves = useDb((s) => s.db.leaves);
  const complaints = useDb((s) => s.db.complaints);
  const incidents = useDb((s) => s.db.incidents);
  const bookings = useDb((s) => s.db.bookings);
  const proposals = useDb((s) => s.db.swapProposals);
  const visits = useDb((s) => s.db.visits);
  const beds = useDb((s) => s.db.beds);
  const settings = useDb((s) => s.db.settings);
  const invoices = useDb((s) => s.db.invoices);
  const payments = useDb((s) => s.db.payments);

  const pending = useMemo(
    () => leaves.filter((l) => l.status === "awaiting_warden" && scope.inScopeStudent(l.studentId)).sort((a, b) => (a.type === "emergency" ? -1 : b.type === "emergency" ? 1 : a.from - b.from)),
    [leaves, scope],
  );
  const out = useMemo(() => leaves.filter((l) => l.status === "out" && scope.inScopeStudent(l.studentId)), [leaves, scope]);
  const openComplaints = useMemo(
    () =>
      complaints
        .filter((c) => OPEN.includes(c.status) && scope.inScopeRoom(c.roomId) && !(scope.isWarden && c.aboutWarden))
        .sort((a, b) => (a.slaDueAt ?? Infinity) - (b.slaDueAt ?? Infinity)),
    [complaints, scope],
  );

  const facts: BriefFacts = useMemo(() => {
    const day = todayKey(now);
    const occupied = beds.filter((b) => b.status === "occupied" && scope.inScopeBed(b.id)).length;
    return {
      pendingLeaves: pending.length,
      emergencyLeaves: pending.filter((l) => l.type === "emergency").length,
      parentTimeouts: pending.filter((l) => l.parentStatus === "timed_out").length,
      overdueStudents: out.filter((l) => isOverdue(l, settings, now)).map((l) => scope.studentName(l.studentId)),
      slaBreaches: openComplaints.filter((c) => c.status === "escalated" || (c.status !== "on_hold" && (c.slaDueAt ?? Infinity) < now)).length,
      openIncidents: incidents.filter((i) => i.status === "open" && scope.blockIds.has(i.blockId)).map((i) => ({ title: i.title, reports: i.complaintIds.length })),
      pendingBookings: bookings.filter((b) => b.status === "pending" && scope.inScopeBed(b.bedId)).length,
      swapsReady: proposals.filter((p) => p.status === "ready").length,
      expectedVisitors: visits.filter((v) => v.status === "expected" && todayKey(v.expectedAt) === day && scope.inScopeStudent(v.hostStudentId)).length,
      lunchForecast: Math.max(0, occupied - out.length),
      awayToday: out.length,
    };
    // Recompute only when the underlying data changes, not on every clock tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, out, openComplaints, incidents, bookings, proposals, visits, beds, settings, scope, Math.floor(now / 300_000)]);

  const key = JSON.stringify(facts);
  const [brief, setBrief] = useState(() => briefCache.get(key) ?? null);
  useEffect(() => {
    const cached = briefCache.get(key);
    if (cached) {
      setBrief(cached);
      return;
    }
    let cancelled = false;
    setBrief(null);
    wardenBrief(facts).then((b) => {
      briefCache.set(key, b);
      if (!cancelled) setBrief(b);
    });
    return () => {
      cancelled = true;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const [decision, setDecision] = useState<{ leave: LeaveRequest; approve: boolean } | null>(null);
  const decideLeave = useDb((s) => s.decideLeave);
  const approve = (l: LeaveRequest) => {
    if (l.parentStatus === "timed_out") return setDecision({ leave: l, approve: true });
    const r = decideLeave(l.id, true);
    if (!r.ok) setDecision({ leave: l, approve: true });
  };

  const linksToSend = leaves.filter((l) => l.status === "awaiting_parent" && !l.parentLinkSentAt && scope.inScopeStudent(l.studentId)).length;
  const blockCount = useDb((s) => s.db.blocks.length);
  const studentCount = useDb((s) => s.db.students.length);

  const visitorsInside = visits.filter((v) => v.status === "inside" && scope.inScopeStudent(v.hostStudentId)).length;
  const freeBeds = beds.filter((b) => b.status === "free" && scope.inScopeBed(b.id)).length;
  const hour = new Date(now).getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const late = facts.overdueStudents.length;
  return (
    <div className={PAGE_CLS}>
      <PageHeader
        title={`${greeting}, ${scope.user?.name.split(" ")[0] ?? ""}`}
        description={`${scope.scopedBlocks.length ? `${scope.scopedBlocks.map((b) => b.name).join(", ")} · ` : ""}${new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long" }).format(now)}`}
        action={
          <Button variant="secondary" onClick={() => navigate("/gate")}>
            <UserRoundCheck className="size-4" aria-hidden /> Gate device mode
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile icon={<DoorOpen aria-hidden />} tone={pending.length ? "warn" : "primary"} label="Leave to decide" value={pending.length} to="/warden/leave" hint={facts.emergencyLeaves ? `${facts.emergencyLeaves} emergency` : pending.length ? "Oldest first in Leave" : "All caught up"} hintTone={facts.emergencyLeaves ? "bad" : undefined} lead />
        <StatTile icon={<Wrench aria-hidden />} tone={facts.slaBreaches ? "bad" : "primary"} label="Open complaints" value={openComplaints.filter((c) => c.status !== "merged").length} to="/warden/complaints" hint={facts.slaBreaches ? `${facts.slaBreaches} past the fix-by time` : "None past deadline"} hintTone={facts.slaBreaches ? "bad" : undefined} />
        <StatTile icon={<UserRoundCheck aria-hidden />} tone="ai" label="Out now" value={out.length} to="/warden/leave" hint={late ? `${late} late back` : `${visitorsInside} visitors inside`} hintTone={late ? "bad" : undefined} />
        <StatTile icon={<BedDouble aria-hidden />} tone="good" label="Free beds" value={freeBeds} to="/warden/rooms" hint={facts.pendingBookings ? `${plural(facts.pendingBookings, "booking")} waiting` : "No bookings waiting"} hintTone={facts.pendingBookings ? "warn" : undefined} />
      </div>

      {blockCount === 0 && (
        <Card>
          <Empty icon={<Building2 />} title="No rooms set up yet">
            {scope.isWarden ? "The hostel manager adds blocks and rooms in Rooms and pricing. Bookings, complaints and leave start once students have beds." : "Add your blocks and rooms first. Students can book beds once they exist."}
          </Empty>
          {!scope.isWarden && (
            <div className="flex justify-center pb-5">
              <Button onClick={() => navigate("/manager/inventory")}>Set up rooms</Button>
            </div>
          )}
        </Card>
      )}

      {studentCount < 5 && blockCount > 0 && <InviteStudentsCard />}

      {linksToSend > 0 && (
        <Link to="/warden/leave" className="group flex items-center gap-3 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3.5 text-sm transition-colors hover:border-warning">
          <Send className="size-4 shrink-0 text-warning" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="font-medium">{plural(linksToSend, "parent link")} to send.</span> <span className="text-foreground/80">Parents can't approve leave until they get the link.</span>
          </span>
          <ArrowRight className="size-4 shrink-0 text-warning transition-transform group-hover:translate-x-0.5" aria-hidden />
        </Link>
      )}

      <section aria-labelledby="brief-h" className="relative overflow-hidden rounded-xl border border-ai/30 bg-card p-5 shadow-card">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-ai-soft to-transparent" />
        <div className="relative mb-3 flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-ai text-card">
            <Sparkles className="size-4" aria-hidden />
          </span>
          <h2 id="brief-h" className="text-[15px] font-semibold">Today's brief</h2>
          {brief && <AiChip source={brief.source} />}
        </div>
        {brief ? (
          <ul className="relative flex flex-col gap-2.5 text-[14.5px]" aria-live="polite">
            {brief.lines.map((l, i) => (
              <li key={i} className="flex gap-3">
                <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-ai" aria-hidden />
                <span>{l}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="relative flex flex-col gap-2.5" aria-busy="true" aria-label="Loading brief">
            {[92, 78, 85, 60].map((w) => (
              <div key={w} className="h-[22px] animate-pulse rounded bg-ai/15" style={{ width: `${w}%` }} />
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            title="Needs your decision"
            description={pending.length ? plural(pending.length, "leave request") : undefined}
            action={<HeaderLink to="/warden/leave">All leave</HeaderLink>}
          />
          {pending.length === 0 ? (
            <Empty icon={<DoorOpen />} title="All caught up">No leave requests are waiting for you.</Empty>
          ) : (
            <ul className="mt-3 divide-y divide-border border-t border-border">
              {pending.slice(0, 6).map((l) => {
                const room = scope.roomOfStudent(l.studentId);
                return (
                  <li key={l.id} className="flex flex-col gap-2.5 px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <Avatar name={scope.studentName(l.studentId)} className="size-9" />
                        <div className="min-w-0">
                        <p className="font-semibold">
                          {scope.studentName(l.studentId)}
                          <span className="font-normal text-muted-foreground"> · {room?.number ?? "No room"}</span>
                          {l.type === "emergency" && <Badge tone="bad" className="ml-2">Emergency</Badge>}
                        </p>
                        <p className="text-[13px] text-muted-foreground">
                          {l.destination} · {fmtDayTime(l.from)} → {fmtDayTime(l.to)}
                        </p>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setDecision({ leave: l, approve: false })}>
                          Reject
                        </Button>
                        <Button size="sm" onClick={() => approve(l)}>
                          Approve
                        </Button>
                      </div>
                    </div>
                    <LeaveContextChips leave={l} leaves={leaves} invoices={invoices} payments={payments} settings={settings} now={now} />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Complaints by deadline"
            description={openComplaints.length ? `${openComplaints.length} open` : undefined}
            action={<HeaderLink to="/warden/complaints">Open board</HeaderLink>}
          />
          {openComplaints.length === 0 ? (
            <Empty icon={<Wrench />} title="No open complaints">New complaints will appear here, most urgent first.</Empty>
          ) : (
            <ul className="mt-3 divide-y divide-border border-t border-border">
              {openComplaints
                .filter((c) => c.status !== "merged")
                .slice(0, 7)
                .map((c) => (
                  <li key={c.id}>
                    <Link to="/warden/complaints" className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/60">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium" title={c.title}>{c.title}</span>
                        <span className="block text-xs text-muted-foreground">
                          {c.code} · {scope.roomById.get(c.roomId)?.number} · {COMPLAINT_STATUS[c.status].label}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <PriorityBadge p={c.priority} />
                        <SlaChip dueAt={c.slaDueAt} now={now} paused={c.status === "on_hold"} />
                      </span>
                    </Link>
                  </li>
                ))}
            </ul>
          )}
        </Card>
      </div>

      {decision && <LeaveDecisionDialog leave={decision.leave} approve={decision.approve} onClose={() => setDecision(null)} />}
      <p className="sr-only">Updated {relTime(now)}</p>
    </div>
  );
}

/** Students join with the hostel's 8-character code. Shown while the hostel is still filling up. */
function InviteStudentsCard() {
  const [code, setCode] = useState<string | null>(null);
  const hostelName = useDb((s) => s.db.settings.hostelName);
  useEffect(() => {
    let cancelled = false;
    api<{ joinCode?: string }>("/api/hostel/access")
      .then((r) => !cancelled && setCode(r?.joinCode ?? null))
      .catch(() => undefined); // quietly hide the card
    return () => {
      cancelled = true;
    };
  }, []);
  if (!code) return null;
  return (
    <section aria-labelledby="invite-h">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 id="invite-h" className="text-[15px] font-semibold">Invite students</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Put this on the notice board or send it to your students' group. It's shown here until 5 students have joined.</p>
        </div>
      </div>
      <InviteCode code={code} hostelName={hostelName} />
    </section>
  );
}
