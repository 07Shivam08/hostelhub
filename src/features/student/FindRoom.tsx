import { AlertTriangle, BedDouble, Check, Clock, Info, Lock, Snowflake, Sparkles, TrendingDown, User, Wrench } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { useDb, useStudentForUser } from "@/lib/store";
import {
  bedContext,
  compatibilityLabel,
  currentBedOf,
  roomCompatibility,
  trueMonthlyCost,
  typicalDaysAway,
  DAY,
  type Compatibility,
} from "@/lib/rules";
import { habitSummary, noteConflict } from "@/lib/ai";
import { cn, duration, money, plural } from "@/lib/format";
import type { Bed, Room, RoomType, Student } from "@/lib/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  Empty,
  Field,
  Input,
  Kv,
  PageHeader,
  Segmented,
  Select,
  Sheet,
  Textarea,
  useNow,
  type Tone,
} from "@/components/ui";
import { BookingBadge } from "@/components/status";
import { ScoreRing } from "./kit";

type TypeFilter = "any" | RoomType;
type Sort = "match" | "number";

const TYPE_LABEL: Record<RoomType, string> = { single: "Single", double: "Double", triple: "Triple" };

function compatTone(score: number): Tone {
  const t = compatibilityLabel(score).tone;
  return t === "good" ? "good" : t === "ok" ? "info" : "warn";
}

interface RoomView {
  room: Room;
  beds: Bed[];
  occupants: Student[];
  compat: Compatibility | null;
  free: number;
}

