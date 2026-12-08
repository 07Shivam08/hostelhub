import { Megaphone, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { useDb } from "@/lib/store";
import { fmtDayTime, relTime } from "@/lib/format";
import { Badge, Button, Card, Checkbox, Dialog, Empty, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { useWardenScope } from "./Today";

export function WardenNotices() {
  const scope = useWardenScope();
  const notices = useDb((s) => s.db.notices);
  const users = useDb((s) => s.db.users);
  const blocks = useDb((s) => s.db.blocks);
  const [params, setParams] = useSearchParams();
  const open = params.get("new") === "1";
  const setOpen = (v: boolean) => setParams(v ? { new: "1" } : {}, { replace: true });

  const visible = useMemo(() => notices.filter((n) => n.audience === "all" || scope.blockIds.has(n.audience)).sort((a, b) => b.at - a.at), [notices, scope]);
  const audienceLabel = (a: string) => (a === "all" ? "Everyone" : `${blocks.find((b) => b.id === a)?.name ?? "Block"} block`);

  return (
    <div className="page-enter">
      <PageHeader
        title="Notices"
        description="Notices appear in students' apps straight away. Urgent ones are highlighted at the top of their home screen."
        action={
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" aria-hidden /> Post a notice
          </Button>
        }
      />
      <Card>
        {visible.length === 0 ? (
          <Empty icon={<Megaphone />} title="No notices yet" action={<Button variant="secondary" onClick={() => setOpen(true)}>Post the first notice</Button>}>
            Notices reach students in the blocks you choose.
          </Empty>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((n) => (
              <li key={n.id} className="px-4 py-4">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold">{n.title}</h2>
                  {n.urgent && <Badge tone="bad">Urgent</Badge>}
                  <Badge>{audienceLabel(n.audience)}</Badge>
                </div>
                <p className="max-w-[70ch] text-[15px] text-secondary-foreground">{n.body}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {users.find((u) => u.id === n.by)?.name ?? "Hostel office"} · <span title={fmtDayTime(n.at)}>{relTime(n.at)}</span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {open && <NoticeDialog onClose={() => setOpen(false)} />}
    </div>
  );
}

function NoticeDialog({ onClose }: { onClose: () => void }) {
  const scope = useWardenScope();
  const postNotice = useDb((s) => s.postNotice);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState(scope.isWarden && scope.scopedBlocks.length === 1 ? scope.scopedBlocks[0].id : "all");
  const [urgent, setUrgent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    if (!title.trim()) return setError("Add a title.");
    if (body.trim().length < 10) return setError("Write a few more words so students know what to do.");
    postNotice({ title: title.trim(), body: body.trim(), audience, urgent });
    toast.success(urgent ? "Posted and highlighted for students" : "Notice posted");
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Post a notice"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Post notice</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Title" htmlFor="n-title">
          <Input id="n-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Water supply off on floor 2" autoFocus />
        </Field>
        <Field label="Message" htmlFor="n-body">
          <Textarea id="n-body" value={body} onChange={(e) => setBody(e.target.value)} placeholder="What's happening, until when, and what students should do." />
        </Field>
        <Field label="Who should see it" htmlFor="n-aud">
          <Select id="n-aud" value={audience} onChange={(e) => setAudience(e.target.value)}>
            {(!scope.isWarden || scope.scopedBlocks.length > 1) && <option value="all">Everyone</option>}
            {scope.scopedBlocks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} block
              </option>
            ))}
          </Select>
        </Field>
        <Checkbox label="Urgent" description="Highlighted at the top of students' home screen. Use for safety, water or power outages." checked={urgent} onChange={setUrgent} />
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
