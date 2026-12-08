import { ArrowRight, BedDouble, Check, Repeat2, Sparkles, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { useDb, useStudentForUser } from "@/lib/store";
import { bedContext, compatibilityLabel, currentBedOf, habitCompatibility } from "@/lib/rules";
import { habitSummary } from "@/lib/ai";
import { duration, fmtDate, money, relTime } from "@/lib/format";
import type { RoomType, SwapWant } from "@/lib/types";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Dialog, Field, Input, PageHeader, Select, useNow } from "@/components/ui";
import { BookingBadge } from "@/components/status";
import { initials } from "@/lib/format";
import { Hero, MiniEmpty, ScoreRing, Stat } from "./kit";

const TYPE_LABEL: Record<RoomType, string> = { single: "Single", double: "Double", triple: "Triple" };

export function MyRoom() {
  const student = useStudentForUser();
  const now = useNow(30_000);
  const beds = useDb((s) => s.db.beds);
  const rooms = useDb((s) => s.db.rooms);
  const blocks = useDb((s) => s.db.blocks);
  const students = useDb((s) => s.db.students);
  const bookings = useDb((s) => s.db.bookings);
  const waitlist = useDb((s) => s.db.waitlist);
  const swapRequests = useDb((s) => s.db.swapRequests);
  const swapProposals = useDb((s) => s.db.swapProposals);
  const withdrawSwap = useDb((s) => s.withdrawSwap);
  const leaveWaitlist = useDb((s) => s.leaveWaitlist);
  const acceptSwap = useDb((s) => s.acceptSwap);
  const declineSwap = useDb((s) => s.declineSwap);
  const [swapOpen, setSwapOpen] = useState(false);

  const sid = student?.id ?? "";
  const db = useMemo(() => ({ beds, rooms, blocks }), [beds, rooms, blocks]);
  const myBed = useMemo(() => currentBedOf({ beds }, sid), [beds, sid]);
  const ctx = myBed ? bedContext(db, myBed.id) : undefined;
  const studentById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  const roommates = useMemo(
    () =>
      ctx?.room
        ? beds
            .filter((b) => b.roomId === ctx.room!.id && b.status === "occupied" && b.studentId && b.studentId !== sid)
            .map((b) => ({ bed: b, s: studentById.get(b.studentId!)! }))
            .filter((x) => x.s)
        : [],
    [beds, ctx?.room, sid, studentById],
  );

  const myRequest = useMemo(() => swapRequests.find((r) => r.studentId === sid && ["open", "matched"].includes(r.status)), [swapRequests, sid]);
  const myProposals = useMemo(
    () => swapProposals.filter((p) => ["proposed", "ready"].includes(p.status) && p.legs.some((l) => l.studentId === sid)),
    [swapProposals, sid],
  );
  const myBookings = useMemo(() => bookings.filter((b) => b.studentId === sid).slice(0, 5), [bookings, sid]);
  const myWait = useMemo(() => waitlist.find((w) => w.studentId === sid && ["waiting", "offered"].includes(w.status)), [waitlist, sid]);

  if (!student) return null;

  // Other students arrive anonymised (no roll number); only current roommates keep their names.
  const firstName = (id: string) => {
    if (id === sid) return "You";
    const s = studentById.get(id);
    return s && s.roll ? s.name.split(" ")[0] : "A student";
  };
  const bedLabel = (bedId: string) => {
    const c = bedContext(db, bedId);
    return c.room ? `${c.room.number} · bed ${c.bed?.label}` : bedId;
  };
  const wantText = (w: SwapWant) =>
    [
      w.blockId && blocks.find((b) => b.id === w.blockId)?.name,
      w.floor !== undefined && `floor ${w.floor}`,
      w.roomType && TYPE_LABEL[w.roomType].toLowerCase(),
      w.ac !== undefined && (w.ac ? "AC" : "non-AC"),
    ]
      .filter(Boolean)
      .join(", ");

  if (!myBed || !ctx?.room) {
    return (
      <div className="page-enter flex flex-col gap-5">
        <PageHeader title="My room" />
        <Hero>
          <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.02em]">You don't have a room yet</h2>
          <p className="mt-2 max-w-[52ch] text-sm opacity-85">Pick a specific bed on the floor map, or join the waitlist to get one offered automatically.</p>
          <Link to="/student/find" className="mt-6 inline-flex h-11 items-center gap-2 rounded-lg bg-white px-5 text-sm font-semibold text-[oklch(0.3_0.12_270)] shadow-card transition-transform duration-150 hover:-translate-y-0.5">
            <BedDouble className="size-4" aria-hidden /> Find a room
          </Link>
        </Hero>
        {myWait && (
          <Alert tone="info" title="You're on the waitlist" action={<Button size="sm" variant="secondary" onClick={() => { leaveWaitlist(myWait.id); toast("Left the waitlist"); }}>Leave waitlist</Button>}>
            Since {fmtDate(myWait.createdAt)}
            {myWait.priority === "medical" && " · medical priority"}. A matching bed is offered to you the moment one frees up.
          </Alert>
        )}
        {myBookings.length > 0 && <BookingHistory bookings={myBookings} bedLabel={bedLabel} now={now} />}
      </div>
    );
  }

  const room = ctx.room;
  return (
    <div className="page-enter flex flex-col gap-5">
      <PageHeader title="My room" description={`${ctx.block?.name} block · floor ${room.floor}`} />

      <Hero>
        <p className="text-sm font-medium opacity-80">{ctx.block?.name} · floor {room.floor}</p>
        <h2 className="mt-1 text-[32px] leading-tight font-semibold tracking-[-0.02em] tnum">
          Room {room.number} · Bed {myBed.label}
        </h2>
        <p className="mt-1 text-sm opacity-80">
          {TYPE_LABEL[room.type]} room{room.ac ? " · AC" : ""}
        </p>
        <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-white/15 pt-5 sm:grid-cols-4">
          <Stat label="Rent a month" value={money(room.rent)} />
          <Stat label="Bathroom" value={room.attachedBath ? "Attached" : "Shared"} />
          <Stat label="Balcony" value={room.balcony ? "Yes" : "No"} />
          <Stat label="Allotted until" value={myBed.vacatesOn ? fmtDate(myBed.vacatesOn) : "Open"} />
        </div>
      </Hero>

      {myProposals.map((p) => {
        const mine = p.legs.find((l) => l.studentId === sid)!;
        const accepted = p.acceptedBy.includes(sid);
        return (
          <Card key={p.id} className="border-primary/40">
            <CardHeader
              title={`${p.legs.length}-way swap found`}
              description={p.status === "ready" ? "Everyone agreed. Waiting for the warden to approve." : `Everyone gets what they asked for. ${p.acceptedBy.length} of ${p.legs.length} have accepted.`}
              action={<Badge tone={p.status === "ready" ? "good" : "info"} icon={<Repeat2 className="size-3.5" aria-hidden />}>{p.status === "ready" ? "Ready" : "Needs answers"}</Badge>}
            />
            <CardBody>
              <ul className="flex flex-col gap-2">
                {p.legs.map((l) => (
                  <li key={l.studentId} className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/60 px-3.5 py-2.5 text-sm">
                    <span className="w-20 font-semibold">{firstName(l.studentId)}</span>
                    <span className="text-muted-foreground tnum">{bedLabel(l.fromBedId)}</span>
                    <ArrowRight className="size-4 text-primary" aria-hidden />
                    <span className="font-semibold tnum">{bedLabel(l.toBedId)}</span>
                    {p.acceptedBy.includes(l.studentId) ? <Check className="size-4 text-success" aria-label="Accepted" /> : <span className="text-xs text-muted-foreground">waiting</span>}
                  </li>
                ))}
              </ul>
              {p.status === "proposed" && !accepted ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => { const r = declineSwap(p.id, sid); if (r.ok) toast("Swap declined"); else toast.error(r.error); }}>
                    <X className="size-4" aria-hidden /> No thanks
                  </Button>
                  <Button onClick={() => { const r = acceptSwap(p.id, sid); if (r.ok) toast.success("Accepted", { description: "The warden approves once everyone says yes." }); else toast.error(r.error); }}>
                    Accept move to {bedLabel(mine.toBedId)}
                  </Button>
                </div>
              ) : (
                <p className="mt-3 text-[13px] text-muted-foreground">You accepted. Nothing changes until the warden approves, and then all moves happen together.</p>
              )}
            </CardBody>
          </Card>
        );
      })}

      <div>
        <Card>
          <CardHeader title="Roommates" description="Match is based on the habits survey everyone fills in." />
          {roommates.length === 0 ? (
            <MiniEmpty icon={BedDouble} title={room.type === "single" ? "Single room" : "No roommates right now"}>
              {room.type === "single" ? "You have the room to yourself." : "New roommates are matched with your habits in mind."}
            </MiniEmpty>
          ) : (
            <ul className="mt-3 grid divide-y divide-border border-t border-border sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              {roommates.map(({ bed, s }) => {
                const c = habitCompatibility(student.habits, s.habits);
                const l = compatibilityLabel(c.score);
                return (
                  <li key={s.id} className="flex items-center gap-3.5 px-5 py-4">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary" aria-hidden>
                      {initials(s.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">
                        {s.name.split(" ")[0]} <span className="text-[13px] font-normal text-muted-foreground">· bed {bed.label}</span>
                      </p>
                      <p className="mt-0.5 text-[13px] text-muted-foreground">{habitSummary(s.habits)}</p>
                      <Badge tone={l.tone === "good" ? "good" : l.tone === "ok" ? "info" : "warn"} icon={<Sparkles className="size-3" aria-hidden />} className="mt-1.5">
                        {l.label}
                      </Badge>
                    </div>
                    <ScoreRing score={c.score} tone={l.tone === "good" ? "good" : l.tone === "ok" ? "info" : "warn"} />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Room swap"
          description="Tell us what you'd like. HostelHub looks for 2-way and 3-way swaps where everyone gets what they asked for, so you don't need to find a partner yourself."
          action={!myRequest ? <Button onClick={() => setSwapOpen(true)}><Repeat2 className="size-4" aria-hidden /> Post a swap</Button> : undefined}
        />
        <CardBody>
          {myRequest ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted px-4 py-3.5">
              <div className="min-w-0">
                <p className="text-sm font-medium">You want: {wantText(myRequest.want) || "any change"}</p>
                <p className="text-[13px] text-muted-foreground">
                  {myRequest.status === "matched" ? "Match found, see above." : `Looking for a match since ${relTime(myRequest.createdAt, now)}.`} Reason: {myRequest.reason}
                </p>
              </div>
              <Button size="sm" variant="danger" onClick={() => { withdrawSwap(myRequest.id); toast("Swap request withdrawn"); }}>
                Withdraw
              </Button>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Repeat2 className="size-4" aria-hidden /> No swap request open. Post one and we'll keep looking for a match.
            </p>
          )}
        </CardBody>
      </Card>

      {myBookings.length > 0 && <BookingHistory bookings={myBookings} bedLabel={bedLabel} now={now} />}

      <SwapDialog open={swapOpen} onOpenChange={setSwapOpen} studentId={sid} gender={student.gender} blocks={blocks} currentType={room.type} />
    </div>
  );
}

function BookingHistory({ bookings, bedLabel, now }: { bookings: { id: string; bedId: string; status: import("@/lib/types").BookingStatus; createdAt: number; note?: string; offerExpiresAt?: number }[]; bedLabel: (id: string) => string; now: number }) {
  return (
    <Card>
      <CardHeader title="Booking history" />
      <ul className="mt-3 divide-y divide-border border-t border-border">
        {bookings.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
            <div className="min-w-0">
              <p className="text-sm font-medium tnum">{bedLabel(b.bedId)}</p>
              <p className="text-[13px] text-muted-foreground">
                {relTime(b.createdAt, now)}
                {b.status === "offered" && b.offerExpiresAt ? ` · accept within ${duration(b.offerExpiresAt - now)}` : ""}
                {b.status === "rejected" && b.note ? ` · ${b.note}` : ""}
              </p>
            </div>
            <BookingBadge status={b.status} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function SwapDialog({ open, onOpenChange, studentId, gender, blocks, currentType }: { open: boolean; onOpenChange: (v: boolean) => void; studentId: string; gender: "M" | "F"; blocks: { id: string; name: string; gender: "M" | "F"; floors: number }[]; currentType: RoomType }) {
  const postSwap = useDb((s) => s.postSwap);
  const mine = blocks.filter((b) => b.gender === gender);
  const [blockId, setBlockId] = useState("");
  const [floor, setFloor] = useState("");
  const [roomType, setRoomType] = useState<"" | RoomType>("");
  const [ac, setAc] = useState<"" | "yes" | "no">("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [anyAc, setAnyAc] = useState(true);
  const maxFloors = Math.max(...mine.map((b) => b.floors), 1);

  const submit = () => {
    if (!reason.trim()) return setError("Add a short reason. The warden sees it when approving.");
    const want: SwapWant = {
      blockId: blockId || undefined,
      floor: floor ? Number(floor) : undefined,
      roomType: roomType || undefined,
      ac: anyAc || !ac ? undefined : ac === "yes",
    };
    const r = postSwap(studentId, want, reason.trim());
    if (r.ok) {
      toast.success("Swap request posted", { description: "You'll be notified the moment a match is found." });
      onOpenChange(false);
    } else setError(r.error);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Post a room swap"
      description="Pick only what matters to you. The fewer conditions, the faster you get a match."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit}>Post swap</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Block" htmlFor="sw-block">
          <Select id="sw-block" value={blockId} onChange={(e) => setBlockId(e.target.value)}>
            <option value="">Any block</option>
            {mine.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        </Field>
        <Field label="Floor" htmlFor="sw-floor">
          <Select id="sw-floor" value={floor} onChange={(e) => setFloor(e.target.value)}>
            <option value="">Any floor</option>
            {Array.from({ length: maxFloors }, (_, i) => i + 1).map((f) => <option key={f} value={f}>Floor {f}</option>)}
          </Select>
        </Field>
        <Field label="Room type" htmlFor="sw-type" hint={`You're in a ${TYPE_LABEL[currentType].toLowerCase()} now`}>
          <Select id="sw-type" value={roomType} onChange={(e) => setRoomType(e.target.value as "" | RoomType)}>
            <option value="">Any</option>
            <option value="single">Single</option>
            <option value="double">Double</option>
            <option value="triple">Triple</option>
          </Select>
        </Field>
        <Field label="Air conditioning" htmlFor="sw-ac">
          <Select id="sw-ac" value={anyAc ? "" : ac} onChange={(e) => { setAnyAc(!e.target.value); setAc(e.target.value as "" | "yes" | "no"); }}>
            <option value="">Doesn't matter</option>
            <option value="yes">AC</option>
            <option value="no">Non-AC</option>
          </Select>
        </Field>
      </div>
      <Field label="Why do you want to move?" htmlFor="sw-reason" className="mt-4">
        <Input id="sw-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: want to be on the ground floor" />
      </Field>
      <p className="mt-3 text-xs text-muted-foreground">Only {gender === "F" ? "girls'" : "boys'"} blocks are listed. Swaps never cross boys' and girls' blocks.</p>
      {error && <p className="mt-3 text-sm text-danger" role="alert">{error}</p>}
    </Dialog>
  );
}
