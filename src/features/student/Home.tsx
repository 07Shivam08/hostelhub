import { ArrowRight, BedDouble, CalendarDays, DoorOpen, Hourglass, Megaphone, UserPlus, Users, UtensilsCrossed, Wallet, Wrench } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { useCurrentUser, useDb, useStudentForUser } from "@/lib/store";
import { bedContext, currentBedOf, invoiceState, isOverdue } from "@/lib/rules";
import { duration, fmtDate, fmtDayTime, money, relTime } from "@/lib/format";
import { Badge, Button, Card, CardHeader, useNow } from "@/components/ui";
import { BookingBadge, ComplaintBadge, InvoiceBadge, LeaveBadge, SlaChip, VisitBadge } from "@/components/status";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ActionTile, Hero, IconChip, ListRow, MiniEmpty, Stat, type ChipTone } from "./kit";

function greeting(now: number) {
  const h = new Date(now).getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export function StudentHome() {
  const user = useCurrentUser();
  const student = useStudentForUser();
  const now = useNow(30_000);
  const beds = useDb((s) => s.db.beds);
  const rooms = useDb((s) => s.db.rooms);
  const blocks = useDb((s) => s.db.blocks);
  const students = useDb((s) => s.db.students);
  const invoices = useDb((s) => s.db.invoices);
  const payments = useDb((s) => s.db.payments);
  const complaints = useDb((s) => s.db.complaints);
  const leaves = useDb((s) => s.db.leaves);
  const visits = useDb((s) => s.db.visits);
  const bookings = useDb((s) => s.db.bookings);
  const notices = useDb((s) => s.db.notices);
  const settings = useDb((s) => s.db.settings);
  const acceptOffer = useDb((s) => s.acceptOffer);
  const declineOffer = useDb((s) => s.declineOffer);

  const sid = student?.id ?? "";
  const ctx = useMemo(() => {
    const bed = currentBedOf({ beds }, sid);
    return bed ? bedContext({ beds, rooms, blocks }, bed.id) : undefined;
  }, [beds, rooms, blocks, sid]);

  const roommates = useMemo(() => {
    if (!ctx?.room) return [];
    return beds
      .filter((b) => b.roomId === ctx.room!.id && b.studentId && b.studentId !== sid && b.status === "occupied")
      .map((b) => students.find((s) => s.id === b.studentId)?.name ?? "Student");
  }, [ctx, beds, students, sid]);

  const freeForMe = useMemo(() => {
    if (!student) return 0;
    const okBlocks = new Set(blocks.filter((b) => b.gender === student.gender).map((b) => b.id));
    const okRooms = new Set(rooms.filter((r) => okBlocks.has(r.blockId)).map((r) => r.id));
    return beds.filter((b) => b.status === "free" && okRooms.has(b.roomId)).length;
  }, [student, blocks, rooms, beds]);

  const pendingBooking = useMemo(() => bookings.find((b) => b.studentId === sid && ["held", "pending"].includes(b.status)), [bookings, sid]);

  const bill = useMemo(() => {
    const mine = invoices.filter((i) => i.studentId === sid).sort((a, b) => b.issuedAt - a.issuedAt);
    const open = mine.find((i) => invoiceState(i, payments, now).due > 0);
    const inv = open ?? mine[0];
    return inv ? { inv, st: invoiceState(inv, payments, now) } : undefined;
  }, [invoices, payments, sid, now]);

  const offers = useMemo(() => bookings.filter((b) => b.studentId === sid && b.status === "offered"), [bookings, sid]);

  const requests = useMemo(() => {
    const out: { key: string; at: number; title: string; sub: ReactNode; badge: ReactNode; to: string; icon: LucideIcon; tone: ChipTone }[] = [];
    complaints
      .filter((c) => c.studentId === sid && !["closed", "rejected"].includes(c.status))
      .forEach((c) =>
        out.push({
          key: c.id,
          at: c.createdAt,
          title: c.title,
          sub: (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              {c.code} · {relTime(c.createdAt, now)}
              {c.status !== "resolved" && <SlaChip dueAt={c.slaDueAt} now={now} paused={c.status === "on_hold"} />}
            </span>
          ),
          badge: <ComplaintBadge status={c.status} />,
          to: "/student/complaints",
          icon: Wrench,
          tone: c.priority === "P1" ? "bad" : "warn",
        }),
      );
    leaves
      .filter((l) => l.studentId === sid && ["awaiting_parent", "awaiting_warden", "approved", "out"].includes(l.status))
      .forEach((l) =>
        out.push({
          key: l.id,
          at: l.createdAt,
          title: `Leave to ${l.destination}`,
          sub: `${fmtDate(l.from)} to ${fmtDate(l.to)}`,
          badge: <LeaveBadge status={l.status} overdue={isOverdue(l, settings, now)} />,
          to: "/student/leave",
          icon: DoorOpen,
          tone: "primary",
        }),
      );
    visits
      .filter((v) => v.hostStudentId === sid && ["expected", "awaiting_host", "inside"].includes(v.status))
      .forEach((v) => out.push({ key: v.id, at: v.createdAt, title: `Visitor: ${v.visitorName}`, sub: fmtDayTime(v.expectedAt), badge: <VisitBadge status={v.status} />, to: "/student/visitors", icon: Users, tone: "ai" }));
    bookings
      .filter((b) => b.studentId === sid && ["held", "pending"].includes(b.status))
      .forEach((b) => {
        const c = bedContext({ beds, rooms, blocks }, b.bedId);
        out.push({ key: b.id, at: b.createdAt, title: `Room ${c.room?.number ?? ""}, bed ${c.bed?.label ?? ""}`, sub: `Booked ${relTime(b.createdAt, now)}`, badge: <BookingBadge status={b.status} />, to: "/student/find", icon: BedDouble, tone: "good" });
      });
    return out.sort((a, b) => b.at - a.at);
  }, [complaints, leaves, visits, bookings, beds, rooms, blocks, sid, settings, now]);

  const myNotices = useMemo(() => notices.filter((n) => n.audience === "all" || n.audience === ctx?.block?.id).sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.at - a.at).slice(0, 4), [notices, ctx?.block?.id]);

  if (!user || !student) return null;
  const first = student.name.split(" ")[0];

  return (
    <div className="page-enter flex flex-col gap-6">
      {/* Hero: the one thing that matters right now */}
      <Hero>
        <p className="text-sm font-medium opacity-80">
          {greeting(now)}, {first}
        </p>
        {ctx?.room ? (
          <>
            <h1 className="mt-1 text-[28px] leading-tight font-semibold tracking-[-0.02em] sm:text-[32px]">
              Room {ctx.room.number} · Bed {ctx.bed?.label}
            </h1>
            <p className="mt-1 text-sm opacity-80">
              {ctx.block?.name} · floor {ctx.room.floor} · {ctx.room.type}
              {ctx.room.ac ? " · AC" : ""}
              {ctx.room.attachedBath ? " · attached bathroom" : ""}
            </p>
            <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-white/15 pt-5 sm:grid-cols-3">
              <Stat label="Roommates" value={roommates.length ? roommates.map((n) => n.split(" ")[0]).join(", ") : "None yet"} />
              <Stat label={bill && bill.st.due > 0 ? `Due ${fmtDate(bill.inv.dueAt)}` : "Bills"} value={bill ? (bill.st.due > 0 ? money(bill.st.due) : "All paid") : "No bills yet"} />
              <Stat label="Credit" value={money(student.credit)} className="hidden sm:block" />
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
              {bill && bill.st.due > 0 && (
                <Link to="/student/payments" className="inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-[oklch(0.3_0.12_270)] shadow-card transition-transform duration-150 hover:-translate-y-0.5 active:translate-y-0">
                  <Wallet className="size-4" aria-hidden /> {bill.st.status === "verifying" ? "See payment status" : `Pay ${money(bill.st.due)}`}
                </Link>
              )}
              <Link to="/student/room" className="inline-flex h-10 items-center gap-2 rounded-lg bg-white/12 px-4 text-sm font-semibold ring-1 ring-white/25 transition-colors hover:bg-white/20">
                My room <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
          </>
        ) : pendingBooking ? (
          <>
            <h1 className="mt-1 text-[28px] leading-tight font-semibold tracking-[-0.02em] sm:text-[32px]">Your booking is with the warden</h1>
            <p className="mt-2 max-w-[52ch] text-sm opacity-85">
              {(() => {
                const c = bedContext({ beds, rooms, blocks }, pendingBooking.bedId);
                return `Room ${c.room?.number ?? ""}, bed ${c.bed?.label ?? ""} is held for you. You'll get a notification the moment it's approved.`;
              })()}
            </p>
            <div className="mt-6 flex items-center gap-2 text-sm font-medium">
              <Hourglass className="size-4 animate-pulse motion-reduce:animate-none" aria-hidden /> Waiting for approval
            </div>
          </>
        ) : (
          <>
            <h1 className="mt-1 text-[28px] leading-tight font-semibold tracking-[-0.02em] sm:text-[32px]">Let's find your bed</h1>
            <p className="mt-2 max-w-[52ch] text-sm opacity-85">Pick the exact bed you want on the live floor map. Each room shows how well you'd match with the people already living there.</p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link to="/student/find" className="inline-flex h-11 items-center gap-2 rounded-lg bg-white px-5 text-sm font-semibold text-[oklch(0.3_0.12_270)] shadow-card transition-transform duration-150 hover:-translate-y-0.5 active:translate-y-0">
                <BedDouble className="size-4" aria-hidden /> Find a room
              </Link>
              <span className="text-sm opacity-80 tnum">
                {freeForMe} {freeForMe === 1 ? "bed" : "beds"} free for you right now
              </span>
            </div>
          </>
        )}
      </Hero>

      {offers.map((o) => {
        const c = bedContext({ beds, rooms, blocks }, o.bedId);
        return (
          <Card key={o.id} className="flex flex-wrap items-center gap-4 border-primary/40 p-5">
            <IconChip icon={BedDouble} tone="good" size="lg" />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold">
                A bed is waiting for you: {c.room?.number}, bed {c.bed?.label}
              </p>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                From your waitlist request. {c.block?.name}, floor {c.room?.floor}, {c.room?.type}
                {c.room?.ac ? ", AC" : ""} · {c.room ? money(c.room.rent) : ""} a month. {o.offerExpiresAt && <>Accept within {duration(o.offerExpiresAt - now)}.</>}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  const r = declineOffer(o.id);
                  if (r.ok) toast("Offer declined. You're still on the waitlist.");
                  else toast.error(r.error);
                }}
              >
                Decline
              </Button>
              <Button
                onClick={() => {
                  const r = acceptOffer(o.id);
                  if (r.ok) toast.success("Room confirmed");
                  else toast.error(r.error);
                }}
              >
                Accept
              </Button>
            </div>
          </Card>
        );
      })}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <ActionTile to="/student/complaints?new=1" icon={Wrench} label="Report a problem" hint="Sorted for you" tone="warn" />
        <ActionTile to="/student/leave?new=1" icon={DoorOpen} label="Apply for leave" hint="Parent approves by link" tone="primary" />
        <ActionTile to="/student/visitors?new=1" icon={UserPlus} label="Add a visitor" hint="They get a gate code" tone="ai" />
        <ActionTile to="/student/mess" icon={UtensilsCrossed} label="Rate today's meals" hint="Takes five seconds" tone="good" />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <CardHeader title="Your requests" description="Everything you've asked for, with live status." action={requests.length > 0 ? <Badge>{requests.length} open</Badge> : undefined} />
          {requests.length === 0 ? (
            <MiniEmpty icon={CalendarDays} title="Nothing open right now">
              Complaints, leave, visitors and bookings you start show up here with their status.
            </MiniEmpty>
          ) : (
            <ul className="mt-3 divide-y divide-border border-t border-border">
              {requests.map((r) => (
                <li key={r.key}>
                  <ListRow to={r.to} icon={r.icon} tone={r.tone} title={r.title} meta={r.sub} trailing={r.badge} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader title="Notices" description="From your warden and the office" />
          {myNotices.length === 0 ? (
            <MiniEmpty icon={Megaphone} title="No notices yet">
              Announcements show up here. Urgent ones stay on top.
            </MiniEmpty>
          ) : (
            <ul className="mt-3 divide-y divide-border border-t border-border">
              {myNotices.map((n) => (
                <li key={n.id} className="flex gap-3 px-5 py-4">
                  <IconChip icon={Megaphone} tone={n.urgent ? "bad" : "primary"} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold">{n.title}</p>
                      {n.urgent && <Badge tone="bad">Urgent</Badge>}
                    </div>
                    <p className="mt-0.5 line-clamp-3 text-[13px] text-muted-foreground">{n.body}</p>
                    <p className="mt-1 text-xs text-faint">{relTime(n.at, now)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {bill && !ctx?.room && (
        <Card className="flex items-center gap-4 p-5">
          <IconChip icon={Wallet} tone="primary" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{bill.inv.number}</p>
            <p className="text-[13px] text-muted-foreground tnum">{bill.st.due > 0 ? `${money(bill.st.due)} due ${fmtDate(bill.inv.dueAt)}` : `${money(bill.st.total)} paid`}</p>
          </div>
          <InvoiceBadge status={bill.st.status} />
        </Card>
      )}
    </div>
  );
}
