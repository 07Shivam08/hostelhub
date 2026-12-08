import { ScrollText, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useDb } from "@/lib/store";
import { fmtDayTime, plural, relTime } from "@/lib/format";
import { Button, Card, Empty, Field, Input, PageHeader, Select } from "@/components/ui";

const PAGE = 50;

export function ManagerAudit() {
  const audit = useDb((s) => s.db.audit);
  const users = useDb((s) => s.db.users);
  const students = useDb((s) => s.db.students);
  const [action, setAction] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);

  const who = useMemo(() => {
    const m = new Map<string, string>();
    users.forEach((u) => m.set(u.id, u.name));
    students.forEach((s) => m.set(s.id, s.name));
    m.set("system", "System");
    m.set("gate", "Gate");
    m.set("parent", "Parent (approval link)");
    return (id: string) => m.get(id) ?? "Former member";
  }, [users, students]);

  const actions = useMemo(() => [...new Set(audit.map((a) => a.action))].sort(), [audit]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return audit.filter(
      (a) =>
        (action === "all" || a.action === action) &&
        (!needle || a.detail.toLowerCase().includes(needle) || a.action.toLowerCase().includes(needle) || who(a.actor).toLowerCase().includes(needle)),
    );
  }, [audit, action, q, who]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const pageRows = rows.slice(cur * PAGE, cur * PAGE + PAGE);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Audit log" description="Every approval, override, money change and settings change, with who did it and when. Entries can't be edited." />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
          <Field label="Search" htmlFor="au-q" className="w-full sm:w-64">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
              <Input
                id="au-q"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(0);
                }}
                placeholder="Name, room, invoice…"
                className="pl-8"
              />
            </div>
          </Field>
          <Field label="Action" htmlFor="au-action" className="w-56">
            <Select
              id="au-action"
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All actions</option>
              {actions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
          </Field>
          <p className="ml-auto text-[13px] text-muted-foreground tnum" aria-live="polite">
            {plural(rows.length, "entry", "entries")}
          </p>
        </div>

        {rows.length === 0 ? (
          <Empty
            icon={<ScrollText />}
            title={audit.length ? "No entries match" : "Nothing logged yet"}
            action={
              audit.length ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setQ("");
                    setAction("all");
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          >
            {audit.length ? undefined : "Approvals and changes show up here as people use HostelHub."}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] table-fixed text-sm">
              <colgroup>
                <col className="w-44" />
                <col className="w-40" />
                <col className="w-44" />
                <col />
              </colgroup>
              <thead>
                <tr className="border-b border-border text-left text-[13px] text-muted-foreground">
                  <th scope="col" className="px-4 py-2.5 font-medium">When</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Who</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Action</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((a) => (
                  <tr key={a.id} className="border-b border-border align-top last:border-0">
                    <td className="px-4 py-2.5 tnum" title={fmtDayTime(a.at)}>
                      <span className="block">{relTime(a.at)}</span>
                      <span className="block text-xs text-muted-foreground">{fmtDayTime(a.at)}</span>
                    </td>
                    <td className="truncate px-3 py-2.5" title={who(a.actor)}>{who(a.actor)}</td>
                    <td className="px-3 py-2.5 font-medium">{a.action}</td>
                    <td className="px-4 py-2.5 text-secondary-foreground [overflow-wrap:anywhere]">{a.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {rows.length > PAGE && (
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-[13px]">
            <span className="text-muted-foreground tnum">
              Page {cur + 1} of {pages}
            </span>
            <span className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={cur === 0} onClick={() => setPage(cur - 1)}>
                Previous
              </Button>
              <Button size="sm" variant="secondary" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>
                Next
              </Button>
            </span>
          </div>
        )}
      </Card>
    </div>
  );
}
