import { ScrollText, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useDb } from "@/lib/store";
import { fmtDayTime, plural, relTime } from "@/lib/format";
import { Button, Card, Empty, Field, Input, PageHeader, Select } from "@/components/ui";
import { PAGE_CLS } from "@/features/warden/bits";

const PAGE = 50;

/** Splits entries into "Today", "Yesterday" and dated groups, keeping their order. */
function groupByDay<T extends { at: number }>(items: T[]): [string, T[]][] {
  const key = (t: number) => new Date(t).toDateString();
  const today = key(Date.now());
  const yesterday = key(Date.now() - 86_400_000);
  const out: [string, T[]][] = [];
  for (const it of items) {
    const k = key(it.at);
    const label = k === today ? "Today" : k === yesterday ? "Yesterday" : new Date(it.at).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    const last = out[out.length - 1];
    if (last && last[0] === label) last[1].push(it);
    else out.push([label, [it]]);
  }
  return out;
}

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
    <div className={PAGE_CLS}>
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
          <div className="px-5 py-4">
            {groupByDay(pageRows).map(([day, items]) => (
              <section key={day} className="mb-5 last:mb-0" aria-label={day}>
                <h3 className="sticky top-16 z-[1] mb-2 inline-flex rounded-full bg-muted px-3 py-1 text-xs font-semibold text-secondary-foreground">{day}</h3>
                <ol className="relative ml-[15px] border-l border-border">
                  {items.map((a) => (
                    <li key={a.id} className="relative pb-4 pl-6 last:pb-1">
                      <span aria-hidden className="absolute top-1.5 -left-[5px] size-[9px] rounded-full bg-primary ring-4 ring-card" />
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="text-sm font-semibold">{a.action}</span>
                        <span className="text-[13px] text-muted-foreground">by {who(a.actor)}</span>
                        <time className="ml-auto text-xs text-faint tnum" dateTime={new Date(a.at).toISOString()} title={fmtDayTime(a.at)}>
                          {relTime(a.at)}
                        </time>
                      </div>
                      <p className="mt-0.5 text-[13px] text-secondary-foreground [overflow-wrap:anywhere]">{a.detail}</p>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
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
