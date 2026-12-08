import { Check, Copy, KeyRound, MessageCircle, Pencil, RefreshCw, Search, Trash2, UserMinus, UserPlus, Wrench } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useCurrentUser, useDb } from "@/lib/store";
import { CATEGORY_LABEL, currentBedOf } from "@/lib/rules";
import { fmtDate, money, plural } from "@/lib/format";
import type { Block, ComplaintCategory, User } from "@/lib/types";
import { Alert, Avatar, Badge, Button, Card, CardBody, CardHeader, Checkbox, Dialog, Empty, Field, Input, PageHeader, Segmented, Select, TabPanel, Tabs } from "@/components/ui";

interface Invite {
  code: string;
  role: "warden" | "manager";
  title: string | null;
  blockIds: string[];
  expiresAt: string;
  createdAt: string;
}

interface Access {
  joinCode: string | null;
  invites: Invite[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  setJoinCode: (c: string) => void;
}

function useAccess(): Access {
  const [joinCode, setJoinCode] = useState<string | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api<{ joinCode: string; invites: Invite[] }>("/api/hostel/access");
      setJoinCode(r.joinCode);
      setInvites(r.invites);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { joinCode, invites, loading, error, reload, setJoinCode };
}

const joinLink = (code: string) => `${window.location.origin}/join/${code}`;
const blocksText = (ids: string[] | undefined, blocks: Block[]) =>
  !ids?.length ? "All blocks" : ids.map((id) => blocks.find((b) => b.id === id)?.name).filter(Boolean).join(", ") || "All blocks";

export function ManagerPeople() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "students";
  const setTab = (v: string) => {
    const p = new URLSearchParams(params);
    p.set("tab", v);
    setParams(p, { replace: true });
  };
  const students = useDb((s) => s.db.students);
  const users = useDb((s) => s.db.users);
  const staff = useDb((s) => s.db.staff);
  const access = useAccess();
  const team = users.filter((u) => u.role !== "student");
  const activeStaff = staff.filter((s) => s.active !== false);
  const studentUsers = users.filter((u) => u.role === "student").length;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="People" description="Students who joined, your wardens and managers, and the maintenance staff complaints are assigned to." />
      <Tabs
        value={tab}
        onValueChange={setTab}
        tabs={[
          { value: "students", label: <>Students <Badge>{studentUsers}</Badge></> },
          { value: "join", label: "Invite students" },
          { value: "team", label: <>Wardens and managers <Badge>{team.length}</Badge></> },
          { value: "staff", label: <>Maintenance staff <Badge>{activeStaff.length}</Badge></> },
        ]}
      >
        <TabPanel value="students">
          <StudentsTab onInvite={() => setTab("join")} studentsCount={students.length} />
        </TabPanel>
        <TabPanel value="join">
          <JoinCodeTab access={access} />
        </TabPanel>
        <TabPanel value="team">
          <TeamTab access={access} />
        </TabPanel>
        <TabPanel value="staff">
          <StaffTab />
        </TabPanel>
      </Tabs>
    </div>
  );
}

/* ---------------- Share helpers ---------------- */

function CopyButton({ text, label, size = "sm" }: { text: string; label: string; size?: "sm" | "md" }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="secondary"
      size={size}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          toast.error("Couldn't copy. Select the text and copy it yourself.");
        }
      }}
    >
      {done ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {done ? "Copied" : label}
    </Button>
  );
}

