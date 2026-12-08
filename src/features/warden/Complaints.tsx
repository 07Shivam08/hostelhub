import { Layers, Search, Wrench } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { useDb } from "@/lib/store";
import { CATEGORY_LABEL } from "@/lib/rules";
import { cn, fmtDayTime, plural, relTime } from "@/lib/format";
import { AiChip, Badge, Button, Card, Empty, Field, Input, PageHeader, Select, Sheet, Textarea, useNow } from "@/components/ui";
import { ComplaintBadge, COMPLAINT_STATUS, PriorityBadge, SlaChip } from "@/components/status";
import { useWardenScope } from "./Today";
import type { Complaint, ComplaintCategory, ComplaintStatus, Priority } from "@/lib/types";

type Group = "needs" | "progress" | "hold" | "done" | "all";
const GROUPS: Record<Group, { label: string; statuses: ComplaintStatus[] }> = {
  needs: { label: "Needs action", statuses: ["submitted", "triaged", "escalated"] },
  progress: { label: "In progress", statuses: ["assigned", "in_progress"] },
  hold: { label: "On hold", statuses: ["on_hold"] },
  done: { label: "Done", statuses: ["resolved", "closed", "rejected"] },
  all: { label: "All", statuses: ["submitted", "triaged", "escalated", "assigned", "in_progress", "on_hold", "resolved", "closed", "rejected"] },
};
const OPEN: ComplaintStatus[] = ["submitted", "triaged", "escalated", "assigned", "in_progress", "on_hold"];
const PRIORITIES: Priority[] = ["P1", "P2", "P3", "P4"];

