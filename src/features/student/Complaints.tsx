import { Armchair, Bug, CheckCheck, ChevronDown, Droplets, ImagePlus, Layers, ShieldAlert, Sparkles as SparklesIcon, Star, UtensilsCrossed, Wifi, Wrench, Zap, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { useDb, useStudentForUser } from "@/lib/store";
import { triageComplaint, type Triage } from "@/lib/ai";
import { CATEGORY_LABEL } from "@/lib/rules";
import { cn, fmtDayTime, relTime } from "@/lib/format";
import type { Complaint, ComplaintCategory, Priority } from "@/lib/types";
import { AiChip, Alert, Button, Card, Checkbox, Dialog, Field, Input, PageHeader, Select, TabPanel, Tabs, Textarea, useNow } from "@/components/ui";
import { COMPLAINT_STATUS, ComplaintBadge, PriorityBadge, SlaChip } from "@/components/status";
import { IconChip, MiniEmpty } from "./kit";

const CATEGORY_ICON: Record<ComplaintCategory, LucideIcon> = {
  plumbing: Droplets,
  electrical: Zap,
  wifi: Wifi,
  furniture: Armchair,
  cleaning: SparklesIcon,
  pest: Bug,
  security: ShieldAlert,
  mess: UtensilsCrossed,
  other: Wrench,
};

const STAGES = ["Reported", "Assigned", "In progress", "Fixed", "Confirmed"];
function stageOf(c: Complaint) {
  if (c.status === "closed") return 4;
  if (c.status === "resolved") return 3;
  if (c.status === "in_progress" || c.status === "on_hold") return 2;
  if (c.status === "assigned" || c.assignedTo) return 1;
  return 0;
}

function Progress({ c }: { c: Complaint }) {
  const at = stageOf(c);
  return (
    <ol className="mt-4 grid grid-cols-5 gap-1.5" aria-label={`Progress: ${STAGES[at]}`}>
      {STAGES.map((label, i) => (
        <li key={label} className="min-w-0">
          <span className={cn("block h-1.5 rounded-full transition-colors duration-500", i <= at ? (c.status === "on_hold" && i === at ? "bg-warning" : "bg-primary") : "bg-muted-2")} aria-hidden />
          <span className={cn("mt-1.5 block truncate text-[11px] font-medium", i === at ? "text-foreground" : "text-faint")}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

const OPEN: Complaint["status"][] = ["submitted", "triaged", "assigned", "in_progress", "on_hold", "resolved", "escalated", "merged"];

/** Downscale an image file to a ~480px JPEG data URL so it fits in local storage. */
function downscale(file: File, max = 480): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Couldn't read that image"));
    };
    img.src = url;
  });
}

export function StudentComplaints() {
  const student = useStudentForUser();
  const complaints = useDb((s) => s.db.complaints);
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState("open");
  const open = params.get("new") === "1";
  const setOpen = (v: boolean) => {
    const p = new URLSearchParams(params);
    if (v) p.set("new", "1");
    else p.delete("new");
    setParams(p, { replace: true });
  };

  const mine = useMemo(() => complaints.filter((c) => c.studentId === student?.id).sort((a, b) => b.createdAt - a.createdAt), [complaints, student?.id]);
  const openList = mine.filter((c) => OPEN.includes(c.status));
  const closedList = mine.filter((c) => !OPEN.includes(c.status));

  if (!student) return null;

  return (
    <div className="page-enter flex flex-col">
      <PageHeader
        title="Complaints"
        description="Report a problem in your room or floor. You can see who's on it and when it's due."
        action={<Button onClick={() => setOpen(true)}><Wrench className="size-4" aria-hidden />Report a problem</Button>}
      />
      <Tabs
        value={tab}
        onValueChange={setTab}
        tabs={[
          { value: "open", label: `Open (${openList.length})` },
          { value: "closed", label: `Closed (${closedList.length})` },
        ]}
      >
        <TabPanel value="open">
          {openList.length === 0 ? (
            <Card>
              <MiniEmpty icon={CheckCheck} title="Nothing broken right now" action={<Button variant="secondary" size="sm" onClick={() => setOpen(true)}>Report a problem</Button>}>
                When something breaks, report it here with a photo. You'll see the deadline and who's fixing it.
              </MiniEmpty>
            </Card>
          ) : (
            <div className="flex flex-col gap-3">{openList.map((c) => <ComplaintCard key={c.id} c={c} />)}</div>
          )}
        </TabPanel>
        <TabPanel value="closed">
          {closedList.length === 0 ? (
            <Card>
              <MiniEmpty icon={Wrench} title="Nothing closed yet">Fixed and confirmed complaints move here.</MiniEmpty>
            </Card>
          ) : (
            <div className="flex flex-col gap-3">{closedList.map((c) => <ComplaintCard key={c.id} c={c} />)}</div>
          )}
        </TabPanel>
      </Tabs>
      <NewComplaintDialog open={open} onOpenChange={setOpen} studentId={student.id} />
    </div>
  );
}

function NewComplaintDialog({ open, onOpenChange, studentId }: { open: boolean; onOpenChange: (v: boolean) => void; studentId: string }) {
  const createComplaint = useDb((s) => s.createComplaint);
  const [description, setDescription] = useState("");
  const [photo, setPhoto] = useState<string | undefined>();
  const [aboutWarden, setAboutWarden] = useState(false);
  const [triage, setTriage] = useState<Triage | null>(null);
  const [checking, setChecking] = useState(false);
  const [category, setCategory] = useState<ComplaintCategory>("other");
  const [priority, setPriority] = useState<Priority>("P3");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const lastChecked = useRef("");
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setDescription("");
    setPhoto(undefined);
    setAboutWarden(false);
    setTriage(null);
    setTitle("");
    setCategory("other");
    setPriority("P3");
    setError(null);
    lastChecked.current = "";
  };

  const check = async (text: string) => {
    const t = text.trim();
    if (t.length < 12 || t === lastChecked.current) return;
    lastChecked.current = t;
    setChecking(true);
    const r = await triageComplaint(t, Boolean(photo));
    setChecking(false);
    if (lastChecked.current !== t) return;
    setTriage(r);
    setCategory(r.category);
    setPriority(r.priority);
    setTitle(r.title);
  };

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => void check(description), 600);
    return () => clearTimeout(t);
  }, [description, open]); // eslint-disable-line

  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      setPhoto(await downscale(f));
    } catch {
      toast.error("Couldn't read that image. Try a JPG or PNG.");
    }
  };

  const submit = () => {
    setError(null);
    const finalTitle = title.trim() || description.trim().slice(0, 48);
    const r = createComplaint({
      studentId,
      title: finalTitle,
      description: description.trim(),
      category,
      priority,
      aiSource: triage?.source ?? null,
      aboutWarden,
      photo,
    });
    if (!r.ok) return setError(r.error);
    if (r.mergedInto) {
      const inc = r.incidentId ? useDb.getState().db.incidents.find((i) => i.id === r.incidentId) : undefined;
      const others = inc ? inc.complaintIds.length - 1 : 0;
      toast.success(others > 0 ? `Grouped with ${others} other ${others === 1 ? "report" : "reports"}: ${r.mergedInto}` : `Grouped with other reports: ${r.mergedInto}`, { description: "One fix will close all of them, and you'll be told." });
    } else toast.success(aboutWarden ? "Sent to the hostel manager" : "Complaint sent", { description: aboutWarden ? "Only the manager can see this." : "The warden has been told." });
    reset();
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) reset();
        onOpenChange(v);
      }}
      title="Report a problem"
      description="Describe it in any language. HostelHub sorts it and sets a deadline."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={description.trim().length < 8}>Send complaint</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="What's wrong?" htmlFor="c-desc" hint="Example: The switch near my bed sparks when I turn on the fan.">
          <Textarea id="c-desc" value={description} onChange={(e) => setDescription(e.target.value)} onBlur={() => void check(description)} placeholder="Tap kharab hai, paani band nahi hota…" />
        </Field>

        <div className="flex flex-wrap items-center gap-3">
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" id="c-photo" onChange={(e) => void onFile(e.target.files?.[0])} />
          <Button variant="secondary" size="sm" type="button" onClick={() => fileRef.current?.click()}>
            <ImagePlus className="size-4" aria-hidden />{photo ? "Change photo" : "Add a photo"}
          </Button>
          {photo && (
            <span className="flex items-center gap-2">
              <img src={photo} alt="Attached photo" className="size-12 rounded-md border border-border object-cover" />
              <button type="button" className="text-xs text-muted-foreground underline" onClick={() => setPhoto(undefined)}>Remove</button>
            </span>
          )}
        </div>

        <div className="rounded-lg border border-border p-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-[13px] font-medium text-secondary-foreground">{checking ? "Sorting your complaint…" : triage ? "Check these and change anything that's wrong" : "Type a description to fill these in"}</p>
            {triage && <AiChip source={triage.source} />}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Category" htmlFor="c-cat">
              <Select id="c-cat" value={category} onChange={(e) => setCategory(e.target.value as ComplaintCategory)}>
                {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="Priority" htmlFor="c-pri">
              <Select id="c-pri" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                <option value="P1">P1 · Safety risk</option>
                <option value="P2">P2 · Essential (water, power, lock)</option>
                <option value="P3">P3 · Comfort (fan, Wi-Fi)</option>
                <option value="P4">P4 · Minor</option>
              </Select>
            </Field>
            <Field label="Title" htmlFor="c-title" className="sm:col-span-2">
              <Input id="c-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Short title" />
            </Field>
          </div>
        </div>

        {(priority === "P1" || triage?.safety) && (
          <Alert tone="bad" title="We'll page the warden on duty">Stay away from the problem if it's unsafe. Expect a response within 30 minutes.</Alert>
        )}

        <Checkbox label="This is about a warden or staff member" description="It goes to the hostel manager only. The warden won't see it." checked={aboutWarden} onChange={setAboutWarden} />

        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}