function WhatsAppButton({ message, size = "sm" }: { message: string; size?: "sm" | "md" }) {
  return (
    <a
      href={`https://wa.me/?text=${encodeURIComponent(message)}`}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-border-strong bg-card font-medium text-foreground transition-colors hover:bg-muted ${size === "sm" ? "h-8 px-3 text-[13px]" : "h-9 px-3.5 text-sm"}`}
    >
      <MessageCircle className="size-4" aria-hidden /> Share on WhatsApp
    </a>
  );
}

/* ---------------- Students ---------------- */

function StudentsTab({ onInvite, studentsCount }: { onInvite: () => void; studentsCount: number }) {
  const students = useDb((s) => s.db.students);
  const users = useDb((s) => s.db.users);
  const beds = useDb((s) => s.db.beds);
  const rooms = useDb((s) => s.db.rooms);
  const removeMember = useDb((s) => s.removeMember);
  const [q, setQ] = useState("");
  const [removing, setRemoving] = useState<{ user: User; name: string; room: string | null } | null>(null);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return students
      .map((s) => {
        const user = users.find((u) => u.studentId === s.id);
        const bed = currentBedOf({ beds }, s.id);
        const room = bed ? rooms.find((r) => r.id === bed.roomId) : undefined;
        return { s, user, room: room ? `${room.number} · ${bed!.label}` : null };
      })
      .filter((r) => r.user)
      .filter(({ s, room }) => !needle || [s.name, s.roll, s.phone, s.course, room ?? ""].some((x) => x.toLowerCase().includes(needle)))
      .sort((a, b) => a.s.name.localeCompare(b.s.name));
  }, [students, users, beds, rooms, q]);

  const joined = students.filter((s) => users.some((u) => u.studentId === s.id)).length;

  if (studentsCount === 0)
    return (
      <Card>
        <Empty
          icon={<UserPlus className="size-5" aria-hidden />}
          title="No students yet"
          action={
            <Button onClick={onInvite}>
              <KeyRound className="size-4" aria-hidden /> Get the join code
            </Button>
          }
        >
          Students join with your hostel's code, fill in their details and book a bed. They show up here as soon as they join.
        </Empty>
      </Card>
    );

  return (
    <Card>
      <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
        <Field label="Search" htmlFor="ppl-q" className="w-full sm:w-72">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
            <Input id="ppl-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, roll number, room, phone…" className="pl-8" />
          </div>
        </Field>
        <p className="ml-auto text-[13px] text-muted-foreground tnum" aria-live="polite">
          {q ? `${rows.length} of ${plural(joined, "student")}` : plural(joined, "student")}
        </p>
      </div>
      {rows.length === 0 ? (
        <Empty title="No students match" action={<Button size="sm" variant="secondary" onClick={() => setQ("")}>Clear search</Button>} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[13px] text-muted-foreground">
                <th scope="col" className="px-4 py-2.5 font-medium">Student</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Course</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Room</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Phone</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Parent</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Credit</th>
                <th scope="col" className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ s, user, room }) => (
                <tr key={s.id} className="h-12 border-b border-border last:border-0 hover:bg-muted/50">
                  <td className="px-4">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={s.name} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium" title={s.name}>{s.name}</span>
                        <span className="block text-xs text-muted-foreground">{s.roll}</span>
                      </span>
                    </span>
                  </td>
                  <td className="px-3">
                    {s.course}
                    <span className="block text-xs text-muted-foreground">Year {s.year}</span>
                  </td>
                  <td className="px-3">{room ?? <span className="text-muted-foreground">No bed yet</span>}</td>
                  <td className="px-3 tnum">
                    <a href={`tel:${s.phone}`} className="hover:text-primary hover:underline">{s.phone}</a>
                  </td>
                  <td className="px-3">
                    <span className="block truncate" title={s.parentName}>{s.parentName}</span>
                    <a href={`tel:${s.parentPhone}`} className="block text-xs text-muted-foreground tnum hover:text-primary hover:underline">{s.parentPhone}</a>
                  </td>
                  <td className="px-3 text-right tnum">{s.credit > 0 ? money(s.credit) : <span className="text-muted-foreground">–</span>}</td>
                  <td className="px-4 text-right">
                    <Button size="sm" variant="ghost" onClick={() => setRemoving({ user: user!, name: s.name, room })} aria-label={`Remove ${s.name}'s access`}>
                      <UserMinus className="size-4" aria-hidden /> Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <RemoveDialog
        target={removing}
        detail={
          removing?.room
            ? `They can no longer sign in to this hostel. Their bed ${removing.room} is freed and offered to the waitlist. Bills, payments and complaints stay in the records.`
            : "They can no longer sign in to this hostel. Any booking or waitlist place is cancelled. Bills, payments and complaints stay in the records."
        }
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          const r = removeMember(removing!.user.id);
          if (r.ok) toast.success(`${removing!.name} removed`);
          else toast.error(r.error);
          setRemoving(null);
        }}
      />
    </Card>
  );
}

