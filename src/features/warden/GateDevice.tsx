import { ArrowDownLeft, ArrowUpRight, CheckCircle2, LogOut, Wifi, WifiOff, XCircle } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useDb } from "@/lib/store";
import { cn, fmtTime } from "@/lib/format";
import { Badge, Button, Field, Input, Select, useNow } from "@/components/ui";
import { VisitBadge } from "@/components/status";

type Mode = "pass" | "visitor" | "walkin";
type Outcome = { ok: boolean; title: string; detail?: string } | null;
const ID_TYPES = ["Aadhaar", "Driving licence", "Voter ID", "PAN card", "Passport", "College ID"];

/** Locked device for guards at the gate. Big targets, works offline, nothing else reachable. */
/** True when the device has no network, or the server can't be reached. */
function useOffline() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const status = useDb((s) => s.status);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return !online || status === "offline";
}

export function GateDevice() {
  const navigate = useNavigate();
  const offline = useOffline();
  const syncGate = useDb((s) => s.syncGate);
  const pending = useDb((s) => s.pending.length);
  const status = useDb((s) => s.status);
  const gateEvents = useDb((s) => s.db.gateEvents);
  const students = useDb((s) => s.db.students);
  const visits = useDb((s) => s.db.visits);
  const [mode, setMode] = useState<Mode>("pass");

  // Back online: once queued actions are sent, mark the offline scans as synced on the server too.
  const queued = gateEvents.filter((g) => g.offline && !g.syncedAt).length;
  const [wasOffline, setWasOffline] = useState(offline);
  useEffect(() => {
    if (offline) {
      setWasOffline(true);
      return;
    }
    if (wasOffline && pending === 0 && status !== "syncing") {
      setWasOffline(false);
      if (queued > 0) {
        const n = syncGate();
        toast.success(`Back online. ${n} ${n === 1 ? "scan" : "scans"} synced.`);
      } else toast.success("Back online");
    }
  }, [offline, wasOffline, pending, status, queued, syncGate]);

  const nameOf = (g: (typeof gateEvents)[number]) => {
    if (g.kind === "visitor") return visits.find((v) => v.id === g.visitId)?.visitorName ?? "Visitor";
    return students.find((s) => s.id === g.studentId)?.name ?? "Unknown pass";
  };

  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-border bg-card px-4 py-3">
        <img src="/favicon.svg" alt="" className="size-8" />
        <div className="min-w-0 flex-1">
          <p className="text-lg leading-tight font-semibold">Main gate</p>
          <p className="text-xs text-muted-foreground">Gate device · locked mode</p>
        </div>
        <span
          role="status"
          className={cn("flex h-11 items-center gap-2 rounded-md border px-3 text-sm font-medium", offline ? "border-warning bg-warning-soft text-warning" : "border-border text-secondary-foreground")}
        >
          {offline ? <WifiOff className="size-4" aria-hidden /> : <Wifi className="size-4" aria-hidden />}
          {offline ? "No network" : pending > 0 ? "Syncing…" : "Online"}
        </span>
        <Button variant="secondary" size="lg" onClick={() => navigate("/warden/gate")}>
          <LogOut className="size-4" aria-hidden /> Exit
        </Button>
      </header>

      {offline && (
        <div role="status" className="bg-warning-soft px-4 py-2.5 text-center text-sm font-medium text-warning">
          No network. Scans are saved on this device and sync automatically
          {pending > 0 ? ` · ${pending} waiting to sync` : ""}.
        </div>
      )}

      <main className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-5">
        <div role="tablist" aria-label="Scan type" className="grid grid-cols-3 gap-2">
          {(
            [
              ["pass", "Student pass"],
              ["visitor", "Visitor code"],
              ["walkin", "Walk-in"],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={cn("h-16 rounded-lg border text-[15px] font-semibold", mode === m ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-card text-foreground hover:bg-muted")}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === "pass" && <PassScanner offline={offline} />}
        {mode === "visitor" && <VisitorScanner offline={offline} />}
        {mode === "walkin" && <WalkIn />}

        <section aria-labelledby="last-h" className="rounded-lg border border-border bg-card">
          <h2 id="last-h" className="border-b border-border px-4 py-3 text-sm font-semibold">Last scans</h2>
          {gateEvents.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">No scans yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {gateEvents.slice(0, 10).map((g) => (
                <li key={g.id} className="flex items-center gap-3 px-4 py-3">
                  {g.direction === "out" ? <ArrowUpRight className="size-5 text-muted-foreground" aria-label="Out" /> : <ArrowDownLeft className="size-5 text-muted-foreground" aria-label="In" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{nameOf(g)}</span>
                    <span className="block text-xs text-muted-foreground tnum">
                      {fmtTime(g.at)} · {g.direction === "out" ? "Out" : "In"}
                      {g.reason ? ` · ${g.reason}` : ""}
                    </span>
                  </span>
                  {g.offline && !g.syncedAt && <Badge tone="warn">Not synced</Badge>}
                  <span className={cn("text-sm font-semibold", g.result === "ok" ? "text-success" : "text-danger")}>{g.result === "ok" ? "✓ Valid" : "✗ Refused"}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

      </main>
    </div>
  );
}

function ResultPanel({ outcome }: { outcome: Outcome }) {
  if (!outcome) return null;
  return (
    <div role="status" aria-live="assertive" className={cn("flex items-center gap-4 rounded-lg p-5", outcome.ok ? "bg-success-soft text-success" : "bg-danger-soft text-danger")}>
      {outcome.ok ? <CheckCircle2 className="size-12 shrink-0" aria-hidden /> : <XCircle className="size-12 shrink-0" aria-hidden />}
      <div className="min-w-0">
        <p className="text-xl font-semibold">{outcome.title}</p>
        {outcome.detail && <p className="text-[15px] text-foreground">{outcome.detail}</p>}
      </div>
    </div>
  );
}

function PassScanner({ offline }: { offline: boolean }) {
  const scan = useDb((s) => s.scanStudentPass);
  const [code, setCode] = useState("");
  const [outcome, setOutcome] = useState<Outcome>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = scan(code, offline);
    if (!r.ok) setOutcome({ ok: false, title: "Not allowed", detail: r.error });
    else {
      const { bed, room } = (() => {
        const db = useDb.getState().db;
        const b = db.beds.find((x) => x.studentId === r.studentId && x.status === "occupied");
        return { bed: b, room: b && db.rooms.find((x) => x.id === b.roomId) };
      })();
      setOutcome({ ok: true, title: r.direction === "out" ? "Allowed out" : "Welcome back", detail: `${r.message}${room ? ` · ${room.number}${bed ? `-${bed.label}` : ""}` : ""}` });
    }
    setCode("");
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label htmlFor="pass-code" className="text-sm font-medium text-secondary-foreground">
        6-digit code from the student's pass
      </label>
      <input
        id="pass-code"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        placeholder="000000"
        className="h-20 w-full rounded-lg border-2 border-border-strong bg-card text-center text-4xl font-semibold tracking-[0.3em] tnum placeholder:text-faint focus-visible:border-primary"
        autoFocus
      />
      <Button type="submit" size="lg" className="h-16 text-lg" disabled={code.length !== 6}>
        Scan pass
      </Button>
      <ResultPanel outcome={outcome} />
    </form>
  );
}

function VisitorScanner({ offline }: { offline: boolean }) {
  const checkIn = useDb((s) => s.checkInVisitor);
  const [code, setCode] = useState("");
  const [idType, setIdType] = useState(ID_TYPES[0]);
  const [last4, setLast4] = useState("");
  const [outcome, setOutcome] = useState<Outcome>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = checkIn(code, idType, last4, offline);
    if (!r.ok) setOutcome({ ok: false, title: "Not allowed", detail: r.error });
    else {
      const db = useDb.getState().db;
      const v = db.visits.find((x) => x.id === r.visitId);
      const host = v && db.students.find((s) => s.id === v.hostStudentId);
      setOutcome({ ok: true, title: `${v?.visitorName ?? "Visitor"} can go in`, detail: host ? `Visiting ${host.name}. Host has been told.` : undefined });
      setCode("");
      setLast4("");
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field label="Visitor's 6-digit code" htmlFor="v-code">
        <input id="v-code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" className="h-16 w-full rounded-lg border-2 border-border-strong bg-card text-center text-3xl font-semibold tracking-[0.3em] tnum placeholder:text-faint focus-visible:border-primary" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Photo ID shown" htmlFor="v-idtype">
          <Select id="v-idtype" value={idType} onChange={(e) => setIdType(e.target.value)} className="h-12 text-base">
            {ID_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="Last 4 digits of ID" htmlFor="v-last4" hint="Only these 4 digits are stored.">
          <Input id="v-last4" inputMode="numeric" maxLength={4} value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))} className="h-12 text-lg tnum" />
        </Field>
      </div>
      <Button type="submit" size="lg" className="h-16 text-lg" disabled={code.length !== 6 || last4.length !== 4}>
        Check in visitor
      </Button>
      <ResultPanel outcome={outcome} />
    </form>
  );
}

function WalkIn() {
  const beds = useDb((s) => s.db.beds);
  const rooms = useDb((s) => s.db.rooms);
  const students = useDb((s) => s.db.students);
  const walkIn = useDb((s) => s.walkIn);
  const [hostQuery, setHostQuery] = useState("");
  const [hostId, setHostId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [relation, setRelation] = useState("Parent");
  const [idType, setIdType] = useState(ID_TYPES[0]);
  const [last4, setLast4] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [visitId, setVisitId] = useState<string | null>(null);
  const visit = useDb((s) => (visitId ? s.db.visits.find((v) => v.id === visitId) : undefined));
  const now = useNow(1000);

  const housed = useMemo(() => {
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    return beds
      .filter((b) => b.status === "occupied" && b.studentId)
      .map((b) => ({ student: students.find((s) => s.id === b.studentId)!, room: roomById.get(b.roomId)! }))
      .filter((x) => x.student && x.room);
  }, [beds, rooms, students]);
  const q = hostQuery.trim().toLowerCase();
  const matches = q.length >= 2 ? housed.filter((h) => h.student.name.toLowerCase().includes(q) || h.room.number.toLowerCase().includes(q)).slice(0, 6) : [];
  const host = housed.find((h) => h.student.id === hostId);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!hostId) return setError("Pick the student they're visiting.");
    if (!name.trim()) return setError("Add the visitor's name.");
    const r = walkIn({ hostStudentId: hostId, visitorName: name.trim(), visitorPhone: phone, relation, idType, idLast4: last4 });
    if (!r.ok) return setError(r.error);
    setError(null);
    setVisitId(r.visitId);
  };

  if (visit) {
    const waited = now - visit.createdAt;
    return (
      <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-lg font-semibold">{visit.visitorName}</p>
          <VisitBadge status={visit.status} />
        </div>
        {visit.status === "awaiting_host" && (
          <p className="text-[15px] text-secondary-foreground" aria-live="polite">
            Waiting for {host?.student.name ?? "the host"} to approve in the app · {Math.floor(waited / 60_000)} min {Math.floor((waited % 60_000) / 1000)} s. If they don't answer, a warden can decide in Gate and visitors.
          </p>
        )}
        {visit.status === "inside" && <ResultPanel outcome={{ ok: true, title: "Allowed in", detail: `${host?.student.name ?? "Host"} approved.` }} />}
        {visit.status === "refused" && <ResultPanel outcome={{ ok: false, title: "Not allowed", detail: "The host or warden declined." }} />}
        <Button
          size="lg"
          variant="secondary"
          className="h-14"
          onClick={() => {
            setVisitId(null);
            setName("");
            setPhone("");
            setLast4("");
            setHostId("");
            setHostQuery("");
          }}
        >
          New walk-in
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field label="Visiting which student?" htmlFor="w-host" hint={host ? undefined : "Type a name or room number"}>
        <Input id="w-host" value={host ? `${host.student.name} · ${host.room.number}` : hostQuery} onChange={(e) => { setHostId(""); setHostQuery(e.target.value); }} className="h-12 text-base" autoComplete="off" />
      </Field>
      {!host && matches.length > 0 && (
        <ul className="overflow-hidden rounded-lg border border-border bg-card">
          {matches.map((m) => (
            <li key={m.student.id}>
              <button type="button" onClick={() => setHostId(m.student.id)} className="flex h-14 w-full items-center justify-between gap-2 border-b border-border px-4 text-left last:border-0 hover:bg-muted">
                <span className="font-medium">{m.student.name}</span>
                <span className="text-sm text-muted-foreground">{m.room.number}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Visitor's name" htmlFor="w-name">
          <Input id="w-name" value={name} onChange={(e) => setName(e.target.value)} className="h-12 text-base" />
        </Field>
        <Field label="Mobile number" htmlFor="w-phone">
          <Input id="w-phone" inputMode="tel" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} className="h-12 text-base tnum" />
        </Field>
        <Field label="Relation" htmlFor="w-rel">
          <Select id="w-rel" value={relation} onChange={(e) => setRelation(e.target.value)} className="h-12 text-base">
            {["Parent", "Sibling", "Relative", "Friend", "Guardian", "Other"].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </Select>
        </Field>
        <Field label="Photo ID shown" htmlFor="w-idtype">
          <Select id="w-idtype" value={idType} onChange={(e) => setIdType(e.target.value)} className="h-12 text-base">
            {ID_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="Last 4 digits of ID" htmlFor="w-last4" hint="Only these 4 digits are stored.">
          <Input id="w-last4" inputMode="numeric" maxLength={4} value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))} className="h-12 text-base tnum" />
        </Field>
      </div>
      {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
      <Button type="submit" size="lg" className="h-16 text-lg">
        Ask host to approve
      </Button>
    </form>
  );
}
