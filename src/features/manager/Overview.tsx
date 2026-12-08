import { AlertTriangle, ArrowRight, CircleCheck, Circle, Clock, Utensils } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useDb } from "@/lib/store";
import { CATEGORY_LABEL, DAY, invoiceState, invoiceTotal } from "@/lib/rules";
import { insightText, mealDigest, type FaultCluster, type Source, type Theme } from "@/lib/ai";
import { cn, duration, fmtDate, money, moneyShort, plural, relTime } from "@/lib/format";
import { AiChip, Badge, Card, CardBody, CardHeader, Empty, PageHeader, useNow } from "@/components/ui";
import type { ComplaintCategory, Meal } from "@/lib/types";

const OPEN_DONE = new Set(["closed", "rejected", "merged", "resolved"]);

const axisTick = { fill: "var(--muted-foreground)", fontSize: 12 };
const tooltipStyle = {
  contentStyle: {
    background: "var(--card)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    fontSize: 13,
    color: "var(--foreground)",
    boxShadow: "var(--shadow-float)",
  },
  labelStyle: { color: "var(--foreground)", fontWeight: 600 },
  itemStyle: { color: "var(--foreground)" },
  cursor: { fill: "var(--muted)" },
};

function median(xs: number[]) {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function periodOf(t: number) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function ManagerOverview() {
  const now = useNow(30_000);
  const beds = useDb((s) => s.db.beds);
  const rooms = useDb((s) => s.db.rooms);
  const blocks = useDb((s) => s.db.blocks);
  const invoices = useDb((s) => s.db.invoices);
  const payments = useDb((s) => s.db.payments);
  const complaints = useDb((s) => s.db.complaints);
  const waitlist = useDb((s) => s.db.waitlist);
  const ratings = useDb((s) => s.db.ratings);
  const students = useDb((s) => s.db.students);
  const users = useDb((s) => s.db.users);
  const staff = useDb((s) => s.db.staff);
  const upiId = useDb((s) => s.db.settings.upiId);
  const hostelName = useDb((s) => s.db.settings.hostelName);

  const setup = [
    { done: blocks.length > 0 && rooms.length > 0, title: "Add blocks and rooms", text: "Floors, rooms per floor and rent. Beds are created for you.", to: "/manager/inventory", cta: "Rooms and pricing" },
    { done: users.some((u) => u.role === "warden"), title: "Invite your wardens", text: "Send each warden a one-time invite. Choose which blocks they look after.", to: "/manager/people", cta: "People" },
    { done: students.length > 0, title: "Share the student join code", text: "Put it on the notice board or in your students' group. They sign up and book a bed.", to: "/manager/people", cta: "Get the code" },
    { done: staff.some((x) => x.active !== false), title: "Add maintenance staff", text: "Electricians, plumbers and cleaners that complaints get assigned to.", to: "/manager/people", cta: "Add staff" },
    { done: Boolean(upiId), title: "Set your UPI ID for fees", text: "Students pay from any UPI app and you confirm the UTR. Without it, fees are paid at the office.", to: "/manager/settings", cta: "Settings" },
  ];
  const setupLeft = setup.filter((x) => !x.done).length;
  const brandNew = rooms.length === 0 && students.length === 0;

  /* ---------- KPIs ---------- */
  const occ = useMemo(() => {
    const total = beds.length;
    const occupied = beds.filter((b) => b.status === "occupied").length;
    const held = beds.filter((b) => b.status === "held").length;
    const blocked = beds.filter((b) => b.status === "blocked").length;
    return { total, occupied, held, blocked, pct: total ? Math.round((occupied / total) * 100) : 0 };
  }, [beds]);

  const period = periodOf(now);
  const money_ = useMemo(() => {
    const cur = invoices.filter((i) => i.period === period);
    const billed = cur.reduce((s, i) => s + invoiceTotal(i), 0);
    const collected = cur.reduce((s, i) => s + Math.min(invoiceTotal(i), invoiceState(i, payments, now).paid), 0);
    return { billed, collected, pct: billed ? Math.round((collected / billed) * 100) : 0, count: cur.length };
  }, [invoices, payments, period, now]);

  const open = useMemo(() => {
    const list = complaints.filter((c) => !OPEN_DONE.has(c.status));
    const late = list.filter((c) => c.status === "escalated" || (c.status !== "on_hold" && c.slaDueAt && c.slaDueAt < now)).length;
    return { count: list.length, late };
  }, [complaints, now]);

  const fixTime = useMemo(() => {
    const fixed = (from: number, to: number) =>
      complaints.filter((c) => c.resolvedAt && c.resolvedAt >= from && c.resolvedAt < to).map((c) => c.resolvedAt! - c.createdAt);
    const cur = median(fixed(now - 30 * DAY, now + 1));
    const prev = median(fixed(now - 60 * DAY, now - 30 * DAY));
    return { cur, prev };
  }, [complaints, now]);

  /* ---------- Charts ---------- */
  const byCategory = useMemo(() => {
    const start = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime();
    const counts = new Map<ComplaintCategory, number>();
    complaints.filter((c) => c.createdAt >= start).forEach((c) => counts.set(c.category, (counts.get(c.category) ?? 0) + 1));
    return [...counts.entries()].map(([k, v]) => ({ name: CATEGORY_LABEL[k], count: v })).sort((a, b) => b.count - a.count);
  }, [complaints, now]);

  const byBlock = useMemo(
    () =>
      blocks.map((b) => {
        const roomIds = new Set(rooms.filter((r) => r.blockId === b.id).map((r) => r.id));
        const bb = beds.filter((x) => roomIds.has(x.roomId));
        return { name: b.name, Occupied: bb.filter((x) => x.status === "occupied").length, Capacity: bb.length };
      }),
    [blocks, rooms, beds],
  );

  const collections = useMemo(() => {
    const d = new Date(now);
    const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    const curIds = new Set(invoices.filter((i) => i.period === period).map((i) => i.id));
    const days = d.getDate();
    const perDay = new Array(days).fill(0);
    payments
      .filter((p) => p.status === "captured" && curIds.has(p.invoiceId) && (p.settledAt ?? p.createdAt) >= start)
      .forEach((p) => {
        const day = new Date(p.settledAt ?? p.createdAt).getDate();
        if (day <= days) perDay[day - 1] += p.amount;
      });
    let run = 0;
    return perDay.map((v, i) => {
      run += v;
      return { day: i + 1, total: Math.round(run / 100) };
    });
  }, [payments, invoices, period, now]);

  /* ---------- Repeat-fault insight ---------- */
  const top = useMemo<FaultCluster | null>(() => {
    const since = now - 30 * DAY;
    const groups = new Map<string, typeof complaints>();
    for (const c of complaints) {
      if (c.createdAt < since || c.status === "merged") continue;
      const room = rooms.find((r) => r.id === c.roomId);
      if (!room) continue;
      const g = groups.get(room.fixture) ?? [];
      g.push(c);
      groups.set(room.fixture, g);
    }
    const clusters = [...groups.entries()]
      .filter(([, g]) => g.length >= 3)
      .map(([fixture, g]) => {
        const cats = new Map<ComplaintCategory, number>();
        g.forEach((c) => cats.set(c.category, (cats.get(c.category) ?? 0) + 1));
        const category = [...cats.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const rated = g.filter((c) => c.rating);
        return {
          fixture,
          rooms: [...new Set(g.map((c) => rooms.find((r) => r.id === c.roomId)!.number))].sort(),
          count: g.length,
          category,
          avgRating: rated.length ? Math.round((rated.reduce((s, c) => s + (c.rating ?? 0), 0) / rated.length) * 10) / 10 : null,
          complaintIds: g.map((c) => c.id),
        } satisfies FaultCluster;
      })
      .sort((a, b) => b.count - a.count);
    return clusters[0] ?? null;
  }, [complaints, rooms, now]);

  const [insight, setInsight] = useState<{ text: string; source: Source } | null>(null);
  const topKey = top ? `${top.fixture}:${top.count}` : "";
  useEffect(() => {
    if (!top) return;
    let live = true;
    setInsight(null);
    insightText(top).then((r) => live && setInsight(r));
    return () => {
      live = false;
    };
  }, [topKey]); // eslint-disable-line

  /* ---------- Vacancy forecast ---------- */
  const vacancy = useMemo(() => {
    const occ = beds.filter((b) => b.status === "occupied" && b.vacatesOn);
    return {
      in30: occ.filter((b) => b.vacatesOn! <= now + 30 * DAY).length,
      in60: occ.filter((b) => b.vacatesOn! <= now + 60 * DAY).length,
      free: beds.filter((b) => b.status === "free").length,
      waiting: waitlist.filter((w) => w.status === "waiting" || w.status === "offered").length,
      medical: waitlist.filter((w) => (w.status === "waiting" || w.status === "offered") && w.priority === "medical").length,
    };
  }, [beds, waitlist, now]);

  /* ---------- Mess ---------- */
  const mess = useMemo(() => {
    const cutoff = new Date(now - 14 * DAY).toISOString().slice(0, 10);
    const recent = ratings.filter((r) => r.date >= cutoff);
    const meals: Meal[] = ["breakfast", "lunch", "snacks", "dinner"];
    const avg = meals.map((m) => {
      const rs = recent.filter((r) => r.meal === m);
      return { meal: m, avg: rs.length ? rs.reduce((s, r) => s + r.rating, 0) / rs.length : null, n: rs.length };
    });
    const comments = recent.filter((r) => r.comment).map((r) => ({ meal: r.meal, comment: r.comment! }));
    return { avg, comments };
  }, [ratings, now]);

  const [themes, setThemes] = useState<{ themes: Theme[]; source: Source } | null>(null);
  useEffect(() => {
    let live = true;
    mealDigest(mess.comments).then((r) => live && setThemes(r));
    return () => {
      live = false;
    };
  }, [mess.comments.length]); // eslint-disable-line

  const verifying = useMemo(() => payments.filter((p) => p.status === "verifying").sort((a, b) => a.createdAt - b.createdAt), [payments]);
  const studentName = (id: string) => students.find((s) => s.id === id)?.name ?? "Student";

  const fixDelta = fixTime.cur !== null && fixTime.prev !== null ? fixTime.prev - fixTime.cur : null;

  const checklist = (
    <Card>
      <CardHeader
        title={brandNew ? `Set up ${hostelName}` : "Finish setting up"}
        description={`${setup.length - setupLeft} of ${setup.length} done. Numbers and charts fill in as students join and use HostelHub.`}
      />
      <CardBody className="pt-2">
        <ol className="flex flex-col">
          {setup.map((step) => (
            <li key={step.title} className="flex flex-wrap items-center gap-3 border-b border-border py-3 last:border-0">
              {step.done ? <CircleCheck className="size-5 shrink-0 text-success" aria-label="Done" /> : <Circle className="size-5 shrink-0 text-faint" aria-label="Not done" />}
              <span className="min-w-0 flex-1">
                <span className={cn("block text-sm font-medium", step.done && "text-muted-foreground line-through")}>{step.title}</span>
                {!step.done && <span className="block text-[13px] text-muted-foreground">{step.text}</span>}
              </span>
              {!step.done && (
                <Link to={step.to} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                  {step.cta} <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              )}
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );

  if (brandNew)
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="Overview" description="Occupancy, collections and complaints show here once your hostel is set up." />
        {checklist}
      </div>
    );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Overview" description={`Live numbers for ${new Date(now).toLocaleString("en-IN", { month: "long", year: "numeric" })}. Every figure links to the list behind it.`} />
      {setupLeft > 0 && checklist}

      {/* KPI row: occupancy leads */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1.3fr_1fr_1fr_1fr]">
        <Link to="/manager/inventory" className="group rounded-lg border border-border bg-card p-4 transition-colors hover:border-border-strong">
          <p className="text-[13px] font-medium text-muted-foreground">Occupancy</p>
          <p className="mt-1 text-[32px] leading-none font-semibold tnum">{occ.pct}%</p>
          <p className="mt-2 text-[13px] text-muted-foreground tnum">
            {occ.occupied} of {occ.total} beds · {occ.held} on hold · {occ.blocked} blocked
          </p>
          <span className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-primary">
            Rooms <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </span>
        </Link>
        <Link to="/manager/money" className="rounded-lg border border-border bg-card p-4 transition-colors hover:border-border-strong">
          <p className="text-[13px] font-medium text-muted-foreground">Collected this month</p>
          <p className="mt-1 text-2xl font-semibold tnum">{moneyShort(money_.collected)}</p>
          <p className="mt-2 text-[13px] text-muted-foreground tnum">
            {money_.pct}% of {moneyShort(money_.billed)} billed
          </p>
        </Link>
        <Link to="/manager/complaints" className="rounded-lg border border-border bg-card p-4 transition-colors hover:border-border-strong">
          <p className="text-[13px] font-medium text-muted-foreground">Open complaints</p>
          <p className="mt-1 text-2xl font-semibold tnum">{open.count}</p>
          {open.late > 0 ? (
            <p className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-danger tnum">
              <AlertTriangle className="size-3.5" aria-hidden /> {open.late} past deadline
            </p>
          ) : (
            <p className="mt-2 text-[13px] text-muted-foreground">None past deadline</p>
          )}
        </Link>
        <Link to="/manager/complaints" className="rounded-lg border border-border bg-card p-4 transition-colors hover:border-border-strong">
          <p className="text-[13px] font-medium text-muted-foreground">Median fix time, 30 days</p>
          <p className="mt-1 text-2xl font-semibold tnum">{fixTime.cur !== null ? duration(fixTime.cur) : "No fixes"}</p>
          {fixDelta !== null ? (
            <p className={cn("mt-2 text-[13px] font-medium tnum", fixDelta >= 0 ? "text-success" : "text-danger")}>
              {fixDelta >= 0 ? `${duration(fixDelta)} faster` : `${duration(-fixDelta)} slower`} than the 30 days before
            </p>
          ) : (
            <p className="mt-2 text-[13px] text-muted-foreground">No earlier data to compare</p>
          )}
        </Link>
      </div>

      {/* Insight + vacancy */}
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="rounded-lg border border-ai/40 bg-ai-soft p-4">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {insight ? <AiChip source={insight.source} /> : <AiChip source="ai" />}
            <h2 className="text-base font-semibold">Repeat fault this month</h2>
          </div>
          {!top ? (
            <p className="text-sm text-secondary-foreground">No fixture has 3 or more complaints in the last 30 days.</p>
          ) : (
            <>
              <p className="text-sm text-foreground" aria-live="polite">
                {insight ? insight.text : <span className="text-muted-foreground">Reading the pattern…</span>}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {top.rooms.map((r) => (
                  <Badge key={r}>{r}</Badge>
                ))}
                <Badge tone="warn">{plural(top.count, "complaint")}</Badge>
                {top.avgRating !== null && <Badge>Avg rating {top.avgRating}/5</Badge>}
              </div>
              <Link to="/manager/complaints" className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary">
                Open the {top.count} complaints <ArrowRight className="size-3.5" aria-hidden />
              </Link>
              <p className="mt-2 text-xs text-muted-foreground">Counts come from the complaints table; AI only writes the explanation.</p>
            </>
          )}
        </div>
        <Card>
          <CardHeader title="Beds coming free" description="From expected move-out dates" />
          <CardBody className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-2xl font-semibold tnum">{vacancy.free}</p>
              <p className="text-[13px] text-muted-foreground">Free right now</p>
            </div>
            <div>
              <p className="text-2xl font-semibold tnum">{vacancy.waiting}</p>
              <p className="text-[13px] text-muted-foreground">On the waitlist{vacancy.medical ? `, ${vacancy.medical} medical` : ""}</p>
            </div>
            <div>
              <p className="text-2xl font-semibold tnum">{vacancy.in30}</p>
              <p className="text-[13px] text-muted-foreground">Within 30 days</p>
            </div>
            <div>
              <p className="text-2xl font-semibold tnum">{vacancy.in60}</p>
              <p className="text-[13px] text-muted-foreground">Within 60 days</p>
            </div>
            <p className="col-span-2 text-xs text-muted-foreground">Freed beds are offered to matching waitlist students automatically.</p>
          </CardBody>
        </Card>
      </div>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Complaints this month by type" description={plural(byCategory.reduce((s, x) => s + x.count, 0), "complaint")} />
          <CardBody>
            {byCategory.length === 0 ? (
              <Empty title="No complaints this month" />
            ) : (
              <div style={{ height: Math.max(160, byCategory.length * 34 + 30) }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={byCategory} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 8 }} barCategoryGap={6}>
                    <CartesianGrid horizontal={false} stroke="var(--border)" />
                    <XAxis type="number" allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="name" width={84} tick={axisTick} axisLine={false} tickLine={false} />
                    <Tooltip {...tooltipStyle} formatter={(v) => [`${v}`, "Complaints"]} />
                    <Bar dataKey="count" name="Complaints" fill="var(--chart-1)" radius={[0, 4, 4, 0]} maxBarSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Occupancy by block" description="Occupied beds against capacity" />
          <CardBody>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byBlock} margin={{ top: 4, right: 8, bottom: 4, left: -16 }} barGap={2}>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="name" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} />
                  <Tooltip {...tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 13, color: "var(--muted-foreground)" }} iconType="square" iconSize={10} />
                  <Bar dataKey="Occupied" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="Capacity" fill="var(--chart-3)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Collections this month" description={`Running total, ${money(money_.collected)} of ${money(money_.billed)} billed`} />
          <CardBody>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={collections} margin={{ top: 4, right: 16, bottom: 4, left: 8 }}>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="day" tick={axisTick} axisLine={false} tickLine={false} tickFormatter={(d) => `${d}`} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} width={64} tickFormatter={(v) => moneyShort(Number(v) * 100)} />
                  <Tooltip
                    {...tooltipStyle}
                    cursor={{ stroke: "var(--border-strong)" }}
                    labelFormatter={(d) => `Day ${d}`}
                    formatter={(v) => [money(Number(v) * 100), "Collected so far"]}
                  />
                  <Area type="monotone" dataKey="total" stroke="var(--chart-1)" strokeWidth={2} fill="var(--chart-1)" fillOpacity={0.12} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Mess + verifying */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Mess feedback, last 14 days"
            description={plural(mess.comments.length, "comment")}
            action={themes && <AiChip source={themes.source} />}
          />
          <CardBody className="grid gap-4 sm:grid-cols-[150px_minmax(0,1fr)]">
            <table className="w-full text-sm">
              <caption className="sr-only">Average rating per meal</caption>
              <tbody>
                {mess.avg.map((m) => (
                  <tr key={m.meal} className="border-b border-border last:border-0">
                    <th scope="row" className="py-1.5 text-left font-normal text-muted-foreground capitalize">{m.meal}</th>
                    <td className={cn("py-1.5 text-right font-medium tnum", m.avg !== null && m.avg < 3 && "text-danger")}>
                      {m.avg !== null ? `${m.avg.toFixed(1)}/5` : "–"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="min-w-0">
              {!themes ? (
                <p className="text-sm text-muted-foreground">Grouping comments…</p>
              ) : themes.themes.length === 0 ? (
                <Empty icon={<Utensils />} title="No comments yet" />
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {themes.themes.map((t) => (
                    <li key={`${t.meal}-${t.theme}`} className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate" title={t.theme}>
                        {t.theme} <span className="text-muted-foreground capitalize">· {t.meal}</span>
                      </span>
                      <Badge tone={t.tone === "good" ? "good" : "warn"}>{plural(t.count, "mention")}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="UPI payments to confirm" description="Match each UTR with your bank statement in Money" />
          <CardBody>
            {verifying.length === 0 ? (
              <Empty title="Nothing to confirm">Every submitted payment has been checked.</Empty>
            ) : (
              <ul className="flex flex-col">
                {verifying.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-0">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{studentName(p.studentId)}</span>
                      <span className="block text-xs text-muted-foreground">
                        UTR {p.gatewayRef} · {relTime(p.createdAt, now)}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="text-sm font-medium tnum">{money(p.amount)}</span>
                      <Badge tone="warn" icon={<Clock className="size-3.5" aria-hidden />}>To confirm</Badge>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Link to="/manager/money" className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary">
              {verifying.length ? "Confirm payments" : "Open money"} <ArrowRight className="size-3.5" aria-hidden />
            </Link>
            <p className="mt-1 text-xs text-muted-foreground">Updated {fmtDate(now)}</p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