function RemoveDialog({ target, detail, onClose, onConfirm }: { target: { name: string } | null; detail: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(o) => !o && onClose()}
      title={target ? `Remove ${target.name}'s access?` : "Remove access?"}
      description={detail}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="danger" onClick={onConfirm}>
            <UserMinus className="size-4" aria-hidden /> Remove access
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted-foreground">To bring them back later, they join again with a code.</p>
    </Dialog>
  );
}

/* ---------------- Student join code ---------------- */

function JoinCodeTab({ access }: { access: Access }) {
  const hostelName = useDb((s) => s.db.settings.hostelName);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const code = access.joinCode;

  const rotate = async () => {
    setBusy(true);
    try {
      const r = await api<{ joinCode: string }>("/api/hostel/join-code", { method: "POST", body: {} });
      access.setJoinCode(r.joinCode);
      toast.success("New join code made. The old one no longer works.");
      setConfirm(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (access.error)
    return <Alert tone="bad" title="Couldn't load the join code" action={<Button size="sm" variant="secondary" onClick={() => void access.reload()}>Try again</Button>}>{access.error}</Alert>;

  const message = code ? `Join ${hostelName} on HostelHub to book your bed, pay fees and apply for leave. Open ${joinLink(code)} or enter the code ${code} after signing up.` : "";

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card>
        <CardHeader title="Student join code" description="Anyone with this code can join as a student. Share it on the notice board or in your students' group." />
        <CardBody className="flex flex-col gap-4">
          {access.loading && !code ? (
            <div className="h-16 animate-pulse rounded-md bg-muted" aria-label="Loading" />
          ) : code ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-md border border-border-strong bg-muted px-4 py-2.5 text-2xl font-semibold tracking-[0.25em] tnum" aria-label={`Join code ${code.split("").join(" ")}`}>
                  {code}
                </span>
                <CopyButton text={code} label="Copy code" size="md" />
              </div>
              <Field label="Join link" htmlFor="join-link" hint="Opens sign-up with the code filled in.">
                <div className="flex flex-wrap gap-2">
                  <Input id="join-link" readOnly value={joinLink(code)} onFocus={(e) => e.target.select()} className="min-w-0 flex-1" />
                  <CopyButton text={joinLink(code)} label="Copy link" size="md" />
                </div>
              </Field>
              <div className="flex flex-wrap gap-2">
                <WhatsAppButton message={message} size="md" />
                <CopyButton text={message} label="Copy message" size="md" />
              </div>
            </>
          ) : null}
        </CardBody>
      </Card>
      <Card className="h-fit">
        <CardHeader title="Code leaked?" description="Make a new code if it was shared somewhere it shouldn't be. Students who already joined aren't affected." />
        <CardBody>
          <Button variant="secondary" onClick={() => setConfirm(true)} disabled={!code}>
            <RefreshCw className="size-4" aria-hidden /> Make a new code
          </Button>
        </CardBody>
      </Card>

      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Make a new join code?"
        description="The current code and link stop working straight away. You'll need to share the new one."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="danger" loading={busy} onClick={() => void rotate()}>Make a new code</Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">Students who already joined keep their access.</p>
      </Dialog>
    </div>
  );
}

/* ---------------- Wardens and managers ---------------- */

function TeamTab({ access }: { access: Access }) {
  const users = useDb((s) => s.db.users);
  const blocks = useDb((s) => s.db.blocks);
  const removeMember = useDb((s) => s.removeMember);
  const me = useCurrentUser();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [removing, setRemoving] = useState<User | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const team = users.filter((u) => u.role !== "student").sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === "manager" ? -1 : 1));

  const cancelInvite = async (code: string) => {
    setCancelling(code);
    try {
      await api(`/api/invites/${code}`, { method: "DELETE" });
      toast.success("Invite cancelled");
      await access.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCancelling(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader
          title="Team"
          description="Wardens handle bookings, leave, complaints and the gate for their blocks. Managers also run money, rooms and settings."
          action={
            <Button onClick={() => setInviteOpen(true)}>
              <UserPlus className="size-4" aria-hidden /> Invite a warden
            </Button>
          }
        />
        <CardBody className="pt-3">
          <ul className="flex flex-col">
            {team.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-3 border-b border-border py-3 last:border-0">
                <Avatar name={u.name} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{u.name}</span>
                    <Badge tone={u.role === "manager" ? "info" : "neutral"}>{u.title || (u.role === "manager" ? "Manager" : "Warden")}</Badge>
                    {u.id === me?.id && <span className="text-xs text-muted-foreground">You</span>}
                  </span>
                  <span className="mt-0.5 block truncate text-[13px] text-muted-foreground" title={`${u.phone} · ${u.email}`}>
                    {[u.phone, u.email].filter(Boolean).join(" · ")}
                  </span>
                  {u.role === "warden" && <span className="block text-[13px] text-muted-foreground">Looks after: {blocksText(u.blockIds, blocks)}</span>}
                </span>
                <span className="flex gap-1">
                  {u.role === "warden" && (
                    <Button size="sm" variant="ghost" onClick={() => setEditing(u)}>
                      <Pencil className="size-4" aria-hidden /> Edit
                    </Button>
                  )}
                  {u.id !== me?.id && (
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(u)}>
                      <UserMinus className="size-4" aria-hidden /> Remove
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Pending invites" description="Each invite works once and expires after 7 days." />
        {access.error ? (
          <CardBody>
            <Alert tone="bad" title="Couldn't load invites" action={<Button size="sm" variant="secondary" onClick={() => void access.reload()}>Try again</Button>}>{access.error}</Alert>
          </CardBody>
        ) : access.invites.length === 0 ? (
          <Empty title={access.loading ? "Loading…" : "No pending invites"}>{access.loading ? undefined : "Invites you send show here until they're used."}</Empty>
        ) : (
          <ul>
            {access.invites.map((inv) => (
              <li key={inv.code} className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3">
                <span className="rounded border border-border bg-muted px-2 py-1 text-sm font-semibold tracking-[0.15em] tnum">{inv.code}</span>
                <span className="min-w-0 flex-1 text-[13px]">
                  <span className="block font-medium">{inv.title || (inv.role === "manager" ? "Manager" : "Warden")}</span>
                  <span className="block text-muted-foreground">
                    {inv.role === "warden" ? `${blocksText(inv.blockIds, blocks)} · ` : ""}Expires {fmtDate(new Date(inv.expiresAt).getTime())}
                  </span>
                </span>
                <span className="flex flex-wrap gap-2">
                  <CopyButton text={joinLink(inv.code)} label="Copy link" />
                  <Button size="sm" variant="ghost" loading={cancelling === inv.code} onClick={() => void cancelInvite(inv.code)}>
                    <Trash2 className="size-4" aria-hidden /> Cancel
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} blocks={blocks} onCreated={() => void access.reload()} />
      {editing && <EditWardenDialog user={editing} blocks={blocks} onClose={() => setEditing(null)} />}
      <RemoveDialog
        target={removing}
        detail={`${removing?.name ?? "They"} can no longer sign in to this hostel. Everything they approved stays in the audit log.`}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          const r = removeMember(removing!.id);
          if (r.ok) toast.success(`${removing!.name} removed`);
          else toast.error(r.error);
          setRemoving(null);
        }}
      />
    </div>
  );
}

function BlockPicker({ blocks, value, onChange }: { blocks: Block[]; value: string[]; onChange: (v: string[]) => void }) {
  if (blocks.length === 0) return <p className="text-[13px] text-muted-foreground">No blocks yet, so they'll see all blocks you add later.</p>;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-[13px] font-medium text-secondary-foreground">Blocks they look after</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {blocks.map((b) => (
          <Checkbox
            key={b.id}
            label={`${b.code} · ${b.name}`}
            description={b.gender === "F" ? "Girls" : "Boys"}
            checked={value.includes(b.id)}
            onChange={(on) => onChange(on ? [...value, b.id] : value.filter((x) => x !== b.id))}
          />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{value.length === 0 ? "None ticked: they see all blocks." : `${plural(value.length, "block")} ticked.`}</p>
    </fieldset>
  );
}

function InviteDialog({ open, onOpenChange, blocks, onCreated }: { open: boolean; onOpenChange: (v: boolean) => void; blocks: Block[]; onCreated: () => void }) {
  const hostelName = useDb((s) => s.db.settings.hostelName);
  const [role, setRole] = useState<"warden" | "manager">("warden");
  const [title, setTitle] = useState("");
  const [blockIds, setBlockIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);

  const close = (v: boolean) => {
    if (!v) {
      setRole("warden");
      setTitle("");
      setBlockIds([]);
      setError(null);
      setCode(null);
    }
    onOpenChange(v);
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ code: string }>("/api/invites", { body: { role, title: title.trim() || undefined, blockIds: role === "warden" ? blockIds : [] } });
      setCode(r.code);
      onCreated();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const who = title.trim() || (role === "manager" ? "a manager" : "a warden");
  const message = code ? `You're invited to ${hostelName} on HostelHub as ${who}. Open ${joinLink(code)} to create your account. The invite works once and expires in 7 days.` : "";

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={code ? "Invite ready" : "Invite a warden or manager"}
      description={code ? "Send this to them. It works once and expires in 7 days." : "They get a one-time code to create their account and join with this role."}
      footer={
        code ? (
          <Button onClick={() => close(false)}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={() => close(false)}>Cancel</Button>
            <Button loading={busy} onClick={() => void create()}>Create invite</Button>
          </>
        )
      }
    >
      {code ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-md border border-border-strong bg-muted px-4 py-2.5 text-xl font-semibold tracking-[0.2em] tnum">{code}</span>
            <CopyButton text={code} label="Copy code" size="md" />
          </div>
          <Field label="Invite link" htmlFor="inv-link">
            <div className="flex flex-wrap gap-2">
              <Input id="inv-link" readOnly value={joinLink(code)} onFocus={(e) => e.target.select()} className="min-w-0 flex-1" />
              <CopyButton text={joinLink(code)} label="Copy link" size="md" />
            </div>
          </Field>
          <div className="flex flex-wrap gap-2">
            <WhatsAppButton message={message} size="md" />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Role">
            <Segmented label="Role" value={role} onChange={setRole} options={[{ value: "warden", label: "Warden" }, { value: "manager", label: "Manager" }]} />
          </Field>
          <Field label="Title (optional)" htmlFor="inv-title" hint={role === "warden" ? "Shown to students, like Chief warden or Night warden." : "Like Accounts manager."}>
            <Input id="inv-title" value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} placeholder={role === "warden" ? "Chief warden" : "Hostel manager"} />
          </Field>
          {role === "warden" && <BlockPicker blocks={blocks} value={blockIds} onChange={setBlockIds} />}
          {role === "manager" && <p className="text-[13px] text-muted-foreground">Managers can see money, change rooms and rules, and remove people.</p>}
          {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        </div>
      )}
    </Dialog>
  );
}

function EditWardenDialog({ user, blocks, onClose }: { user: User; blocks: Block[]; onClose: () => void }) {
  const setWardenBlocks = useDb((s) => s.setWardenBlocks);
  const [title, setTitle] = useState(user.title ?? "");
  const [blockIds, setBlockIds] = useState<string[]>(user.blockIds ?? []);
  const save = () => {
    const r = setWardenBlocks(user.id, blockIds, title.trim());
    if (r.ok) {
      toast.success(`${user.name} updated`);
      onClose();
    } else toast.error(r.error);
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Edit ${user.name}`}
      description="Wardens see bookings, leave, complaints and gate activity only for their blocks."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Title" htmlFor="ew-title">
          <Input id="ew-title" value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} placeholder="Warden" />
        </Field>
        <BlockPicker blocks={blocks} value={blockIds} onChange={setBlockIds} />
      </div>
    </Dialog>
  );
}

/* ---------------- Maintenance staff ---------------- */

const TRADES = Object.keys(CATEGORY_LABEL) as ComplaintCategory[];

function StaffTab() {
  const staff = useDb((s) => s.db.staff);
  const complaints = useDb((s) => s.db.complaints);
  const addStaff = useDb((s) => s.addStaff);
  const removeStaff = useDb((s) => s.removeStaff);
  const [name, setName] = useState("");
  const [trade, setTrade] = useState<ComplaintCategory>("electrical");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const active = staff.filter((s) => s.active !== false).sort((a, b) => a.trade.localeCompare(b.trade) || a.name.localeCompare(b.name));
  const openFor = (id: string) => complaints.filter((c) => c.assignedTo === id && ["assigned", "in_progress", "on_hold", "escalated"].includes(c.status)).length;

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const r = addStaff({ name: name.trim(), trade, phone });
    if (!r.ok) return setError(r.error);
    toast.success(`${name.trim()} added`);
    setName("");
    setPhone("");
    setError(null);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card>
        <CardHeader title="Maintenance staff" description="The people complaints get assigned to. Wardens see them sorted by trade when assigning a complaint." />
        {active.length === 0 ? (
          <Empty icon={<Wrench className="size-5" aria-hidden />} title="No staff yet">
            Add your electrician, plumber, carpenter and cleaners so wardens can assign complaints to them.
          </Empty>
        ) : (
          <ul className="mt-2">
            {active.map((s) => {
              const n = openFor(s.id);
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3">
                  <Avatar name={s.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{s.name}</span>
                    <span className="block text-[13px] text-muted-foreground tnum">
                      {CATEGORY_LABEL[s.trade]} · <a href={`tel:${s.phone}`} className="hover:text-primary hover:underline">{s.phone}</a>
                    </span>
                  </span>
                  {n > 0 && <Badge tone="warn">{plural(n, "open job")}</Badge>}
                  <Button size="sm" variant="ghost" onClick={() => setRemoving({ id: s.id, name: s.name })} aria-label={`Remove ${s.name}`}>
                    <Trash2 className="size-4" aria-hidden /> Remove
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card className="h-fit">
        <CardHeader title="Add staff" />
        <CardBody>
          <form onSubmit={add} className="flex flex-col gap-4" noValidate>
            <Field label="Name" htmlFor="st-name">
              <Input id="st-name" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Trade" htmlFor="st-trade" hint="Complaints of this type are suggested for them first.">
              <Select id="st-trade" value={trade} onChange={(e) => setTrade(e.target.value as ComplaintCategory)}>
                {TRADES.map((t) => (
                  <option key={t} value={t}>{CATEGORY_LABEL[t]}</option>
                ))}
              </Select>
            </Field>
            <Field label="Mobile number" htmlFor="st-phone" error={error ?? undefined}>
              <Input id="st-phone" inputMode="numeric" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} className="tnum" />
            </Field>
            <Button type="submit" disabled={!name.trim() || phone.length !== 10}>
              <UserPlus className="size-4" aria-hidden /> Add staff
            </Button>
          </form>
        </CardBody>
      </Card>

      <Dialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={removing ? `Remove ${removing.name}?` : "Remove staff?"}
        description="They won't be offered for new complaints. Complaints they already worked on still show their name."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                const r = removeStaff(removing!.id);
                if (r.ok) toast.success(`${removing!.name} removed`);
                else toast.error(r.error);
                setRemoving(null);
              }}
            >
              Remove
            </Button>
          </>
        }
      >
        {removing && openFor(removing.id) > 0 ? (
          <p className="text-sm text-warning">They still have {plural(openFor(removing.id), "open job")}. Reassign those from Complaints.</p>
        ) : (
          <p className="text-sm text-muted-foreground">You can add them again later.</p>
        )}
      </Dialog>
    </div>
  );
}