export function ComplaintsBoard() {
  const scope = useWardenScope();
  const now = useNow(30_000);
  const complaints = useDb((s) => s.db.complaints);
  const incidents = useDb((s) => s.db.incidents);
  const staff = useDb((s) => s.db.staff);
  const update = useDb((s) => s.updateComplaintFields);
  const resolve = useDb((s) => s.resolveComplaint);

  const [group, setGroup] = useState<Group>("needs");
  const [category, setCategory] = useState<"" | ComplaintCategory>("");
  const [priority, setPriority] = useState<"" | Priority>("");
  const [blockId, setBlockId] = useState("");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim().toLowerCase()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const visible = useMemo(() => complaints.filter((c) => scope.inScopeRoom(c.roomId) && !(scope.isWarden && c.aboutWarden)), [complaints, scope]);
  const openIncidents = useMemo(() => incidents.filter((i) => i.status === "open" && scope.blockIds.has(i.blockId)), [incidents, scope]);

  const counts = useMemo(() => {
    const out = {} as Record<Group, number>;
    (Object.keys(GROUPS) as Group[]).forEach((g) => (out[g] = visible.filter((c) => GROUPS[g].statuses.includes(c.status)).length));
    return out;
  }, [visible]);

  const rows = useMemo(() => {
    return visible
      .filter((c) => GROUPS[group].statuses.includes(c.status))
      .filter((c) => !category || c.category === category)
      .filter((c) => !priority || c.priority === priority)
      .filter((c) => !blockId || scope.roomById.get(c.roomId)?.blockId === blockId)
      .filter((c) => {
        if (!debounced) return true;
        const room = scope.roomById.get(c.roomId)?.number.toLowerCase() ?? "";
        return c.title.toLowerCase().includes(debounced) || c.code.toLowerCase().includes(debounced) || room.includes(debounced) || scope.studentName(c.studentId).toLowerCase().includes(debounced);
      })
      .sort((a, b) => {
        if (group === "done") return (b.resolvedAt ?? b.createdAt) - (a.resolvedAt ?? a.createdAt);
        const ap = a.status === "on_hold" ? Infinity : a.slaDueAt ?? Infinity;
        const bp = b.status === "on_hold" ? Infinity : b.slaDueAt ?? Infinity;
        return ap - bp;
      });
  }, [visible, group, category, priority, blockId, debounced, scope]);

  const filtered = category || priority || blockId || debounced;
  const clear = () => {
    setCategory("");
    setPriority("");
    setBlockId("");
    setQuery("");
  };
  const staffName = (id?: string) => staff.find((s) => s.id === id)?.name;

  return (
    <div className="page-enter">
      <PageHeader title="Complaints" description="Sorted by deadline. Reports of the same problem on one floor are grouped into an incident." />

      {openIncidents.length > 0 && (
        <section aria-label="Open incidents" className="mb-5 flex flex-col gap-2">
          {openIncidents.map((inc) => {
            const primary = inc.complaintIds.map((id) => complaints.find((c) => c.id === id)).find((c) => c && c.status !== "merged") ?? complaints.find((c) => c.id === inc.complaintIds[0]);
            return (
              <div key={inc.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3">
                <Layers className="size-5 shrink-0 text-primary" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{inc.title}</p>
                  <p className="text-[13px] text-muted-foreground">
                    {plural(inc.complaintIds.length, "report")} grouped · first reported {relTime(inc.createdAt, now)}
                    {primary?.assignedTo ? ` · ${staffName(primary.assignedTo)}` : " · not assigned yet"}
                  </p>
                </div>
                {primary && (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => setOpenId(primary.id)}>
                      Open
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        resolve(primary.id, "Fixed for the whole floor");
                        toast.success(`Marked fixed. ${plural(inc.complaintIds.length, "student")} notified.`);
                      }}
                    >
                      Mark all {inc.complaintIds.length} fixed
                    </Button>
                  </>
                )}
              </div>
            );
          })}
        </section>
      )}

      <div className="mb-3 flex flex-wrap gap-1" role="tablist" aria-label="Status">
        {(Object.keys(GROUPS) as Group[]).map((g) => (
          <button
            key={g}
            role="tab"
            aria-selected={group === g}
            onClick={() => setGroup(g)}
            className={cn("h-8 rounded-md px-3 text-[13px] font-medium", group === g ? "bg-primary-soft text-primary" : "text-secondary-foreground hover:bg-muted")}
          >
            {GROUPS[g].label} <span className="tnum text-muted-foreground">{counts[g]}</span>
          </button>
        ))}
      </div>

      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))]">
        <div className="relative col-span-2 md:col-span-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <Input aria-label="Search complaints" placeholder="Search title, room, code or student" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
        </div>
        <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value as ComplaintCategory | "")}>
          <option value="">All categories</option>
          {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <Select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority | "")}>
          <option value="">All priorities</option>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </Select>
        <Select aria-label="Block" value={blockId} onChange={(e) => setBlockId(e.target.value)}>
          <option value="">All blocks</option>
          {scope.scopedBlocks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      </div>

      <Card>
        <div className="flex items-center justify-between border-b border-border px-4 py-2 text-[13px] text-muted-foreground">
          <span>{plural(rows.length, "complaint")}</span>
          {filtered && (
            <button onClick={clear} className="font-medium text-primary hover:underline">
              Clear filters
            </button>
          )}
        </div>
        {rows.length === 0 ? (
          filtered ? (
            <Empty icon={<Search />} title="No complaints match these filters" action={<Button variant="secondary" size="sm" onClick={clear}>Clear filters</Button>} />
          ) : visible.length === 0 ? (
            <Empty icon={<Wrench />} title="No complaints yet">When students report a problem it shows up here, sorted by deadline. Reports of the same fault on a floor are grouped into one incident.</Empty>
          ) : group === "needs" ? (
            <Empty icon={<Wrench />} title="Nothing needs action">Every complaint has someone on it.</Empty>
          ) : (
            <Empty icon={<Wrench />} title={`No complaints ${GROUPS[group].label.toLowerCase()}`} />
          )
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((c) => {
              const inc = c.incidentId ? incidents.find((i) => i.id === c.incidentId) : undefined;
              return (
                <li key={c.id} className="grid grid-cols-1 gap-2 px-4 py-3 hover:bg-muted/50 md:grid-cols-[minmax(0,2fr)_130px_96px_minmax(0,1.2fr)] md:items-center">
                  <div className="min-w-0">
                    <button onClick={() => setOpenId(c.id)} className="block max-w-full truncate text-left font-medium hover:text-primary hover:underline" title={c.title}>
                      {c.title}
                    </button>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span className="tnum">{c.code}</span>
                      <span>{scope.roomById.get(c.roomId)?.number}</span>
                      <span>{relTime(c.createdAt, now)}</span>
                      {inc && inc.complaintIds.length > 1 && <Badge tone="info">{inc.complaintIds.length} reports</Badge>}
                      {c.aboutWarden && <Badge tone="warn">About staff</Badge>}
                      {c.reopenCount > 0 && <Badge tone="warn">Reopened {c.reopenCount}×</Badge>}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Select aria-label={`Category for ${c.code}`} value={c.category} onChange={(e) => update(c.id, { category: e.target.value as ComplaintCategory })} className="h-8 text-[13px]">
                      {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </Select>
                    <AiChip source={c.aiSource} />
                  </div>
                  <Select aria-label={`Priority for ${c.code}`} value={c.priority} onChange={(e) => update(c.id, { priority: e.target.value as Priority })} className={cn("h-8 text-[13px]", c.priority === "P1" && "text-danger", c.priority === "P2" && "text-warning")}>
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </Select>
                  <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
                    <ComplaintBadge status={c.status} />
                    {OPEN.includes(c.status) && <SlaChip dueAt={c.slaDueAt} now={now} paused={c.status === "on_hold"} />}
                    <span className="w-full text-xs text-muted-foreground md:text-right">{staffName(c.assignedTo) ?? "Unassigned"}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <ComplaintSheet id={openId} onClose={() => setOpenId(null)} now={now} />
    </div>
  );
}

function ComplaintSheet({ id, onClose, now }: { id: string | null; onClose: () => void; now: number }) {
  const scope = useWardenScope();
  const c = useDb((s) => (id ? s.db.complaints.find((x) => x.id === id) : undefined));
  const incidents = useDb((s) => s.db.incidents);
  const staff = useDb((s) => s.db.staff);
  const users = useDb((s) => s.db.users);
  const store = useDb.getState;
  const [assignee, setAssignee] = useState("");
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<null | "hold" | "fix" | "reject">(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMode(null);
    setNote("");
    setError(null);
    setAssignee(c?.assignedTo ?? "");
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const sortedStaff = useMemo(() => {
    const active = staff.filter((s) => s.active !== false);
    return c ? [...active].sort((a, b) => Number(b.trade === c.category) - Number(a.trade === c.category)) : active;
  }, [staff, c]);
  if (!c) return <Sheet open={false} onOpenChange={() => {}} title="Complaint">{null}</Sheet>;

  const inc = c.incidentId ? incidents.find((i) => i.id === c.incidentId) : undefined;
  const grouped = inc ? inc.complaintIds.length - 1 : 0;
  const room = scope.roomById.get(c.roomId);
  const who = (by: string) => (by === "system" ? "HostelHub" : users.find((u) => u.id === by)?.name ?? staff.find((s) => s.id === by)?.name ?? scope.studentById.get(by)?.name ?? "Someone");

  const act = (r: { ok: boolean; error?: string }, msg: string) => {
    if (!r.ok) return setError(r.error ?? "That didn't work.");
    setError(null);
    setMode(null);
    setNote("");
    toast.success(msg);
  };
  const open = OPEN.includes(c.status);

  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()} title={`${c.code} · ${c.title}`} description={`${room?.number ?? ""} · ${scope.studentName(c.studentId)} · ${relTime(c.createdAt, now)}`}>
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <div className="mb-3 flex flex-wrap gap-1.5">
          <ComplaintBadge status={c.status} />
          <PriorityBadge p={c.priority} />
          <Badge>{CATEGORY_LABEL[c.category]}</Badge>
          <AiChip source={c.aiSource} />
          {open && <SlaChip dueAt={c.slaDueAt} now={now} paused={c.status === "on_hold"} />}
          {c.reopenCount > 0 && <Badge tone="warn">Reopened {c.reopenCount}×</Badge>}
          {c.aboutWarden && <Badge tone="warn">About staff · manager only</Badge>}
        </div>
        <p className="text-[15px] whitespace-pre-wrap">{c.description}</p>
        {c.photo && <img src={c.photo} alt="Photo the student attached" className="mt-3 max-h-56 rounded-md border border-border object-cover" />}
        {c.holdReason && c.status === "on_hold" && <p className="mt-3 rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning">On hold: {c.holdReason}</p>}
        {inc && grouped > 0 && (
          <p className="mt-3 rounded-md bg-primary-soft px-3 py-2 text-[13px] text-primary">
            Part of "{inc.title}" with {plural(grouped, "other report")}. Fixing this one fixes them all.
          </p>
        )}

        {open && (
          <section className="mt-5 flex flex-col gap-3 rounded-lg border border-border p-4" aria-label="Actions">
            {sortedStaff.length === 0 ? (
              <p className="rounded-md bg-muted px-3 py-2 text-[13px] text-secondary-foreground">
                No maintenance staff yet.{" "}
                {scope.isWarden ? (
                  "Ask the manager to add them in People."
                ) : (
                  <Link to="/manager/people" className="font-medium text-primary hover:underline">
                    Add maintenance staff in People
                  </Link>
                )}
              </p>
            ) : (
            <div className="flex items-end gap-2">
              <Field label={c.assignedTo ? "Reassign to" : "Assign to"} htmlFor="assignee" className="flex-1">
                <Select id="assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  <option value="">Pick a person</option>
                  {sortedStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {CATEGORY_LABEL[s.trade]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button variant="secondary" disabled={!assignee || assignee === c.assignedTo} onClick={() => act(store().assignComplaint(c.id, assignee), "Assigned. The student can see who's on it.")}>
                Assign
              </Button>
            </div>
            )}
            <div className="flex flex-wrap gap-2">
              {(c.status === "assigned" || c.status === "escalated") && c.assignedTo && (
                <Button size="sm" onClick={() => act(store().startComplaint(c.id), "Marked in progress")}>
                  Start work
                </Button>
              )}
              {c.status === "on_hold" && (
                <Button size="sm" onClick={() => act(store().resumeComplaint(c.id), "Resumed. The deadline moved by the time it was paused.")}>
                  Resume
                </Button>
              )}
              {c.status !== "on_hold" && (
                <Button size="sm" variant="secondary" onClick={() => setMode("hold")}>
                  Put on hold
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => setMode("fix")}>
                Mark fixed
              </Button>
              <Button size="sm" variant="ghost" className="text-danger" onClick={() => setMode("reject")}>
                Close without action
              </Button>
            </div>
            {mode && (
              <div className="flex flex-col gap-2">
                <Field
                  label={mode === "hold" ? "Why is it on hold?" : mode === "fix" ? "What was done? (optional)" : "Why close it without action?"}
                  htmlFor="action-note"
                  hint={mode === "fix" && grouped > 0 ? `Also marks ${plural(grouped, "grouped report")} as fixed.` : "The student sees this."}
                  error={error ?? undefined}
                >
                  <Textarea id="action-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={mode === "hold" ? "Part ordered, arriving Thursday" : mode === "fix" ? "Replaced washer, tested" : "Not a hostel issue: personal laptop charger"} autoFocus />
                </Field>
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setMode(null)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant={mode === "reject" ? "danger" : "primary"}
                    onClick={() =>
                      mode === "hold"
                        ? act(store().holdComplaint(c.id, note), "On hold. The SLA clock is paused.")
                        : mode === "fix"
                          ? act(store().resolveComplaint(c.id, note), grouped ? `Fixed, along with ${plural(grouped, "grouped report")}` : "Marked fixed. The student will confirm.")
                          : act(store().rejectComplaint(c.id, note), "Closed without action")
                    }
                  >
                    {mode === "hold" ? "Put on hold" : mode === "fix" ? "Mark fixed" : "Close complaint"}
                  </Button>
                </div>
              </div>
            )}
            {error && !mode && <p className="text-sm text-danger" role="alert">{error}</p>}
          </section>
        )}

        <h3 className="mt-6 mb-2 text-sm font-semibold">Timeline</h3>
        <ol className="flex flex-col gap-2.5 border-l border-border pl-4">
          {c.events.map((e, i) => (
            <li key={i} className="relative text-[13px]">
              <span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-border-strong" aria-hidden />
              <span className="font-medium">{e.status === "note" ? "Note" : e.status === "reopened" ? "Reopened" : COMPLAINT_STATUS[e.status as ComplaintStatus]?.label ?? e.status}</span>
              {e.note && <span className="text-secondary-foreground"> · {e.note}</span>}
              <span className="block text-xs text-muted-foreground">
                {who(e.by)} · <span className="tnum">{fmtDayTime(e.at)}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </Sheet>
  );
}

export type { Complaint };
