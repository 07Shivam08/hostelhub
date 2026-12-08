import { ArrowRight, BedDouble, ClipboardList, ListOrdered, Repeat2, Snowflake, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useDb } from "@/lib/store";
import { compatibilityLabel, waitlistOrder } from "@/lib/rules";
import { cn, duration, fmtDate, money, plural, relTime } from "@/lib/format";
import { Badge, Button, Card, Dialog, Empty, Field, Input, Meter, PageHeader, Segmented, TabPanel, Tabs, Textarea, useNow } from "@/components/ui";
import { useWardenScope } from "./Today";
import { PAGE_CLS, StatTile } from "./bits";
import type { Bed, Booking, SwapProposal } from "@/lib/types";

type Tab = "requests" | "waitlist" | "swaps" | "occupancy";

export function WardenRooms() {
  const scope = useWardenScope();
  const now = useNow(30_000);
  const bookings = useDb((s) => s.db.bookings);
  const waitlist = useDb((s) => s.db.waitlist);
  const proposals = useDb((s) => s.db.swapProposals);
  const [tab, setTab] = useState<Tab>("requests");

  const pending = useMemo(() => bookings.filter((b) => b.status === "pending" && scope.inScopeBed(b.bedId)).sort((a, b) => a.createdAt - b.createdAt), [bookings, scope]);
  const offers = useMemo(() => bookings.filter((b) => b.status === "offered" && scope.inScopeBed(b.bedId)), [bookings, scope]);
  const queue = useMemo(() => waitlist.filter((w) => w.status === "waiting" || w.status === "offered").sort(waitlistOrder), [waitlist]);
  const openSwaps = useMemo(
    () => proposals.filter((p) => (p.status === "proposed" || p.status === "ready") && p.legs.some((l) => scope.inScopeBed(l.fromBedId))).sort((a, b) => (a.status === "ready" ? -1 : 1) - (b.status === "ready" ? -1 : 1)),
    [proposals, scope],
  );
  const pastSwaps = useMemo(() => proposals.filter((p) => p.status === "approved").slice(0, 10), [proposals]);
  const beds = useDb((s) => s.db.beds);
  const scopedBeds = beds.filter((b) => scope.inScopeBed(b.id));
  const occupied = scopedBeds.filter((b) => b.status === "occupied").length;
  const free = scopedBeds.filter((b) => b.status === "free").length;
  const readySwaps = openSwaps.filter((x) => x.status === "ready").length;

  return (
    <div className={PAGE_CLS}>
      <PageHeader title="Rooms" description="Booking requests, the waitlist, room swaps and who sleeps where." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile icon={<ClipboardList aria-hidden />} tone={pending.length ? "warn" : "primary"} label="Booking requests" value={pending.length} hint={pending.length ? "Oldest first below" : "Nothing to approve"} hintTone={pending.length ? "warn" : undefined} />
        <StatTile icon={<ListOrdered aria-hidden />} tone="ai" label="On the waitlist" value={queue.length} hint={offers.length ? `${plural(offers.length, "offer")} open` : "No open offers"} />
        <StatTile icon={<Repeat2 aria-hidden />} label="Swaps ready" value={readySwaps} hint={openSwaps.length > readySwaps ? `${openSwaps.length - readySwaps} still waiting for students` : "Approve when everyone agrees"} />
        <StatTile
          icon={<BedDouble aria-hidden />}
          tone="good"
          label="Occupied"
          value={scopedBeds.length ? `${Math.round((occupied / scopedBeds.length) * 100)}%` : "0%"}
          hint={`${occupied} of ${scopedBeds.length} beds · ${free} free`}
        />
      </div>
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as Tab)}
        tabs={[
          { value: "requests", label: <>Booking requests <Count n={pending.length} /></> },
          { value: "waitlist", label: <>Waitlist <Count n={queue.length} /></> },
          { value: "swaps", label: <>Swaps <Count n={openSwaps.filter((s) => s.status === "ready").length} /></> },
          { value: "occupancy", label: "Occupancy" },
        ]}
      >
        <TabPanel value="requests" className="flex flex-col gap-6">
          <Requests pending={pending} now={now} />
          {offers.length > 0 && (
            <section aria-labelledby="offers-h">
              <h2 id="offers-h" className="mb-2 text-base font-semibold">Waitlist offers waiting for students</h2>
              <Card>
                <ul className="divide-y divide-border">
                  {offers.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                      <span>
                        <span className="font-medium">{scope.studentName(b.studentId)}</span>
                        <span className="text-muted-foreground"> · offered {scope.bedLabel(b.bedId)}</span>
                      </span>
                      <Badge tone="warn">{b.offerExpiresAt ? `${duration(b.offerExpiresAt - now)} left to accept` : "Waiting"}</Badge>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          )}
        </TabPanel>

        <TabPanel value="waitlist">
          <Card>
            {queue.length === 0 ? (
              <Empty icon={<Users />} title="Nobody is waiting">Students who can't find a suitable bed can join the waitlist. Freed beds are offered to them automatically.</Empty>
            ) : (
              <ol className="divide-y divide-border">
                {queue.map((w, i) => {
                  const st = scope.studentById.get(w.studentId);
                  const wants = [
                    w.blockId ? scope.blockById.get(w.blockId)?.name : "Any block",
                    w.roomType ? `${w.roomType} room` : "any room type",
                    w.acOnly ? "AC only" : null,
                    w.maxRent ? `up to ${money(w.maxRent)}` : null,
                  ].filter(Boolean);
                  return (
                    <li key={w.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                      <span className="mt-0.5 w-6 shrink-0 text-sm font-semibold text-muted-foreground tnum">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 font-medium">
                          {st?.name}
                          {w.priority === "medical" && <Badge tone="bad">Medical priority</Badge>}
                          {w.status === "offered" && <Badge tone="info">Offer sent</Badge>}
                        </p>
                        <p className="text-[13px] text-secondary-foreground">Wants: {wants.join(", ")}</p>
                        {w.reason && <p className="text-[13px] text-muted-foreground">{w.reason}</p>}
                      </div>
                      <span className="text-xs text-muted-foreground">Waiting {duration(now - w.createdAt)}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </Card>
          <p className="mt-2 text-xs text-muted-foreground">Order: medical needs first, then whoever joined first. When a matching bed frees up it's offered automatically for 48 hours.</p>
        </TabPanel>

        <TabPanel value="swaps" className="flex flex-col gap-6">
          {openSwaps.length === 0 ? (
            <Card>
              <Empty icon={<Repeat2 />} title="No swaps to review">
                When students' swap wishes form a loop (A wants B's room, B wants C's, C wants A's), the swap shows up here.
              </Empty>
            </Card>
          ) : (
            openSwaps.map((p) => <SwapCard key={p.id} p={p} />)
          )}
          {pastSwaps.length > 0 && (
            <section>
              <h2 className="mb-2 text-base font-semibold">Approved swaps</h2>
              <Card>
                <ul className="divide-y divide-border text-sm">
                  {pastSwaps.map((p) => (
                    <li key={p.id} className="px-4 py-2.5 text-secondary-foreground">
                      {p.legs.map((l) => scope.studentName(l.studentId)).join(", ")} · {fmtDate(p.createdAt)}
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          )}
        </TabPanel>

        <TabPanel value="occupancy">
          <Occupancy />
        </TabPanel>
      </Tabs>
    </div>
  );
}

function Count({ n }: { n: number }) {
  if (!n) return null;
  return <span className="rounded-full bg-muted px-1.5 text-xs text-muted-foreground tnum">{n}</span>;
}

function Requests({ pending, now }: { pending: Booking[]; now: number }) {
  const scope = useWardenScope();
  const approveBooking = useDb((s) => s.approveBooking);
  const [rejecting, setRejecting] = useState<Booking | null>(null);
  if (pending.length === 0)
    return (
      <Card>
        <Empty icon={<BedDouble />} title="No booking requests">When a student holds a bed and confirms it, the request lands here.</Empty>
      </Card>
    );
  return (
    <Card>
      <ul className="divide-y divide-border">
        {pending.map((b) => {
          const st = scope.studentById.get(b.studentId);
          const bed = scope.bedById.get(b.bedId);
          const room = bed && scope.roomById.get(bed.roomId);
          const match = b.matchScore !== undefined ? compatibilityLabel(b.matchScore) : null;
          return (
            <li key={b.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="font-medium">{st?.name}</p>
                <p className="text-[13px] text-muted-foreground">
                  Year {st?.year} · {st?.course} · asked {relTime(b.createdAt, now)}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="font-medium">{scope.bedLabel(b.bedId)}</span>
                  {room && <span className="text-muted-foreground">{room.type}{room.ac ? ", AC" : ""} · {money(room.rent)}/month</span>}
                  {match ? (
                    <Badge tone={match.tone === "good" ? "good" : match.tone === "ok" ? "info" : "warn"}>
                      {b.matchScore}% · {match.label}
                    </Badge>
                  ) : (
                    <Badge>Empty room</Badge>
                  )}
                </p>
                {b.note && <p className="mt-1 text-[13px] text-secondary-foreground">"{b.note}"</p>}
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setRejecting(b)}>
                  Reject
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    const r = approveBooking(b.id);
                    if (r.ok) toast.success(`${st?.name} gets ${scope.bedLabel(b.bedId)}. First bill is prorated.`);
                    else toast.error(r.error);
                  }}
                >
                  Approve
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {rejecting && <ReasonDialog title={`Reject ${scope.studentName(rejecting.studentId)}'s booking`} hint="The student sees this. The bed goes back to the pool." action="Reject" onClose={() => setRejecting(null)} onSubmit={(reason) => useDb.getState().rejectBooking(rejecting.id, reason)} />}
    </Card>
  );
}

function SwapCard({ p }: { p: SwapProposal }) {
  const scope = useWardenScope();
  const approveSwap = useDb((s) => s.approveSwap);
  const [rejecting, setRejecting] = useState(false);
  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge tone="info" icon={<Repeat2 className="size-3.5" aria-hidden />}>
          {p.legs.length}-way swap
        </Badge>
        <Badge tone={p.status === "ready" ? "good" : "warn"}>
          {p.acceptedBy.length} of {p.legs.length} agreed
        </Badge>
        <span className="text-xs text-muted-foreground">Matched {relTime(p.createdAt)}</span>
      </div>
      <ul className="flex flex-col gap-2">
        {p.legs.map((l) => (
          <li key={l.studentId} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-36 font-medium">{scope.studentName(l.studentId)}</span>
            <span className="tnum text-muted-foreground">{scope.bedLabel(l.fromBedId)}</span>
            <ArrowRight className="size-4 text-faint" aria-hidden />
            <span className="font-medium tnum">{scope.bedLabel(l.toBedId)}</span>
            {!p.acceptedBy.includes(l.studentId) && <Badge>Hasn't answered</Badge>}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {p.status !== "ready" && <span className="mr-auto text-xs text-muted-foreground">You can approve once everyone agrees.</span>}
        <Button size="sm" variant="secondary" onClick={() => setRejecting(true)}>
          Reject
        </Button>
        <Button
          size="sm"
          disabled={p.status !== "ready"}
          onClick={() => {
            const r = approveSwap(p.id);
            if (r.ok) toast.success(`Swap approved. ${plural(p.legs.length, "student")} told to collect new keys.`);
            else toast.error(r.error);
          }}
        >
          Approve swap
        </Button>
      </div>
      {rejecting && <ReasonDialog title="Reject this swap" hint="Everyone in the swap sees this reason." action="Reject" onClose={() => setRejecting(false)} onSubmit={(reason) => useDb.getState().rejectSwap(p.id, reason)} />}
    </Card>
  );
}

/** Small dialog that asks for a reason and shows the store's error inline. */
function ReasonDialog({ title, hint, action, onClose, onSubmit, danger = true }: { title: string; hint: string; action: string; onClose: () => void; onSubmit: (reason: string) => { ok: boolean; error?: string }; danger?: boolean }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            disabled={!reason.trim()}
            onClick={() => {
              const r = onSubmit(reason.trim());
              if (!r.ok) return setError(r.error ?? "That didn't work.");
              toast.success("Done");
              onClose();
            }}
          >
            {action}
          </Button>
        </>
      }
    >
      <Field label="Reason" htmlFor="reason-input" hint={hint} error={error ?? undefined}>
        <Textarea id="reason-input" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
      </Field>
    </Dialog>
  );
}

function Occupancy() {
  const scope = useWardenScope();
  const rooms = useDb((s) => s.db.rooms);
  const beds = useDb((s) => s.db.beds);
  const [blockId, setBlockId] = useState(scope.scopedBlocks[0]?.id ?? "");
  const [active, setActive] = useState<Bed | null>(null);
  const block = scope.blockById.get(blockId) ?? scope.scopedBlocks[0];

  const floors = useMemo(() => {
    if (!block) return [];
    const out: { floor: number; rooms: { room: (typeof rooms)[number]; beds: Bed[] }[] }[] = [];
    for (let f = 1; f <= block.floors; f++) {
      out.push({
        floor: f,
        rooms: rooms
          .filter((r) => r.blockId === block.id && r.floor === f)
          .sort((a, b) => a.number.localeCompare(b.number))
          .map((room) => ({ room, beds: beds.filter((b) => b.roomId === room.id) })),
      });
    }
    return out;
  }, [block, rooms, beds]);

  if (!block)
    return (
      <Empty icon={<BedDouble />} title="No rooms yet">
        {scope.isWarden ? "The hostel manager adds blocks and rooms in Rooms and pricing. The floor map appears here once they exist." : "Add blocks and rooms in Rooms and pricing. The floor map appears here once they exist."}
      </Empty>
    );
  const all = floors.flatMap((f) => f.rooms.flatMap((r) => r.beds));
  const occ = all.filter((b) => b.status === "occupied").length;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        {scope.scopedBlocks.length > 1 && (
          <Segmented label="Block" value={block.id} onChange={setBlockId} options={scope.scopedBlocks.map((b) => ({ value: b.id, label: `${b.code} · ${b.name}` }))} />
        )}
        <p className="text-sm text-muted-foreground">
          <span className="font-semibold text-foreground tnum">{occ}</span> of <span className="tnum">{all.length}</span> beds occupied · {block.gender === "F" ? "Girls" : "Boys"}
        </p>
        <div className="ml-auto flex flex-wrap gap-3 text-xs text-muted-foreground">
          <Legend cls="bg-primary-soft text-primary" label="Occupied" />
          <Legend cls="bg-success-soft text-success" label="Free" />
          <Legend cls="bg-warning-soft text-warning" label="Held" />
          <Legend cls="bg-danger-soft text-danger" label="Blocked" />
        </div>
      </div>
      <div className="flex flex-col gap-4">
        {[...floors].reverse().map((f) => {
          const fb = f.rooms.flatMap((r) => r.beds);
          const fo = fb.filter((b) => b.status === "occupied").length;
          return (
            <Card key={f.floor} className="p-4">
              <div className="mb-3 flex items-center gap-3">
                <h3 className="text-sm font-semibold">Floor {f.floor}</h3>
                <div className="w-32">
                  <Meter value={fb.length ? (fo / fb.length) * 100 : 0} label={`Floor ${f.floor} occupancy`} />
                </div>
                <span className="text-xs text-muted-foreground tnum">
                  {fo}/{fb.length}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {f.rooms.map(({ room, beds: rb }) => (
                  <div key={room.id} className="rounded-md border border-border p-2">
                    <p className="flex items-center gap-1 text-[13px] font-semibold">
                      {room.number}
                      {room.ac && <Snowflake className="size-3 text-primary" aria-label="AC" />}
                    </p>
                    <p className="mb-1.5 text-[11px] text-muted-foreground">{room.type}</p>
                    <div className="flex flex-col gap-1">
                      {rb.map((b) => (
                        <BedChip key={b.id} bed={b} onClick={() => setActive(b)} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          );
        })}
      </div>
      {active && <BedDialog bed={active} onClose={() => setActive(null)} />}
    </>
  );
}

function Legend({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-3 rounded-sm", cls)} aria-hidden />
      {label}
    </span>
  );
}

function BedChip({ bed, onClick }: { bed: Bed; onClick: () => void }) {
  const scope = useWardenScope();
  const tone = { occupied: "bg-primary-soft text-primary", free: "bg-success-soft text-success", held: "bg-warning-soft text-warning", blocked: "bg-danger-soft text-danger" }[bed.status];
  const who = bed.studentId ? scope.studentName(bed.studentId) : bed.status === "blocked" ? "Blocked" : bed.status === "free" ? "Free" : "Held";
  return (
    <button onClick={onClick} title={bed.blockedReason ?? who} className={cn("flex h-7 items-center gap-1.5 rounded px-1.5 text-left text-[11px] font-medium", tone)}>
      <span className="font-semibold">{bed.label}</span>
      <span className="truncate">{bed.status === "occupied" || bed.status === "held" ? who.split(" ")[0] : who}</span>
    </button>
  );
}

function BedDialog({ bed, onClose }: { bed: Bed; onClose: () => void }) {
  const scope = useWardenScope();
  const setBedBlocked = useDb((s) => s.setBedBlocked);
  const vacateBed = useDb((s) => s.vacateBed);
  const live = useDb((s) => s.db.beds.find((b) => b.id === bed.id)) ?? bed;
  const [reason, setReason] = useState("");
  const [confirmVacate, setConfirmVacate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const st = live.studentId ? scope.studentById.get(live.studentId) : undefined;
  const label = scope.bedLabel(live.id);

  const run = (r: { ok: boolean; error?: string }, msg: string) => {
    if (!r.ok) return setError(r.error ?? "That didn't work.");
    toast.success(msg);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Bed ${label}`} description={live.status === "occupied" ? "Occupied" : live.status === "free" ? "Free" : live.status === "held" ? "Held for a booking" : "Blocked"}>
      {live.status === "occupied" && st && (
        <div className="flex flex-col gap-3">
          <div className="text-sm">
            <p className="font-medium">{st.name}</p>
            <p className="text-muted-foreground">
              {st.roll} · Year {st.year} · {st.course}
            </p>
            {live.vacatesOn && <p className="text-muted-foreground">Expected to move out {fmtDate(live.vacatesOn)}</p>}
          </div>
          {!confirmVacate ? (
            <Button variant="danger" className="w-fit" onClick={() => setConfirmVacate(true)}>
              Vacate this bed
            </Button>
          ) : (
            <div className="flex flex-col gap-2 rounded-md border border-border p-3">
              <Field label="Why is the student leaving?" htmlFor="vacate-r" error={error ?? undefined} hint="The bed is offered to the next student on the waitlist right away.">
                <Input id="vacate-r" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Course completed" autoFocus />
              </Field>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" size="sm" onClick={() => setConfirmVacate(false)}>
                  Cancel
                </Button>
                <Button variant="danger" size="sm" disabled={!reason.trim()} onClick={() => run(vacateBed(st.id, reason.trim()), `${st.name} moved out. Bed offered to the waitlist.`)}>
                  Confirm vacate
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      {live.status === "free" && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">Block this bed if it can't be used, for example during repairs. Blocked beds don't show to students.</p>
          <Field label="Reason" htmlFor="block-r" error={error ?? undefined}>
            <Input id="block-r" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Mattress being replaced" autoFocus />
          </Field>
          <Button variant="danger" className="w-fit" disabled={!reason.trim()} onClick={() => run(setBedBlocked(live.id, reason.trim()), `${label} blocked`)}>
            Block bed
          </Button>
        </div>
      )}
      {live.status === "blocked" && (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            <span className="text-muted-foreground">Reason: </span>
            {live.blockedReason}
          </p>
          {error && <p className="text-sm text-danger">{error}</p>}
          <Button className="w-fit" onClick={() => run(setBedBlocked(live.id, null), `${label} is available again`)}>
            Unblock bed
          </Button>
        </div>
      )}
      {live.status === "held" && (
        <p className="text-sm text-muted-foreground">
          {live.studentId ? `${scope.studentName(live.studentId)} has a booking in progress for this bed.` : "A booking is in progress."} Decide it under Booking requests.
        </p>
      )}
    </Dialog>
  );
}