function ComplaintCard({ c }: { c: Complaint }) {
  const now = useNow(30_000);
  const staff = useDb((s) => s.db.staff);
  const incidents = useDb((s) => s.db.incidents);
  const users = useDb((s) => s.db.users);
  const closeComplaint = useDb((s) => s.closeComplaint);
  const reopenComplaint = useDb((s) => s.reopenComplaint);
  const [expanded, setExpanded] = useState(false);
  const [rating, setRating] = useState(0);
  const [reopening, setReopening] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const assignee = staff.find((s) => s.id === c.assignedTo);
  const incident = incidents.find((i) => i.id === c.incidentId);
  const isOpen = OPEN.includes(c.status);
  const who = (by: string) => (by === "system" ? "HostelHub" : by === c.studentId ? "You" : users.find((u) => u.id === by)?.name ?? staff.find((s) => s.id === by)?.name ?? "Staff");

  const confirm = () => {
    if (!rating) return setError("Pick a rating first.");
    closeComplaint(c.id, rating);
    toast.success("Thanks for confirming");
  };
  const reopen = () => {
    const r = reopenComplaint(c.id, note);
    if (!r.ok) return setError(r.error);
    toast.success("Reopened. The warden has been told.");
    setReopening(false);
  };

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3.5">
          <IconChip icon={CATEGORY_ICON[c.category]} tone={c.priority === "P1" ? "bad" : c.priority === "P2" ? "warn" : "primary"} />
          <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{c.title}</h3>
            {c.aiSource && <AiChip source={c.aiSource} />}
            <span className="text-xs text-faint tnum">{c.code}</span>
          </div>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {CATEGORY_LABEL[c.category]} · reported {relTime(c.createdAt, now)}
            {assignee ? ` · ${assignee.name} is on it` : isOpen ? " · not assigned yet" : ""}
          </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <PriorityBadge p={c.priority} />
          <ComplaintBadge status={c.status} />
          {isOpen && c.status !== "resolved" && <SlaChip dueAt={c.slaDueAt} now={now} paused={c.status === "on_hold"} />}
        </div>
      </div>

      {c.status !== "rejected" && <Progress c={c} />}

      {incident && (
        <p className="mt-4 flex items-center gap-2 rounded-xl bg-primary-soft px-3 py-2 text-[13px] text-primary">
          <Layers className="size-4 shrink-0" aria-hidden />
          Grouped with {incident.complaintIds.length - 1} other {incident.complaintIds.length - 1 === 1 ? "report" : "reports"} on your floor: {incident.title}. One fix closes them all.
        </p>
      )}
      {c.status === "on_hold" && c.holdReason && <p className="mt-3 rounded-xl bg-warning-soft px-4 py-2.5 text-[13px] text-warning">On hold: {c.holdReason}. The deadline clock is paused.</p>}
      {c.aboutWarden && <p className="mt-2 text-xs text-muted-foreground">Sent to the manager only.</p>}

      {c.status === "resolved" && (
        <div className="mt-4 rounded-xl border border-success/30 bg-success-soft/50 p-4">
          {!reopening ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Is it fixed?</p>
                <div className="mt-1 flex gap-0.5" role="radiogroup" aria-label="Rate the fix">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} out of 5`} onClick={() => setRating(n)} className="rounded-md p-1 transition-transform duration-150 hover:scale-115 active:scale-95 motion-reduce:transform-none">
                      <Star className={cn("size-5", n <= rating ? "fill-warning text-warning" : "text-faint")} aria-hidden />
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => setReopening(true)}>Still broken</Button>
                <Button size="sm" onClick={confirm}>Looks fixed</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Field label="What's still wrong?" htmlFor={`re-${c.id}`}>
                <Textarea id={`re-${c.id}`} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-16" />
              </Field>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setReopening(false)}>Back</Button>
                <Button size="sm" onClick={reopen}>Reopen complaint</Button>
              </div>
            </div>
          )}
          {error && <p className="mt-2 text-xs text-danger" role="alert">{error}</p>}
        </div>
      )}
      {c.status === "closed" && c.rating && <p className="mt-2 text-[13px] text-muted-foreground">You rated the fix {c.rating}/5.</p>}

      <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded} className="mt-4 inline-flex items-center gap-1 border-t border-border pt-3 text-[13px] font-semibold text-primary">
        <ChevronDown className={cn("size-4 transition-transform", expanded && "rotate-180")} aria-hidden />
        {expanded ? "Hide history" : "Show history"}
      </button>
      {expanded && (
        <div className="mt-3 grid animate-[rise_260ms_var(--ease-out)] gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          <ol className="flex flex-col gap-2 border-l border-border pl-4">
            {c.events.map((e, i) => (
              <li key={i} className="relative text-[13px]">
                <span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-border-strong" aria-hidden />
                <span className="font-medium">{e.status === "note" ? "Note" : e.status === "reopened" ? "Reopened" : COMPLAINT_STATUS[e.status].label}</span>
                <span className="text-muted-foreground"> · {who(e.by)} · {fmtDayTime(e.at)}</span>
                {e.note && <span className="block text-muted-foreground">{e.note}</span>}
              </li>
            ))}
          </ol>
          {c.photo && <img src={c.photo} alt="Photo attached to the complaint" className="max-h-40 rounded-md border border-border object-cover" />}
        </div>
      )}
      <p className="sr-only">{c.description}</p>
    </Card>
  );
}