export function FindRoom() {
  const student = useStudentForUser();
  const now = useNow(1000);
  const beds = useDb((s) => s.db.beds);
  const rooms = useDb((s) => s.db.rooms);
  const blocks = useDb((s) => s.db.blocks);
  const students = useDb((s) => s.db.students);
  const leaves = useDb((s) => s.db.leaves);
  const bookings = useDb((s) => s.db.bookings);
  const waitlist = useDb((s) => s.db.waitlist);
  const settings = useDb((s) => s.db.settings);
  const holdBed = useDb((s) => s.holdBed);
  const confirmBooking = useDb((s) => s.confirmBooking);
  const releaseHold = useDb((s) => s.releaseHold);
  const cancelBooking = useDb((s) => s.cancelBooking);
  const acceptOffer = useDb((s) => s.acceptOffer);
  const declineOffer = useDb((s) => s.declineOffer);

  const sid = student?.id ?? "";
  const eligibleBlocks = useMemo(() => blocks.filter((b) => b.gender === student?.gender), [blocks, student?.gender]);
  const hiddenBlocks = blocks.length - eligibleBlocks.length;

  const [blockId, setBlockId] = useState<string>("");
  const activeBlockId = blockId || eligibleBlocks[0]?.id || "";
  const [type, setType] = useState<TypeFilter>("any");
  const [acOnly, setAcOnly] = useState(false);
  const [maxRent, setMaxRent] = useState("");
  const [sort, setSort] = useState<Sort>("match");
  const [selectedBedId, setSelectedBedId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [holdError, setHoldError] = useState<string | null>(null);
  const [waitOpen, setWaitOpen] = useState(false);

  const myBed = useMemo(() => currentBedOf({ beds }, sid), [beds, sid]);
  const activeBooking = useMemo(
    () => bookings.find((b) => b.studentId === sid && ["held", "pending", "offered"].includes(b.status)),
    [bookings, sid],
  );
  const onWaitlist = useMemo(() => waitlist.find((w) => w.studentId === sid && ["waiting", "offered"].includes(w.status)), [waitlist, sid]);
  const daysAway = useMemo(() => typicalDaysAway(leaves, sid, now), [leaves, sid, Math.floor(now / 60_000)]); // eslint-disable-line

  const studentById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  const views: RoomView[] = useMemo(() => {
    if (!student) return [];
    const rent = Number(maxRent) * 100;
    return rooms
      .filter((r) => r.blockId === activeBlockId)
      .filter((r) => type === "any" || r.type === type)
      .filter((r) => !acOnly || r.ac)
      .filter((r) => !maxRent || !rent || r.rent <= rent)
      .map((room) => {
        const rb = beds.filter((b) => b.roomId === room.id).sort((a, b) => a.label.localeCompare(b.label));
        const occupants = rb
          .filter((b) => b.status === "occupied" && b.studentId && b.studentId !== sid)
          .map((b) => studentById.get(b.studentId!))
          .filter(Boolean) as Student[];
        return {
          room,
          beds: rb,
          occupants,
          compat: roomCompatibility(student.habits, occupants.map((o) => o.habits)),
          free: rb.filter((b) => b.status === "free").length,
        };
      });
  }, [rooms, beds, activeBlockId, type, acOnly, maxRent, student, sid, studentById]);

  const floors = useMemo(() => {
    const map = new Map<number, RoomView[]>();
    for (const v of views) map.set(v.room.floor, [...(map.get(v.room.floor) ?? []), v]);
    const sorter = (a: RoomView, b: RoomView) => {
      if (sort === "match") {
        if (a.free === 0 !== (b.free === 0)) return a.free === 0 ? 1 : -1;
        return (b.compat?.score ?? 60) - (a.compat?.score ?? 60);
      }
      return a.room.number.localeCompare(b.room.number);
    };
    return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([floor, list]) => ({ floor, rooms: list.sort(sorter) }));
  }, [views, sort]);

  const freeInBlock = views.reduce((n, v) => n + v.free, 0);
  const freeAnywhere = useMemo(() => {
    const ids = new Set(rooms.filter((r) => eligibleBlocks.some((b) => b.id === r.blockId)).map((r) => r.id));
    return beds.filter((b) => b.status === "free" && ids.has(b.roomId)).length;
  }, [beds, rooms, eligibleBlocks]);
  const vacating = useMemo(() => {
    const ids = new Set(rooms.filter((r) => r.blockId === activeBlockId).map((r) => r.id));
    return beds.filter((b) => b.status === "occupied" && ids.has(b.roomId) && b.vacatesOn && b.vacatesOn - now < 30 * DAY).length;
  }, [beds, rooms, activeBlockId, Math.floor(now / 60_000)]); // eslint-disable-line

  if (!student) return null;

  const bookable = rooms.some((r) => eligibleBlocks.some((b) => b.id === r.blockId));
  if (!bookable && !activeBooking) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="Find a room" />
        <Card>
          <Empty
            icon={<BedDouble />}
            title={blocks.length === 0 ? "Rooms aren't open for booking yet" : `No ${student.gender === "F" ? "girls'" : "boys'"} rooms listed yet`}
            action={
              !myBed && !onWaitlist ? (
                <Button variant="secondary" onClick={() => setWaitOpen(true)}>
                  Join waitlist
                </Button>
              ) : undefined
            }
          >
            {blocks.length === 0
              ? "Your hostel hasn't added its rooms to HostelHub yet. Join the waitlist and a bed is offered to you as soon as rooms are listed."
              : "The office hasn't listed any rooms you can book yet. Join the waitlist and a matching bed is offered to you as soon as one is added."}
          </Empty>
        </Card>
        {onWaitlist && (
          <Alert tone="info" title="You're on the waitlist">
            You'll have {settings.offerHours} hours to accept when a bed is offered.
          </Alert>
        )}
        <WaitlistDialog open={waitOpen} onOpenChange={setWaitOpen} studentId={sid} blocks={eligibleBlocks} defaultBlockId={activeBlockId} />
      </div>
    );
  }

  const selected = selectedBedId ? views.flatMap((v) => v.beds.map((b) => ({ b, v }))).find((x) => x.b.id === selectedBedId) : undefined;
  const selCtx = selectedBedId ? bedContext({ beds, rooms, blocks }, selectedBedId) : undefined;
  const selView = selected?.v ?? (selCtx?.room ? views.find((v) => v.room.id === selCtx.room!.id) : undefined);
  const myHoldHere = activeBooking && activeBooking.status === "held" && activeBooking.bedId === selectedBedId ? activeBooking : undefined;

  const onHold = () => {
    if (!selectedBedId) return;
    setHoldError(null);
    const r = holdBed(sid, selectedBedId, selView?.compat?.score);
    if (r.ok) toast.success(`Bed held for ${settings.holdMinutes} minutes`, { description: "Confirm before the timer runs out." });
    else {
      setHoldError(r.error);
      toast.error(r.error);
    }
  };

  const onConfirm = () => {
    if (!myHoldHere) return;
    const r = confirmBooking(myHoldHere.id, note.trim() || undefined);
    if (r.ok) {
      toast.success("Booking sent to the warden", { description: "You'll get a notification when it's approved." });
      setSelectedBedId(null);
      setNote("");
    } else {
      setHoldError(r.error);
      toast.error(r.error);
    }
  };

  const onRelease = () => {
    if (!myHoldHere) return;
    releaseHold(myHoldHere.id);
    toast("Hold released");
  };

  const activeCtx = activeBooking ? bedContext({ beds, rooms, blocks }, activeBooking.bedId) : undefined;

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title="Find a room"
        description="Pick the exact bed you want. Match scores compare your habits with the people already in each room, without showing who they are."
        action={
          !myBed && !onWaitlist ? (
            <Button variant="secondary" onClick={() => setWaitOpen(true)}>
              Join waitlist
            </Button>
          ) : undefined
        }
      />

      {myBed && (
        <Alert
          tone="info"
          title="You already have a bed"
          action={
            <Link to="/student/room" className="text-sm font-medium text-primary underline-offset-2 hover:underline">
              Go to my room
            </Link>
          }
        >
          To move, post a room swap from My room. HostelHub finds 2-way and 3-way swaps where everyone gets what they asked for. You can still browse below.
        </Alert>
      )}

      {activeBooking && activeCtx?.room && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">
                {activeCtx.room.number} · bed {activeCtx.bed?.label}
              </p>
              <BookingBadge status={activeBooking.status} />
            </div>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {activeBooking.status === "held" && activeBooking.heldUntil
                ? activeBooking.heldUntil > now
                  ? `Held for you for ${duration(activeBooking.heldUntil - now)} more. Confirm to send it to the warden.`
                  : "Hold expired. Pick a bed again."
                : activeBooking.status === "pending"
                  ? "Sent to the warden. Most bookings are decided within a day."
                  : activeBooking.offerExpiresAt
                    ? `Offered from your waitlist request. Accept within ${duration(activeBooking.offerExpiresAt - now)}.`
                    : "Offered from your waitlist request."}
            </p>
          </div>
          <div className="flex gap-2">
            {activeBooking.status === "held" && (
              <Button
                size="sm"
                onClick={() => {
                  setBlockId(activeCtx.room!.blockId);
                  setSelectedBedId(activeBooking.bedId);
                }}
              >
                Continue
              </Button>
            )}
            {activeBooking.status === "pending" && (
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  const r = cancelBooking(activeBooking.id);
                  if (r.ok) toast("Booking cancelled");
                  else toast.error(r.error);
                }}
              >
                Cancel booking
              </Button>
            )}
            {activeBooking.status === "offered" && (
              <>
                <Button size="sm" variant="secondary" onClick={() => { const r = declineOffer(activeBooking.id); if (!r.ok) toast.error(r.error); }}>
                  Decline
                </Button>
                <Button size="sm" onClick={() => { const r = acceptOffer(activeBooking.id); if (r.ok) toast.success("Room confirmed"); else toast.error(r.error); }}>
                  Accept
                </Button>
              </>
            )}
          </div>
        </Card>
      )}

      {onWaitlist && !activeBooking && (
        <Alert tone="info" title="You're on the waitlist">
          When a matching bed frees up it's offered to you automatically, and you'll have {settings.offerHours} hours to accept.
          {onWaitlist.priority === "medical" && " Medical requests are offered first."}
        </Alert>
      )}

      {/* Block tabs */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div role="tablist" aria-label="Blocks" className="inline-flex flex-wrap gap-1 rounded-xl bg-muted p-1">
          {eligibleBlocks.map((b) => {
            const ids = new Set(rooms.filter((r) => r.blockId === b.id).map((r) => r.id));
            const free = beds.filter((x) => x.status === "free" && ids.has(x.roomId)).length;
            const active = b.id === activeBlockId;
            return (
              <button
                key={b.id}
                role="tab"
                aria-selected={active}
                onClick={() => setBlockId(b.id)}
                className={cn(
                  "flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-[background-color,color,box-shadow] duration-200",
                  active ? "bg-card text-foreground shadow-card" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {b.name}
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold tnum", active ? (free ? "bg-success-soft text-success" : "bg-muted text-muted-foreground") : "bg-background/70 text-muted-foreground")}>
                  {free} free
                </span>
              </button>
            );
          })}
        </div>
        {hiddenBlocks > 0 && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Info className="size-3.5" aria-hidden /> {plural(hiddenBlocks, "block")} hidden: {student.gender === "M" ? "girls'" : "boys'"} blocks.
          </p>
        )}
      </div>

      {/* Filters */}
      <Card className="flex flex-wrap items-end gap-x-6 gap-y-4 p-5">
        <Field label="Room type">
          <Segmented<TypeFilter>
            label="Room type"
            value={type}
            onChange={setType}
            options={[
              { value: "any", label: "Any" },
              { value: "single", label: "Single" },
              { value: "double", label: "Double" },
              { value: "triple", label: "Triple" },
            ]}
          />
        </Field>
        <Field label="Max rent a month (₹)" htmlFor="maxrent">
          <Input id="maxrent" inputMode="numeric" placeholder="Any" className="w-32 tnum" value={maxRent} onChange={(e) => setMaxRent(e.target.value.replace(/\D/g, ""))} />
        </Field>
        <Field label="Sort">
          <Segmented<Sort> label="Sort" value={sort} onChange={setSort} options={[{ value: "match", label: "Best match first" }, { value: "number", label: "Room number" }]} />
        </Field>
        <div className="pb-1.5">
          <Checkbox label="AC rooms only" checked={acOnly} onChange={setAcOnly} />
        </div>
      </Card>

      {/* Legend + forecast */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3" aria-label="Legend">
          <span className="inline-flex items-center gap-1.5"><span className="inline-flex size-5 items-center justify-center rounded border border-primary text-primary"><BedDouble className="size-3" aria-hidden /></span> Free</span>
          <span className="inline-flex items-center gap-1.5"><span className="inline-flex size-5 items-center justify-center rounded bg-primary text-primary-foreground"><Check className="size-3" aria-hidden /></span> Your hold</span>
          <span className="inline-flex items-center gap-1.5"><span className="inline-flex size-5 items-center justify-center rounded bg-warning-soft text-warning"><Lock className="size-3" aria-hidden /></span> Held by someone</span>
          <span className="inline-flex items-center gap-1.5"><span className="inline-flex size-5 items-center justify-center rounded bg-muted-2 text-muted-foreground"><User className="size-3" aria-hidden /></span> Taken</span>
          <span className="inline-flex items-center gap-1.5"><span className="inline-flex size-5 items-center justify-center rounded border border-dashed border-border-strong text-muted-foreground"><Wrench className="size-3" aria-hidden /></span> Under repair</span>
        </div>
        {vacating > 0 && (
          <p className="inline-flex items-center gap-1.5">
            <TrendingDown className="size-3.5" aria-hidden /> {plural(vacating, "bed")} in this block expected to free up in the next 30 days
          </p>
        )}
      </div>

      {/* Floor map */}
      {views.length === 0 ? (
        <Card>
          <Empty icon={<BedDouble />} title="No rooms match these filters" action={<Button variant="secondary" onClick={() => { setType("any"); setAcOnly(false); setMaxRent(""); }}>Clear filters</Button>} />
        </Card>
      ) : (
        <>
          {freeInBlock === 0 && (
            <Alert
              tone="warn"
              title={freeAnywhere ? "No free beds here with these filters" : "Every bed is taken right now"}
              action={!myBed && !onWaitlist ? <Button size="sm" variant="secondary" onClick={() => setWaitOpen(true)}>Join waitlist</Button> : undefined}
            >
              {freeAnywhere ? "Try another block or loosen the filters. " : ""}Join the waitlist and a matching bed is offered to you the moment one frees up.
            </Alert>
          )}
          {floors.map((f) => (
            <section key={f.floor} aria-labelledby={`floor-${f.floor}`}>
              <div className="mb-3 flex items-center gap-3">
                <h2 id={`floor-${f.floor}`} className="text-sm font-semibold">
                  Floor {f.floor}
                </h2>
                <span className="text-xs text-muted-foreground tnum">{plural(f.rooms.reduce((n, v) => n + v.free, 0), "free bed")}</span>
                <span className="h-px flex-1 bg-border" aria-hidden />
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {f.rooms.map((v) => (
                  <RoomCard
                    key={v.room.id}
                    view={v}
                    me={sid}
                    now={now}
                    selectedBedId={selectedBedId}
                    onSelect={(id) => {
                      setHoldError(null);
                      setSelectedBedId(id);
                    }}
                  />
                ))}
              </div>
            </section>
          ))}
        </>
      )}

      {/* Bed detail */}
      <Sheet
        open={Boolean(selectedBedId && selCtx?.room)}
        onOpenChange={(o) => !o && setSelectedBedId(null)}
        title={selCtx?.room ? `${selCtx.room.number} · bed ${selCtx.bed?.label}` : "Bed"}
        description={selCtx?.room ? `${selCtx.block?.name} · floor ${selCtx.room.floor} · ${TYPE_LABEL[selCtx.room.type]}${selCtx.room.ac ? " · AC" : ""}` : undefined}
      >
        {selCtx?.room && selCtx.bed && (
          <BedPanel
            room={selCtx.room}
            bed={selCtx.bed}
            view={selView}
            student={student}
            daysAway={daysAway}
            settings={settings}
            now={now}
            myHold={myHoldHere}
            hasBed={Boolean(myBed)}
            hasOtherBooking={Boolean(activeBooking && !myHoldHere)}
            note={note}
            setNote={setNote}
            error={holdError}
            onHold={onHold}
            onConfirm={onConfirm}
            onRelease={onRelease}
          />
        )}
      </Sheet>

      <WaitlistDialog open={waitOpen} onOpenChange={setWaitOpen} studentId={sid} blocks={eligibleBlocks} defaultBlockId={activeBlockId} />
    </div>
  );
}

function RoomCard({ view, me, now, selectedBedId, onSelect }: { view: RoomView; me: string; now: number; selectedBedId: string | null; onSelect: (bedId: string) => void }) {
  const { room, beds, compat, occupants } = view;
  const label = compat ? compatibilityLabel(compat.score) : null;
  const open = view.free > 0 || beds.some((b) => b.status === "held" && b.studentId === me);
  const ringTone = compat ? (compatTone(compat.score) === "good" ? "good" : compatTone(compat.score) === "info" ? "info" : "warn") : "info";
  return (
    <Card className={cn("flex flex-col p-4 transition-[transform,box-shadow,border-color] duration-200", open ? "hover:-translate-y-0.5 hover:border-border-strong hover:shadow-lift motion-reduce:transform-none" : "bg-muted/40 shadow-none")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[17px] font-semibold tracking-[-0.01em] tnum">{room.number}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            {TYPE_LABEL[room.type]}
            {room.ac && (
              <span className="inline-flex items-center gap-0.5">
                · <Snowflake className="size-3" aria-hidden /> AC
              </span>
            )}
            {room.attachedBath && <span>· own bath</span>}
            {room.balcony && <span>· balcony</span>}
          </p>
        </div>
        {compat && label ? <ScoreRing score={compat.score} tone={ringTone} /> : null}
      </div>
      <div className="mt-3.5 flex flex-wrap gap-1.5">
        {beds.map((b) => (
          <BedChip key={b.id} bed={b} me={me} now={now} selected={selectedBedId === b.id} onSelect={() => onSelect(b.id)} />
        ))}
      </div>
      <div className="mt-auto flex items-end justify-between gap-2 pt-3.5">
        <div className="min-w-0">
          {compat && label ? (
            <Badge tone={compatTone(compat.score)} icon={<Sparkles className="size-3" aria-hidden />}>
              {label.label}
            </Badge>
          ) : occupants.length === 0 && beds.some((b) => b.status === "free") ? (
            <Badge tone="neutral">Empty room</Badge>
          ) : (
            <span className="text-xs text-muted-foreground">Full</span>
          )}
        </div>
        <p className="text-right text-[15px] font-semibold tnum">
          {money(room.rent)}
          <span className="text-xs font-normal text-muted-foreground"> /mo</span>
        </p>
      </div>
    </Card>
  );
}

function BedChip({ bed, me, now, selected, onSelect }: { bed: Bed; me: string; now: number; selected: boolean; onSelect: () => void }) {
  const mine = bed.status === "held" && bed.studentId === me;
  const base = "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-[background-color,border-color,color,transform,box-shadow] duration-150";
  if (bed.status === "free" || mine)
    return (
      <button
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Bed ${bed.label}, ${mine ? "held by you" : "free"}`}
        className={cn(
          base,
          "active:scale-[0.96]",
          mine ? "bg-primary text-primary-foreground shadow-[inset_0_1px_0_oklch(1_0_0/0.16)]" : "border border-primary/35 bg-primary-soft/50 text-primary hover:border-primary hover:bg-primary-soft",
          selected && !mine && "border-primary bg-primary-soft ring-[3px] ring-primary/20",
        )}
      >
        {mine ? <Check className="size-3.5" aria-hidden /> : <BedDouble className="size-3.5" aria-hidden />}
        Bed {bed.label}
        {mine && bed.heldUntil && <span className="tnum">· {duration(Math.max(0, bed.heldUntil - now))}</span>}
      </button>
    );
  if (bed.status === "held")
    return (
      <span className={cn(base, "bg-warning-soft text-warning")} title="Someone is confirming this bed right now">
        <Lock className="size-3.5" aria-hidden /> Bed {bed.label} · held
      </span>
    );
  if (bed.status === "blocked")
    return (
      <span className={cn(base, "border border-dashed border-border-strong text-muted-foreground")} title={bed.blockedReason}>
        <Wrench className="size-3.5" aria-hidden /> Bed {bed.label} · repair
      </span>
    );
  return (
    <span className={cn(base, "bg-muted text-faint")}>
      <User className="size-3.5" aria-hidden /> Bed {bed.label} · taken
    </span>
  );
}

function BedPanel(props: {
  room: Room;
  bed: Bed;
  view?: RoomView;
  student: Student;
  daysAway: number;
  settings: ReturnType<typeof useDb.getState>["db"]["settings"];
  now: number;
  myHold?: { id: string; heldUntil?: number };
  hasBed: boolean;
  hasOtherBooking: boolean;
  note: string;
  setNote: (v: string) => void;
  error: string | null;
  onHold: () => void;
  onConfirm: () => void;
  onRelease: () => void;
}) {
  const { room, bed, view, student, daysAway, settings, now, myHold } = props;
  const cost = trueMonthlyCost(room, settings, daysAway);
  const compat = view?.compat;
  const conflicts = (view?.occupants ?? []).map((o) => noteConflict(student.habits.note, o.habits.note)).filter(Boolean) as string[];
  const left = myHold?.heldUntil ? myHold.heldUntil - now : 0;
  const canHold = bed.status === "free" && !props.hasBed && !props.hasOtherBooking;

  return (
    <>
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <section>
          <h3 className="mb-2 text-sm font-semibold">What you'd pay each month</h3>
          <Kv k="Rent" v={money(cost.rent)} />
          <Kv k="Mess" v={money(cost.mess)} />
          {cost.rebate > 0 && (
            <Kv
              k={<span>Usual mess rebate <span className="text-xs">({daysAway} days away a month)</span></span>}
              v={<span className="text-success">−{money(cost.rebate)}</span>}
            />
          )}
          <div className="mt-1 border-t border-border pt-1">
            <Kv k={<span className="font-medium text-foreground">Expected total</span>} v={money(cost.total)} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            The rebate estimate uses your own leave history. Rebates are paid from actual gate scans when you're away {settings.rebateMinDays}+ days.
          </p>
        </section>

        <section className="mt-5">
          <h3 className="mb-2 text-sm font-semibold">Who you'd live with</h3>
          {view && view.occupants.length > 0 && compat ? (
            <>
              <div className="flex items-center gap-2">
                <Badge tone={compatTone(compat.score)} icon={<Sparkles className="size-3" aria-hidden />}>
                  <span className="tnum">{compat.score}</span>% · {compatibilityLabel(compat.score).label}
                </Badge>
              </div>
              <ul className="mt-2 flex flex-col gap-1 text-sm">
                {compat.matches.map((m) => (
                  <li key={m} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />{m}</li>
                ))}
                {[...compat.clashes, ...conflicts].map((c) => (
                  <li key={c} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />{c}</li>
                ))}
              </ul>
              <ul className="mt-3 flex flex-col gap-2">
                {view.occupants.map((o, i) => (
                  <li key={o.id} className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-[13px]">
                    <span className="font-medium">Roommate {i + 1}:</span> {habitSummary(o.habits)}
                    {o.habits.note && <span className="block text-muted-foreground">"{o.habits.note}"</span>}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted-foreground">Names stay private until the booking is confirmed.</p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Nobody lives here yet. You'd be the first.</p>
          )}
        </section>

        <section className="mt-5">
          <h3 className="mb-2 text-sm font-semibold">Room</h3>
          <Kv k="Type" v={TYPE_LABEL[room.type]} />
          <Kv k="Air conditioning" v={room.ac ? "Yes" : "No"} />
          <Kv k="Bathroom" v={room.attachedBath ? "Attached" : "Shared on floor"} />
          <Kv k="Balcony" v={room.balcony ? "Yes" : "No"} />
        </section>

        {myHold && (
          <section className="mt-5">
            <Field label="Note for the warden (optional)" htmlFor="booking-note">
              <Textarea id="booking-note" value={props.note} onChange={(e) => props.setNote(e.target.value)} placeholder="Anything they should know, like a medical need" className="min-h-20" />
            </Field>
          </section>
        )}
        {props.error && <p className="mt-4 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{props.error}</p>}
      </div>

      <div className="border-t border-border px-5 py-4">
        {myHold ? (
          left > 0 ? (
            <>
              <p className="mb-3 flex items-center gap-2 text-sm" aria-live="polite">
                <Clock className="size-4 text-warning" aria-hidden />
                Held for you · <span className="font-semibold tnum">{duration(left)}</span> left
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={props.onRelease}>Release</Button>
                <Button onClick={props.onConfirm}>Confirm booking</Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">The hold ran out. Pick the bed again if it's still free.</p>
          )
        ) : canHold ? (
          <>
            <Button className="w-full" size="lg" onClick={props.onHold}>
              Hold this bed for {settings.holdMinutes} min
            </Button>
            <p className="mt-2 text-xs text-muted-foreground">Nobody else can take it while you decide.</p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {bed.status !== "free"
              ? "This bed isn't available."
              : props.hasBed
                ? "You already have a bed. Use a room swap to move."
                : "You already have a booking in progress. Finish or cancel it first."}
          </p>
        )}
      </div>
    </>
  );
}

function WaitlistDialog({ open, onOpenChange, studentId, blocks, defaultBlockId }: { open: boolean; onOpenChange: (v: boolean) => void; studentId: string; blocks: { id: string; name: string }[]; defaultBlockId: string }) {
  const joinWaitlist = useDb((s) => s.joinWaitlist);
  const offerHours = useDb((s) => s.db.settings.offerHours);
  const [blockId, setBlockId] = useState<string>("");
  const [roomType, setRoomType] = useState<"" | RoomType>("");
  const [acOnly, setAcOnly] = useState(false);
  const [maxRent, setMaxRent] = useState("");
  const [medical, setMedical] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    if (medical && !reason.trim()) {
      setError("Add a short reason for the medical priority.");
      return;
    }
    const r = joinWaitlist({
      studentId,
      blockId: blockId === "any" ? undefined : blockId || defaultBlockId || undefined,
      roomType: roomType || undefined,
      acOnly: acOnly || undefined,
      maxRent: maxRent ? Number(maxRent) * 100 : undefined,
      priority: medical ? "medical" : "normal",
      reason: medical ? reason.trim() : undefined,
    });
    if (r.ok) {
      toast.success("You're on the waitlist", { description: "We'll offer you a matching bed as soon as one frees up." });
      onOpenChange(false);
    } else setError(r.error);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Join the waitlist"
      description={`When a bed that fits frees up, it's offered to you automatically. You'll have ${offerHours} hours to accept.`}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit}>Join waitlist</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Block" htmlFor="wl-block">
          <Select id="wl-block" value={blockId || defaultBlockId} onChange={(e) => setBlockId(e.target.value)}>
            <option value="any">Any block</option>
            {blocks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        </Field>
        <Field label="Room type" htmlFor="wl-type">
          <Select id="wl-type" value={roomType} onChange={(e) => setRoomType(e.target.value as "" | RoomType)}>
            <option value="">Any</option>
            <option value="single">Single</option>
            <option value="double">Double</option>
            <option value="triple">Triple</option>
          </Select>
        </Field>
        <Field label="Max rent a month (₹)" htmlFor="wl-rent" hint="Leave empty for any">
          <Input id="wl-rent" inputMode="numeric" className="tnum" value={maxRent} onChange={(e) => setMaxRent(e.target.value.replace(/\D/g, ""))} />
        </Field>
        <div className="flex items-end pb-2">
          <Checkbox label="AC rooms only" checked={acOnly} onChange={setAcOnly} />
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-3">
        <Checkbox label="I have a medical or accessibility need" description="Medical requests are offered beds first. The warden can see the reason." checked={medical} onChange={setMedical} />
        {medical && (
          <Field label="Reason" htmlFor="wl-reason">
            <Input id="wl-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: asthma, needs an AC room" />
          </Field>
        )}
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
