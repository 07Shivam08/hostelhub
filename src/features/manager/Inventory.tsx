import { zodResolver } from "@hookform/resolvers/zod";
import { Building2, Check, ClipboardCopy, FileUp, Layers, Pencil, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import { useDb } from "@/lib/store";
import { cn, money, plural } from "@/lib/format";
import type { Bed, Block, Gender, RoomType } from "@/lib/types";
import { Badge, Button, Card, Checkbox, Dialog, Empty, Field, Input, PageHeader, Segmented, Select, Textarea, Tip } from "@/components/ui";
import { PAGE_CLS } from "@/features/warden/bits";

const TYPE_LABEL: Record<RoomType, string> = { single: "Single", double: "Double", triple: "Triple" };

const bedTone: Record<Bed["status"], string> = {
  free: "bg-success-soft text-success ring-success/30",
  held: "bg-warning-soft text-warning ring-warning/30",
  occupied: "bg-primary-soft text-primary ring-primary/30",
  blocked: "bg-muted text-muted-foreground ring-border-strong",
};
const bedWord: Record<Bed["status"], string> = { free: "free", held: "on hold", occupied: "occupied", blocked: "blocked" };

export function ManagerInventory() {
  const blocks = useDb((s) => s.db.blocks);
  const rooms = useDb((s) => s.db.rooms);
  const beds = useDb((s) => s.db.beds);
  const [params, setParams] = useSearchParams();
  const addOpen = params.get("new") === "1";
  const setAddOpen = (v: boolean) => {
    const p = new URLSearchParams(params);
    if (v) p.set("new", "1");
    else p.delete("new");
    setParams(p, { replace: true });
  };
  const [importOpen, setImportOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);

  const [blockF, setBlockF] = useState("all");
  const [typeF, setTypeF] = useState("all");
  const [acF, setAcF] = useState("all");
  const [q, setQ] = useState("");

  const bedsByRoom = useMemo(() => {
    const m = new Map<string, Bed[]>();
    beds.forEach((b) => m.set(b.roomId, [...(m.get(b.roomId) ?? []), b]));
    return m;
  }, [beds]);

  const blockStats = useMemo(
    () =>
      blocks.map((b) => {
        const rs = rooms.filter((r) => r.blockId === b.id);
        const bs = rs.flatMap((r) => bedsByRoom.get(r.id) ?? []);
        const count = (st: Bed["status"]) => bs.filter((x) => x.status === st).length;
        return { block: b, rooms: rs.length, beds: bs.length, free: count("free"), held: count("held"), occupied: count("occupied"), blocked: count("blocked") };
      }),
    [blocks, rooms, bedsByRoom],
  );

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rooms
      .filter((r) => (blockF === "all" || r.blockId === blockF) && (typeF === "all" || r.type === typeF) && (acF === "all" || (acF === "ac" ? r.ac : !r.ac)))
      .filter((r) => !needle || r.number.toLowerCase().includes(needle))
      .sort((a, b) => a.number.localeCompare(b.number, "en", { numeric: true }));
  }, [rooms, blockF, typeF, acF, q]);

  return (
    <div className={PAGE_CLS}>
      <PageHeader
        title="Rooms and pricing"
        description="Set up blocks, rooms and beds, and set rent per bed. Students see changes in the booking map straight away."
        action={
          <>
            <Button variant="secondary" onClick={() => setBlockOpen(true)}>
              <Layers className="size-4" aria-hidden /> Add block
            </Button>
            {blocks.length > 0 && (
              <>
                <Button variant="secondary" onClick={() => setImportOpen(true)}>
                  <FileUp className="size-4" aria-hidden /> Import from Excel
                </Button>
                <Button onClick={() => setAddOpen(true)}>
                  <Plus className="size-4" aria-hidden /> Add room
                </Button>
              </>
            )}
          </>
        }
      />

      {blocks.length === 0 && (
        <Card>
          <Empty
            icon={<Building2 className="size-5" aria-hidden />}
            title="Add your first block"
            action={
              <Button onClick={() => setBlockOpen(true)}>
                <Layers className="size-4" aria-hidden /> Add block
              </Button>
            }
          >
            A block is a building or wing, for boys or girls. Give it floors and rooms per floor, and HostelHub creates the rooms and beds, numbered like A-101. You can add single rooms or paste a list from Excel afterwards.
          </Empty>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {blockStats.map((s) => {
          const pct = s.beds ? Math.round((s.occupied / s.beds) * 100) : 0;
          return (
            <Card key={s.block.id} className="p-5 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-lift motion-reduce:hover:translate-y-0">
              <div className="flex items-start gap-3">
                <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl text-[15px] font-bold", s.block.gender === "F" ? "bg-ai-soft text-ai" : "bg-primary-soft text-primary")}>{s.block.code}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{s.block.name}</p>
                  <p className="text-[13px] text-muted-foreground">
                    {s.block.gender === "F" ? "Girls" : "Boys"} · {plural(s.block.floors, "floor")} · {plural(s.rooms, "room")}
                  </p>
                </div>
                <Building2 className="size-5 shrink-0 text-faint" aria-hidden />
              </div>
              <div className="mt-4 flex items-baseline justify-between gap-2">
                <p className="text-[26px] leading-none font-semibold tracking-[-0.02em] tnum">
                  {s.occupied}
                  <span className="text-sm font-normal text-muted-foreground"> / {s.beds} beds filled</span>
                </p>
                <span className="text-[13px] font-semibold text-muted-foreground tnum">{pct}%</span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted-2" aria-hidden>
                <div className="h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge tone="good">{s.free} free</Badge>
                <Badge tone="warn">{s.held} on hold</Badge>
                <Badge>{s.blocked} blocked</Badge>
              </div>
            </Card>
          );
        })}
      </div>

      {blocks.length > 0 && (
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
          <Field label="Search" htmlFor="room-q" className="w-44">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
              <Input id="room-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="A-204" className="pl-8" />
            </div>
          </Field>
          <Field label="Block" htmlFor="room-block" className="w-40">
            <Select id="room-block" value={blockF} onChange={(e) => setBlockF(e.target.value)}>
              <option value="all">All blocks</option>
              {blocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Type" htmlFor="room-type" className="w-32">
            <Select id="room-type" value={typeF} onChange={(e) => setTypeF(e.target.value)}>
              <option value="all">All types</option>
              <option value="single">Single</option>
              <option value="double">Double</option>
              <option value="triple">Triple</option>
            </Select>
          </Field>
          <Field label="AC" htmlFor="room-ac" className="w-28">
            <Select id="room-ac" value={acF} onChange={(e) => setAcF(e.target.value)}>
              <option value="all">Any</option>
              <option value="ac">AC</option>
              <option value="non">Non-AC</option>
            </Select>
          </Field>
          <p className="ml-auto text-[13px] text-muted-foreground tnum">{plural(filtered.length, "room")}</p>
        </div>

        {rooms.length === 0 ? (
          <Empty title="No rooms yet" action={<Button size="sm" onClick={() => setAddOpen(true)}><Plus className="size-4" aria-hidden /> Add room</Button>}>
            Add rooms one at a time, or paste your room list from Excel.
          </Empty>
        ) : filtered.length === 0 ? (
          <Empty title="No rooms match" action={<Button variant="secondary" size="sm" onClick={() => { setQ(""); setBlockF("all"); setTypeF("all"); setAcF("all"); }}>Clear filters</Button>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50 text-left text-[13px] text-muted-foreground">
                  <th scope="col" className="px-4 py-2.5 font-medium">Room</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Floor</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Type</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Features</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Rent per bed</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Beds</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Filled</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const rb = bedsByRoom.get(r.id) ?? [];
                  const filled = rb.filter((b) => b.status === "occupied").length;
                  return (
                    <tr key={r.id} className="h-11 border-b border-border last:border-0 hover:bg-muted/50">
                      <td className="px-4 font-medium">{r.number}</td>
                      <td className="px-3 text-right tnum">{r.floor}</td>
                      <td className="px-3">{TYPE_LABEL[r.type]}</td>
                      <td className="px-3 text-[13px] text-muted-foreground">
                        {[r.ac ? "AC" : "Non-AC", r.attachedBath && "Attached bath", r.balcony && "Balcony"].filter(Boolean).join(", ")}
                      </td>
                      <td className="px-3 text-right">
                        <RentCell roomId={r.id} rent={r.rent} />
                      </td>
                      <td className="px-3">
                        <div className="flex gap-1">
                          {rb.map((b) => (
                            <Tip key={b.id} content={b.blockedReason ? `Bed ${b.label}: blocked. ${b.blockedReason}` : `Bed ${b.label}: ${bedWord[b.status]}`}>
                              <span tabIndex={0} className={cn("inline-flex size-6 items-center justify-center rounded text-xs font-semibold ring-1", bedTone[b.status])}>
                                {b.label}
                                <span className="sr-only"> {bedWord[b.status]}</span>
                              </span>
                            </Tip>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 text-right tnum">
                        {filled}/{rb.length}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground">
          {(Object.keys(bedTone) as Bed["status"][]).map((s) => (
            <span key={s} className="inline-flex items-center gap-1.5">
              <span className={cn("size-3 rounded-sm ring-1", bedTone[s])} aria-hidden /> {bedWord[s][0].toUpperCase() + bedWord[s].slice(1)}
            </span>
          ))}
        </div>
      </Card>
      )}

      {blocks.length > 0 && <AddRoomDialog open={addOpen} onOpenChange={setAddOpen} blocks={blocks} />}
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
      <AddBlockDialog open={blockOpen} onOpenChange={setBlockOpen} blocks={blocks} />
    </div>
  );
}

function RentCell({ roomId, rent }: { roomId: string; rent: number }) {
  const updateRoomRent = useDb((s) => s.updateRoomRent);
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(String(rent / 100));
  if (!editing)
    return (
      <button
        onClick={() => {
          setVal(String(rent / 100));
          setEditing(true);
        }}
        className="group inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 font-medium tnum hover:bg-muted"
        aria-label={`Edit rent, now ${money(rent)}`}
      >
        {money(rent)}
        <Pencil className="size-3 text-faint group-hover:text-muted-foreground" aria-hidden />
      </button>
    );
  const save = () => {
    const n = Math.round(Number(val) * 100);
    if (!Number.isFinite(n) || n <= 0) {
      toast.error("Enter a rent above ₹0.");
      return;
    }
    if (n !== rent) {
      updateRoomRent(roomId, n);
      toast.success(`Rent set to ${money(n)}`);
    }
    setEditing(false);
  };
  return (
    <form
      className="inline-flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label className="sr-only" htmlFor={`rent-${roomId}`}>
        Rent in rupees
      </label>
      <Input id={`rent-${roomId}`} autoFocus inputMode="numeric" value={val} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditing(false)} className="h-8 w-24 text-right tnum" />
      <Button type="submit" size="sm" variant="secondary" aria-label="Save rent">
        <Check className="size-4" />
      </Button>
    </form>
  );
}

const roomSchema = z.object({
  blockId: z.string().min(1, "Pick a block"),
  floor: z.number({ error: "Enter a floor" }).int().min(1, "Floor 1 or above"),
  number: z.string().trim().min(1, "Enter a room number").max(6, "Keep it short, like 107"),
  type: z.enum(["single", "double", "triple"]),
  ac: z.boolean(),
  attachedBath: z.boolean(),
  balcony: z.boolean(),
  rent: z.number({ error: "Enter the rent" }).positive("Rent must be above ₹0"),
});
type RoomForm = z.infer<typeof roomSchema>;

function AddRoomDialog({ open, onOpenChange, blocks }: { open: boolean; onOpenChange: (v: boolean) => void; blocks: Block[] }) {
  const addRoom = useDb((s) => s.addRoom);
  const { register, handleSubmit, watch, setValue, reset, setError, formState } = useForm<RoomForm>({
    resolver: zodResolver(roomSchema),
    defaultValues: { blockId: blocks[0]?.id ?? "", floor: 1, number: "", type: "double", ac: false, attachedBath: false, balcony: false, rent: 4500 },
  });
  const v = watch();
  const block = blocks.find((b) => b.id === v.blockId);
  const errors = formState.errors;

  const submit = handleSubmit((data) => {
    const r = addRoom({ ...data, rent: Math.round(data.rent * 100) });
    if (!r.ok) {
      setError("number", { message: r.error });
      return;
    }
    const beds = data.type === "single" ? 1 : data.type === "double" ? 2 : 3;
    toast.success(`Room ${block?.code}-${data.number.replace(/^[A-Z]-?/i, "")} added with ${plural(beds, "bed")}`);
    reset({ ...data, number: "" });
    onOpenChange(false);
  });

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add a room"
      description="Beds are created from the room type. Any matching waitlist students are offered the new beds automatically."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit}>Add room</Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <Field label="Block" htmlFor="ar-block" error={errors.blockId?.message}>
          <Select id="ar-block" {...register("blockId")}>
            {blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name} ({b.gender === "F" ? "girls" : "boys"})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Floor" htmlFor="ar-floor" error={errors.floor?.message} hint={block ? `${block.name} has floors 1 to ${block.floors}` : undefined}>
          <Input id="ar-floor" type="number" min={1} {...register("floor", { valueAsNumber: true })} />
        </Field>
        <Field label="Room number" htmlFor="ar-number" error={errors.number?.message} hint={block ? `Saved as ${block.code}-${(v.number || "107").replace(/^[A-Z]-?/i, "")}` : undefined}>
          <Input id="ar-number" placeholder="107" {...register("number")} />
        </Field>
        <Field label="Type" htmlFor="ar-type">
          <Select
            id="ar-type"
            {...register("type", {
              onChange: (e) => {
                const t = e.target.value as RoomType;
                setValue("rent", t === "single" ? 6500 : t === "double" ? 4500 : 3500);
              },
            })}
          >
            <option value="single">Single · 1 bed</option>
            <option value="double">Double · 2 beds</option>
            <option value="triple">Triple · 3 beds</option>
          </Select>
        </Field>
        <Field label="Rent per bed per month (₹)" htmlFor="ar-rent" error={errors.rent?.message} className="sm:col-span-2">
          <Input id="ar-rent" type="number" min={1} step={50} {...register("rent", { valueAsNumber: true })} className="tnum" />
        </Field>
        <div className="flex flex-col gap-3 sm:col-span-2">
          <Checkbox label="Air conditioned" checked={v.ac} onChange={(x) => setValue("ac", x)} />
          <Checkbox label="Attached bathroom" checked={v.attachedBath} onChange={(x) => setValue("attachedBath", x)} />
          <Checkbox label="Balcony" checked={v.balcony} onChange={(x) => setValue("balcony", x)} />
        </div>
      </form>
    </Dialog>
  );
}

/* ---------------- Add block ---------------- */

const BEDS_PER: Record<RoomType, number> = { single: 1, double: 2, triple: 3 };

function nextCode(blocks: Block[]) {
  for (let i = 0; i < 26; i++) {
    const c = String.fromCharCode(65 + i);
    if (!blocks.some((b) => b.code === c)) return c;
  }
  return "";
}

function AddBlockDialog({ open, onOpenChange, blocks }: { open: boolean; onOpenChange: (v: boolean) => void; blocks: Block[] }) {
  const addBlock = useDb((s) => s.addBlock);
  const blank = () => {
    const code = nextCode(blocks);
    return { code, name: code ? `Block ${code}` : "", gender: "M" as Gender, floors: "3", roomsPerFloor: "8", type: "double" as RoomType, rent: "6000", ac: false, attachedBath: false };
  };
  const [f, setF] = useState(blank);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof ReturnType<typeof blank>>(k: K, v: ReturnType<typeof blank>[K]) => setF((x) => ({ ...x, [k]: v }));
  const floors = Number(f.floors);
  const per = Number(f.roomsPerFloor);
  const roomsCount = Number.isFinite(floors * per) ? Math.max(0, floors * per) : 0;
  const code = f.code.trim().toUpperCase();

  const close = (v: boolean) => {
    if (!v) {
      setError(null);
      setF(blank());
    }
    onOpenChange(v);
  };

  const submit = () => {
    const rent = Math.round(Number(f.rent) * 100);
    if (!Number.isInteger(floors) || floors < 1 || floors > 30) return setError("Floors must be a whole number from 1 to 30.");
    if (!Number.isInteger(per) || per < 0 || per > 60) return setError("Rooms per floor must be a whole number from 0 to 60.");
    if (per > 0 && (!Number.isFinite(rent) || rent <= 0)) return setError("Set the monthly rent per bed.");
    const r = addBlock({ code, name: f.name.trim(), gender: f.gender, floors, roomsPerFloor: per, type: f.type, rent: per > 0 ? rent : 0, ac: f.ac, attachedBath: f.attachedBath });
    if (!r.ok) return setError(r.error);
    toast.success(r.rooms ? `${f.name.trim()} added with ${plural(r.rooms, "room")}` : `${f.name.trim()} added. Add its rooms next.`);
    close(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      wide
      title="Add a block"
      description="Rooms and beds are created for you. Students on the waitlist who match are offered the new beds automatically."
      footer={
        <>
          <Button variant="secondary" onClick={() => close(false)}>Cancel</Button>
          <Button onClick={submit}>Add block{roomsCount ? ` with ${plural(roomsCount, "room")}` : ""}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-[90px_minmax(0,1fr)_auto]">
          <Field label="Code" htmlFor="ab-code" hint="Like A or B2">
            <Input id="ab-code" value={f.code} maxLength={3} onChange={(e) => set("code", e.target.value.toUpperCase())} />
          </Field>
          <Field label="Block name" htmlFor="ab-name">
            <Input id="ab-name" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Aravali" />
          </Field>
          <Field label="For">
            <Segmented label="Who lives in this block" value={f.gender} onChange={(v) => set("gender", v)} options={[{ value: "M", label: "Boys" }, { value: "F", label: "Girls" }]} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Field label="Floors" htmlFor="ab-floors">
            <Input id="ab-floors" type="number" min={1} max={30} value={f.floors} onChange={(e) => set("floors", e.target.value)} className="tnum" />
          </Field>
          <Field label="Rooms per floor" htmlFor="ab-per" hint="0 to add rooms yourself">
            <Input id="ab-per" type="number" min={0} max={60} value={f.roomsPerFloor} onChange={(e) => set("roomsPerFloor", e.target.value)} className="tnum" />
          </Field>
          <Field label="Room type" htmlFor="ab-type">
            <Select id="ab-type" value={f.type} onChange={(e) => set("type", e.target.value as RoomType)}>
              <option value="single">Single</option>
              <option value="double">Double</option>
              <option value="triple">Triple</option>
            </Select>
          </Field>
          <Field label="Rent per bed (₹/month)" htmlFor="ab-rent">
            <Input id="ab-rent" type="number" min={0} step={50} value={f.rent} onChange={(e) => set("rent", e.target.value)} className="tnum" />
          </Field>
        </div>
        <div className="flex flex-wrap gap-5">
          <Checkbox label="AC" checked={f.ac} onChange={(v) => set("ac", v)} />
          <Checkbox label="Attached bathroom" checked={f.attachedBath} onChange={(v) => set("attachedBath", v)} />
        </div>
        <p className="text-[13px] text-muted-foreground tnum" aria-live="polite">
          {roomsCount > 0 && code
            ? `${plural(roomsCount, "room")} and ${plural(roomsCount * BEDS_PER[f.type], "bed")}, numbered ${code}-101 to ${code}-${floors}${String(per).padStart(2, "0")}.`
            : "No rooms will be created yet."}
        </p>
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}

/* ---------------- Bulk import ---------------- */

const SAMPLE = `block,floor,number,type,ac,rent
A,1,107,double,no,4500
A,2,207,triple,yes,5000
C,3,307,single,no,6500`;

interface ParsedRow {
  line: number;
  raw: string;
  blockId?: string;
  code?: string;
  floor?: number;
  number?: string;
  type?: RoomType;
  ac?: boolean;
  rent?: number;
  errors: string[];
}

function parseCsv(text: string, blocks: Block[], existing: Set<string>): ParsedRow[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const seen = new Set<string>();
  const rows: ParsedRow[] = [];
  lines.forEach((raw, i) => {
    if (!raw) return;
    const cells = raw.split(/[,\t;]/).map((c) => c.trim());
    if (i === 0 && /block/i.test(cells[0] ?? "")) return; // header
    const errors: string[] = [];
    const [bc = "", fl = "", num = "", ty = "", ac = "", rent = ""] = cells;
    const block = blocks.find((b) => b.code.toLowerCase() === bc.toLowerCase() || b.name.toLowerCase() === bc.toLowerCase());
    if (!block) errors.push(`Unknown block "${bc || "blank"}". Use ${blocks.map((b) => b.code).join(", ")}`);
    const floor = Number(fl);
    if (!Number.isInteger(floor) || floor < 1) errors.push("Floor must be a whole number from 1");
    else if (block && floor > block.floors) errors.push(`${block.name} only has ${block.floors} floors`);
    const n = num.replace(/^[A-Z]-?/i, "");
    if (!n) errors.push("Room number is missing");
    const full = block ? `${block.code}-${n}`.toLowerCase() : "";
    if (block && n && existing.has(full)) errors.push(`${block.code}-${n} already exists`);
    else if (block && n && seen.has(full)) errors.push(`${block.code}-${n} appears twice in this file`);
    if (full) seen.add(full);
    const type = ty.toLowerCase() as RoomType;
    if (!["single", "double", "triple"].includes(type)) errors.push(`Type "${ty || "blank"}" should be single, double or triple`);
    const acv = /^(yes|y|true|1|ac)$/i.test(ac) ? true : /^(no|n|false|0|non-?ac|)$/i.test(ac) ? false : undefined;
    if (acv === undefined) errors.push(`AC "${ac}" should be yes or no`);
    const r = Number(rent.replace(/[₹,\s]/g, ""));
    if (!rent) errors.push("Rent is missing");
    else if (!Number.isFinite(r) || r <= 0) errors.push(`Rent "${rent}" isn't a number`);
    rows.push({ line: i + 1, raw, blockId: block?.id, code: block?.code, floor, number: n, type, ac: acv, rent: r, errors });
  });
  return rows;
}

function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const blocks = useDb((s) => s.db.blocks);
  const rooms = useDb((s) => s.db.rooms);
  const addRoom = useDb((s) => s.addRoom);
  const [text, setText] = useState("");
  const existing = useMemo(() => new Set(rooms.map((r) => r.number.toLowerCase())), [rooms]);
  const rows = useMemo(() => parseCsv(text, blocks, existing), [text, blocks, existing]);
  const valid = rows.filter((r) => r.errors.length === 0);
  const bad = rows.filter((r) => r.errors.length > 0);

  const copySample = async () => {
    try {
      await navigator.clipboard.writeText(SAMPLE);
      toast.success("Sample CSV copied");
    } catch {
      setText(SAMPLE);
      toast("Clipboard blocked, so the sample was pasted into the box instead.");
    }
  };

  const run = () => {
    let ok = 0;
    const failed: string[] = [];
    for (const r of valid) {
      const res = addRoom({
        blockId: r.blockId!,
        floor: r.floor!,
        number: r.number!,
        type: r.type!,
        ac: r.ac!,
        attachedBath: r.type === "single" || Boolean(r.ac),
        balcony: false,
        rent: Math.round(r.rent! * 100),
      });
      if (res.ok) ok++;
      else failed.push(`${r.raw}  # ${res.error}`);
    }
    toast.success(`Imported ${plural(ok, "room")}`);
    // Keep only rows that still need fixing.
    setText([...bad.map((b) => b.raw), ...failed].join("\n"));
    if (bad.length === 0 && failed.length === 0) onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="Import rooms from Excel"
      description="Copy the columns from your sheet and paste them here: block, floor, number, type, ac, rent. Rent is per bed per month in rupees."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button onClick={run} disabled={valid.length === 0}>
            Import {plural(valid.length, "valid row")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="csv" className="text-[13px] font-medium text-secondary-foreground">
            Paste rows
          </label>
          <Button variant="ghost" size="sm" onClick={copySample}>
            <ClipboardCopy className="size-4" aria-hidden /> Copy sample CSV
          </Button>
        </div>
        <Textarea id="csv" value={text} onChange={(e) => setText(e.target.value)} placeholder={SAMPLE} className="min-h-32 text-[13px] tnum" spellCheck={false} />
        {rows.length > 0 && (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full min-w-[560px] text-[13px]">
              <thead>
                <tr className="border-b border-border bg-muted text-left text-muted-foreground">
                  <th scope="col" className="px-3 py-2 text-right font-medium">Line</th>
                  <th scope="col" className="px-3 py-2 font-medium">Room</th>
                  <th scope="col" className="px-3 py-2 font-medium">Type</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Rent</th>
                  <th scope="col" className="px-3 py-2 font-medium">Check</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.line} className="border-b border-border align-top last:border-0">
                    <td className="px-3 py-2 text-right text-muted-foreground tnum">{r.line}</td>
                    <td className="px-3 py-2 font-medium">{r.code && r.number ? `${r.code}-${r.number}` : r.raw.split(/[,\t;]/).slice(0, 3).join(" ")}</td>
                    <td className="px-3 py-2">{r.type && TYPE_LABEL[r.type] ? `${TYPE_LABEL[r.type]}${r.ac ? ", AC" : ""}` : "–"}</td>
                    <td className="px-3 py-2 text-right tnum">{r.rent && Number.isFinite(r.rent) && r.rent > 0 ? money(r.rent * 100) : "–"}</td>
                    <td className="px-3 py-2">
                      {r.errors.length === 0 ? (
                        <Badge tone="good">Ready</Badge>
                      ) : (
                        <ul className="flex flex-col gap-0.5 text-danger">
                          {r.errors.map((e) => (
                            <li key={e}>{e}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && (
          <p className="text-[13px] text-muted-foreground" aria-live="polite">
            {plural(valid.length, "row")} ready, {plural(bad.length, "row")} to fix. Rows with problems stay here after importing.
          </p>
        )}
      </div>
    </Dialog>
  );
}
