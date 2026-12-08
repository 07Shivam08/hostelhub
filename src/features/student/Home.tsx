import { BedDouble, CalendarDays, DoorOpen, Megaphone, UserPlus, UtensilsCrossed, Wrench } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { useCurrentUser, useDb, useStudentForUser } from "@/lib/store";
import { bedContext, currentBedOf, invoiceState } from "@/lib/rules";
import { duration, fmtDate, fmtDayTime, money, relTime } from "@/lib/format";
import { Alert, Badge, Button, Card, CardHeader, Empty, useNow } from "@/components/ui";
import { BookingBadge, ComplaintBadge, InvoiceBadge, LeaveBadge, SlaChip, VisitBadge } from "@/components/status";
import { isOverdue } from "@/lib/rules";
import type { ReactNode } from "react";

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

  const bill = useMemo(() => {
    const mine = invoices.filter((i) => i.studentId === sid).sort((a, b) => b.issuedAt - a.issuedAt);
    const open = mine.find((i) => invoiceState(i, payments, now).due > 0);
    const inv = open ?? mine[0];
    return inv ? { inv, st: invoiceState(inv, payments, now) } : undefined;
  }, [invoices, payments, sid, now]);

  const offers = useMemo(() => bookings.filter((b) => b.studentId === sid && b.status === "offered"), [bookings, sid]);

  const requests = useMemo(() => {
    const out: { key: string; at: number; title: string; sub: ReactNode; badge: ReactNode; to: string }[] = [];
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
        }),
      );
    leaves
      .filter((l) => l.studentId === sid && ["awaiting_parent", "awaiting_warden", "approved", "out"].includes(l.status))
      .forEach((l) =>
        out.push({
          key: l.id,
          at: l.createdAt,
          title: `Leave · ${l.destination}`,
          sub: `${fmtDate(l.from)} → ${fmtDate(l.to)}`,
          badge: <LeaveBadge status={l.status} overdue={isOverdue(l, settings, now)} />,
          to: "/student/leave",
        }),
      );
    visits
      .filter((v) => v.hostStudentId === sid && ["expected", "awaiting_host", "inside"].includes(v.status))
      .forEach((v) =>
        out.push({ key: v.id, at: v.createdAt, title: `Visitor · ${v.visitorName}`, sub: fmtDayTime(v.expectedAt), badge: <VisitBadge status={v.status} />, to: "/student/visitors" }),
      );
    bookings
      .filter((b) => b.studentId === sid && ["held", "pending"].includes(b.status))
      .forEach((b) => {
        const c = bedContext({ beds, rooms, blocks }, b.bedId);
        out.push({ key: b.id, at: b.createdAt, title: `Room booking · ${c.room?.number ?? ""} bed ${c.bed?.label ?? ""}`, sub: relTime(b.createdAt, now), badge: <BookingBadge status={b.status} />, to: "/student/find" });
      });
    return out.sort((a, b) => b.at - a.at);
  }, [complaints, leaves, visits, bookings, beds, rooms, blocks, sid, settings, now]);

  const myNotices = useMemo(
    () => notices.filter((n) => n.audience === "all" || n.audience === ctx?.block?.id).slice(0, 3),
    [notices, ctx?.block?.id],
  );

  if (!user || !student) return null;

  const actions = [
    { to: "/student/complaints?new=1", label: "Report a problem", icon: Wrench },
    { to: "/student/leave?new=1", label: "Apply for leave", icon: DoorOpen },
    { to: "/student/visitors?new=1", label: "Add a visitor", icon: UserPlus },
    { to: "/student/mess", label: "Rate today's meals", icon: UtensilsCrossed },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold">
          {greeting(now)}, {student.name.split(" ")[0]}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {ctx?.room ? (
            <>
              {ctx.block?.name} · Room {ctx.room.number} · Bed {ctx.bed?.label}
            </>
          ) : (
            <>
              No room yet.{" "}
              <Link to="/student/find" className="font-medium text-primary underline-offset-2 hover:underline">
                Find a room
              </Link>
            </>
          )}
        </p>
      </div>

      {offers.map((o) => {
        const c = bedContext({ beds, rooms, blocks }, o.bedId);
        return (
          <Alert
            key={o.id}
            tone="info"
            title={`A bed is waiting for you: ${c.room?.number} bed ${c.bed?.label}`}
            action={
              <div className="flex gap-2">
                <Button
                  size="sm"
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
                  size="sm"
                  onClick={() => {
                    const r = acceptOffer(o.id);
                    if (r.ok) toast.success("Room confirmed");
                    else toast.error(r.error);
                  }}
                >
                  Accept
                </Button>
              </div>
            }
          >
            From your waitlist request. {c.block?.name}, floor {c.room?.floor}, {c.room?.type}
            {c.room?.ac ? ", AC" : ""} · {c.room ? money(c.room.rent) : ""} a month.{" "}
            {o.offerExpiresAt && <>Accept within {duration(o.offerExpiresAt - now)}.</>}
          </Alert>
        );
      })}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card className="p-4">
          {bill ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[13px] font-medium text-muted-foreground">
                  {bill.st.due > 0 ? `${bill.inv.number} · due ${fmtDate(bill.inv.dueAt)}` : `${bill.inv.number}`}
                </p>
                <InvoiceBadge status={bill.st.status} />
              </div>
              <p className="mt-1 text-3xl font-semibold tnum">{money(bill.st.due > 0 ? bill.st.due : bill.st.total)}</p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {bill.inv.lines.map((l) => `${l.label.split(" · ")[0]} ${money(l.amount)}`).join(" · ")}
              </p>
              {student.credit > 0 && <p className="mt-1 text-[13px] text-success">{money(student.credit)} credit goes on your next bill</p>}
              <Link
                to="/student/payments"
                className="mt-3 inline-flex h-9 w-full items-center justify-center rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground hover:opacity-90"
              >
                {bill.st.due > 0 ? (bill.st.status === "verifying" ? "See payment status" : "Pay now") : "See receipts"}
              </Link>
            </>
          ) : (
            <Empty icon={<BedDouble />} title="No bills yet">
              Your first bill is created when your room is confirmed, prorated to that day.
            </Empty>
          )}
        </Card>

        <div className="grid grid-cols-2 gap-2">
          {actions.map((a) => (
            <Link
              key={a.to}
              to={a.to}
              className="flex min-h-16 items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm font-medium transition-colors hover:border-primary/50 hover:bg-primary-soft/40"
            >
              <a.icon className="size-5 shrink-0 text-primary" aria-hidden />
              {a.label}
            </Link>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Your requests" description="Everything you've asked for, with live status." />
          {requests.length === 0 ? (
            <Empty icon={<CalendarDays />} title="Nothing open">
              Complaints, leave, visitors and bookings you start show up here.
            </Empty>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {requests.map((r) => (
                <li key={r.key}>
                  <Link to={r.to} className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-muted/60">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{r.title}</span>
                      <span className="mt-0.5 block text-[13px] text-muted-foreground">{r.sub}</span>
                    </span>
                    {r.badge}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Notices" />
          {myNotices.length === 0 ? (
            <Empty icon={<Megaphone />} title="No notices">Announcements from your warden and the office show up here.</Empty>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {myNotices.map((n) => (
                <li key={n.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium">{n.title}</p>
                    {n.urgent && <Badge tone="bad">Urgent</Badge>}
                  </div>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">{n.body}</p>
                  <p className="mt-1 text-xs text-faint">{relTime(n.at, now)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
