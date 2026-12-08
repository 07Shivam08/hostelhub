import { BedDouble, Building2, DoorOpen, Receipt, Save, Sparkles, Timer, Utensils } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useDb } from "@/lib/store";
import { aiStatus } from "@/lib/ai";
import { money } from "@/lib/format";
import type { Priority, Settings } from "@/lib/types";
import { Badge, Button, Card, CardBody, CardHeader, Checkbox, Field, Input, Meter, PageHeader, Select } from "@/components/ui";
import { IconChip, PAGE_CLS, type ChipTone } from "@/features/warden/bits";

const TIMEZONES = [
  { value: "Asia/Kolkata", label: "India (IST, UTC+5:30)" },
  { value: "Asia/Kathmandu", label: "Nepal (UTC+5:45)" },
  { value: "Asia/Dhaka", label: "Bangladesh (UTC+6)" },
  { value: "Asia/Colombo", label: "Sri Lanka (UTC+5:30)" },
  { value: "Asia/Dubai", label: "Gulf (UTC+4)" },
  { value: "Asia/Singapore", label: "Singapore (UTC+8)" },
  { value: "Europe/London", label: "United Kingdom" },
  { value: "UTC", label: "UTC" },
];
const UPI_RE = /^[\w.-]{2,}@[a-zA-Z]{2,}$/;

type Unit = "min" | "h" | "d";
const UNIT_MIN: Record<Unit, number> = { min: 1, h: 60, d: 1440 };
const PRIORITIES: { p: Priority; label: string }[] = [
  { p: "P1", label: "P1 · Safety" },
  { p: "P2", label: "P2 · Essentials" },
  { p: "P3", label: "P3 · Comfort" },
  { p: "P4", label: "P4 · Minor" },
];

function bestUnit(min: number): Unit {
  if (min % 1440 === 0) return "d";
  if (min % 60 === 0) return "h";
  return "min";
}

interface SlaDraft {
  respond: string;
  respondUnit: Unit;
  fix: string;
  fixUnit: Unit;
}

interface Draft {
  hostelName: string;
  city: string;
  timezone: string;
  upiId: string;
  upiName: string;
  holdMinutes: string;
  offerHours: string;
  parentConsentForAdults: boolean;
  parentTimeoutHours: string;
  lateGraceMinutes: string;
  messMonthly: string; // rupees
  rebateMinDays: string;
  lateFeePerDay: string; // rupees
  visitingFrom: string;
  visitingTo: string;
  aiDailyBudget: string;
  sla: Record<Priority, SlaDraft>;
}

function toDraft(s: Settings): Draft {
  const sla = {} as Record<Priority, SlaDraft>;
  for (const { p } of PRIORITIES) {
    const ru = bestUnit(s.sla[p].respondMin);
    const fu = bestUnit(s.sla[p].fixMin);
    sla[p] = { respond: String(s.sla[p].respondMin / UNIT_MIN[ru]), respondUnit: ru, fix: String(s.sla[p].fixMin / UNIT_MIN[fu]), fixUnit: fu };
  }
  return {
    hostelName: s.hostelName,
    city: s.city ?? "",
    timezone: s.timezone || "Asia/Kolkata",
    upiId: s.upiId ?? "",
    upiName: s.upiName ?? "",
    holdMinutes: String(s.holdMinutes),
    offerHours: String(s.offerHours),
    parentConsentForAdults: s.parentConsentForAdults,
    parentTimeoutHours: String(s.parentTimeoutHours),
    lateGraceMinutes: String(s.lateGraceMinutes),
    messMonthly: String(s.messMonthly / 100),
    rebateMinDays: String(s.rebateMinDays),
    lateFeePerDay: String(s.lateFeePerDay / 100),
    visitingFrom: s.visitingFrom,
    visitingTo: s.visitingTo,
    aiDailyBudget: String(s.aiDailyBudget),
    sla,
  };
}

/** Settings section: what it controls on the left, the fields on the right (stacked on phones). */
function Section({ title, description, icon, tone = "primary", children }: { title: string; description?: string; icon: ReactNode; tone?: ChipTone; children: ReactNode }) {
  return (
    <Card className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-8">
      <div className="flex items-start gap-3 lg:flex-col">
        <IconChip tone={tone}>{icon}</IconChip>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
          {description && <p className="mt-1 text-[13px] text-muted-foreground text-pretty">{description}</p>}
        </div>
      </div>
      <div className="grid content-start gap-4 sm:grid-cols-2">{children}</div>
    </Card>
  );
}

export function ManagerSettings() {
  const settings = useDb((s) => s.db.settings);
  const aiCalls = useDb((s) => s.db.aiCallsToday);
  const updateSettings = useDb((s) => s.updateSettings);
  const [d, setD] = useState<Draft>(() => toDraft(settings));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ai, setAi] = useState<{ ai: boolean; model?: string; provider?: string } | null>(null);
  const dirty = useRef(false);

  useEffect(() => {
    aiStatus().then(setAi);
  }, []);

  // Pick up changes saved elsewhere (another manager, another device) unless you're mid-edit.
  useEffect(() => {
    if (!dirty.current) setD(toDraft(settings));
  }, [settings]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    dirty.current = true;
    setD((x) => ({ ...x, [k]: v }));
  };
  const setSla = (p: Priority, patch: Partial<SlaDraft>) => {
    dirty.current = true;
    setD((x) => ({ ...x, sla: { ...x.sla, [p]: { ...x.sla[p], ...patch } } }));
  };
  const discard = () => {
    dirty.current = false;
    setErrors({});
    setD(toDraft(settings));
  };

  const dailyRate = Math.round((Number(d.messMonthly) * 100) / 30);

  const save = () => {
    const e: Record<string, string> = {};
    const num = (key: string, v: string, min: number, max: number, label: string) => {
      const n = Number(v);
      if (v.trim() === "" || !Number.isFinite(n) || n < min || n > max) e[key] = `${label} must be between ${min} and ${max}.`;
      return n;
    };
    if (!d.hostelName.trim()) e.hostelName = "Enter the hostel's name.";
    if (d.upiId.trim() && !UPI_RE.test(d.upiId.trim())) e.upiId = "A UPI ID looks like name@bank, for example sunrise@okhdfcbank.";
    if (d.upiId.trim() && !d.upiName.trim()) e.upiName = "Enter the name students should see in their UPI app.";
    const holdMinutes = num("holdMinutes", d.holdMinutes, 2, 60, "Hold time");
    const offerHours = num("offerHours", d.offerHours, 1, 168, "Offer window");
    const parentTimeoutHours = num("parentTimeoutHours", d.parentTimeoutHours, 1, 72, "Parent reply time");
    const lateGraceMinutes = num("lateGraceMinutes", d.lateGraceMinutes, 0, 240, "Grace period");
    const messMonthly = num("messMonthly", d.messMonthly, 0, 50000, "Mess charge");
    const rebateMinDays = num("rebateMinDays", d.rebateMinDays, 1, 30, "Minimum days");
    const lateFeePerDay = num("lateFeePerDay", d.lateFeePerDay, 0, 5000, "Late fee");
    const aiDailyBudget = num("aiDailyBudget", d.aiDailyBudget, 0, 100000, "AI budget");
    if (!d.visitingFrom || !d.visitingTo || d.visitingFrom >= d.visitingTo) e.visiting = "Visiting hours must end after they start.";
    const sla = {} as Settings["sla"];
    for (const { p } of PRIORITIES) {
      const s = d.sla[p];
      const r = Number(s.respond) * UNIT_MIN[s.respondUnit];
      const f = Number(s.fix) * UNIT_MIN[s.fixUnit];
      if (!(r > 0) || !(f > 0)) e[`sla-${p}`] = "Enter both times.";
      else if (r > f) e[`sla-${p}`] = "First response can't be later than the fix.";
      sla[p] = { respondMin: Math.round(r), fixMin: Math.round(f) };
    }
    setErrors(e);
    if (Object.keys(e).length) {
      toast.error("Some settings need fixing before saving.");
      return;
    }
    updateSettings({
      hostelName: d.hostelName.trim(),
      city: d.city.trim(),
      timezone: d.timezone,
      upiId: d.upiId.trim(),
      upiName: d.upiName.trim(),
      holdMinutes,
      offerHours,
      parentConsentForAdults: d.parentConsentForAdults,
      parentTimeoutHours,
      lateGraceMinutes,
      messMonthly: Math.round(messMonthly * 100),
      rebateMinDays,
      lateFeePerDay: Math.round(lateFeePerDay * 100),
      visitingFrom: d.visitingFrom,
      visitingTo: d.visitingTo,
      aiDailyBudget,
      sla,
    });
    dirty.current = false;
    toast.success("Settings saved");
  };

  const budget = Number(d.aiDailyBudget) || settings.aiDailyBudget;

  return (
    <div className={`${PAGE_CLS} pb-20`}>
      <PageHeader
        title="Rules and settings"
        description="These rules drive booking holds, leave approvals, rebates, complaint deadlines and visiting hours across the app. Students see the same values in the help desk."
        action={
          <>
            <Button variant="ghost" onClick={discard}>Discard changes</Button>
            <Button onClick={save}>
              <Save className="size-4" aria-hidden /> Save settings
            </Button>
          </>
        }
      />

      <Section icon={<Building2 aria-hidden />} title="Hostel and payments" description="Online payments go through Razorpay. A UPI ID is optional: students who pay it directly enter the 12-digit UTR, and you confirm it in Money.">
        <Field label="Hostel name" htmlFor="s-name" error={errors.hostelName}>
          <Input id="s-name" value={d.hostelName} onChange={(e) => set("hostelName", e.target.value)} />
        </Field>
        <Field label="City" htmlFor="s-city">
          <Input id="s-city" value={d.city} onChange={(e) => set("city", e.target.value)} />
        </Field>
        <Field label="Time zone" htmlFor="s-tz" hint="Bills, visiting hours and late alerts follow this clock.">
          <Select id="s-tz" value={d.timezone} onChange={(e) => set("timezone", e.target.value)}>
            {TIMEZONES.some((t) => t.value === d.timezone) ? null : <option value={d.timezone}>{d.timezone}</option>}
            {TIMEZONES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </Select>
        </Field>
        <div className="hidden sm:block" aria-hidden />
        <Field label="UPI ID for fees" htmlFor="s-upi" error={errors.upiId} hint="Leave empty to collect fees at the office only.">
          <Input id="s-upi" value={d.upiId} onChange={(e) => set("upiId", e.target.value.trim())} placeholder="hostel@okhdfcbank" autoComplete="off" />
        </Field>
        <Field label="Name shown in UPI apps" htmlFor="s-upiname" error={errors.upiName} hint="Use the account holder's name so students know they're paying the right place.">
          <Input id="s-upiname" value={d.upiName} onChange={(e) => set("upiName", e.target.value)} />
        </Field>
      </Section>

      <Section icon={<BedDouble aria-hidden />} tone="good" title="Room booking" description="How long a picked bed is held, and how long a waitlist offer stays open.">
        <Field label="Hold a bed while the student confirms (minutes)" htmlFor="s-hold" error={errors.holdMinutes}>
          <Input id="s-hold" type="number" min={2} value={d.holdMinutes} onChange={(e) => set("holdMinutes", e.target.value)} className="tnum" />
        </Field>
        <Field label="Waitlist offer stays open (hours)" htmlFor="s-offer" error={errors.offerHours}>
          <Input id="s-offer" type="number" min={1} value={d.offerHours} onChange={(e) => set("offerHours", e.target.value)} className="tnum" />
        </Field>
      </Section>

      <Section icon={<DoorOpen aria-hidden />} tone="ai" title="Leave" description="Parent approval is always required for students under 18.">
        <div className="sm:col-span-2">
          <Checkbox
            label="Also ask parents of adult students"
            description="If off, students 18 and over go straight to the warden. Emergency leave never waits for a parent."
            checked={d.parentConsentForAdults}
            onChange={(v) => set("parentConsentForAdults", v)}
          />
        </div>
        <Field label="Parent has to reply within (hours)" htmlFor="s-ptime" error={errors.parentTimeoutHours} hint="After this, the warden decides and must give a reason.">
          <Input id="s-ptime" type="number" min={1} value={d.parentTimeoutHours} onChange={(e) => set("parentTimeoutHours", e.target.value)} className="tnum" />
        </Field>
        <Field label="Grace before a late alert (minutes)" htmlFor="s-grace" error={errors.lateGraceMinutes} hint="Warden and parent are alerted after this.">
          <Input id="s-grace" type="number" min={0} value={d.lateGraceMinutes} onChange={(e) => set("lateGraceMinutes", e.target.value)} className="tnum" />
        </Field>
      </Section>

      <Section icon={<Utensils aria-hidden />} tone="warn" title="Mess" description="Rebates are calculated from actual gate scans and credited to the next bill.">
        <Field label="Mess charge per month (₹)" htmlFor="s-mess" error={errors.messMonthly} hint={Number.isFinite(dailyRate) ? `Rebate rate: ${money(dailyRate)} per day away` : undefined}>
          <Input id="s-mess" type="number" min={0} value={d.messMonthly} onChange={(e) => set("messMonthly", e.target.value)} className="tnum" />
        </Field>
        <Field label="Minimum days away for a rebate" htmlFor="s-rebate" error={errors.rebateMinDays} hint="Counted in full days in a row.">
          <Input id="s-rebate" type="number" min={1} value={d.rebateMinDays} onChange={(e) => set("rebateMinDays", e.target.value)} className="tnum" />
        </Field>
      </Section>

      <Section icon={<Receipt aria-hidden />} tone="neutral" title="Fees and visitors" description="Late fees on unpaid bills, and when visitors can come in.">
        <Field label="Late fee per day (₹)" htmlFor="s-late" error={errors.lateFeePerDay} hint="Charged only on the unpaid amount.">
          <Input id="s-late" type="number" min={0} value={d.lateFeePerDay} onChange={(e) => set("lateFeePerDay", e.target.value)} className="tnum" />
        </Field>
        <Field label="Visiting hours" htmlFor="s-vfrom" error={errors.visiting}>
          <div className="flex items-center gap-2">
            <Input id="s-vfrom" type="time" value={d.visitingFrom} onChange={(e) => set("visitingFrom", e.target.value)} aria-label="Visiting hours start" />
            <span className="text-sm text-muted-foreground">to</span>
            <Input type="time" value={d.visitingTo} onChange={(e) => set("visitingTo", e.target.value)} aria-label="Visiting hours end" />
          </div>
        </Field>
      </Section>

      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-3">
              <IconChip tone="bad">
                <Timer aria-hidden />
              </IconChip>
              Complaint deadlines
            </span>
          }
          description="First response and fix-by times for each priority. Complaints past the fix-by time are escalated to you."
        />
        <CardBody className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-[13px] text-muted-foreground">
                <th scope="col" className="pb-2 font-medium">Priority</th>
                <th scope="col" className="pb-2 font-medium">First response</th>
                <th scope="col" className="pb-2 font-medium">Fix by</th>
              </tr>
            </thead>
            <tbody>
              {PRIORITIES.map(({ p, label }) => (
                <tr key={p} className="border-t border-border align-top">
                  <th scope="row" className="py-2.5 pr-3 text-left font-medium">{label}</th>
                  {(["respond", "fix"] as const).map((k) => (
                    <td key={k} className="py-2.5 pr-3">
                      <div className="flex gap-2">
                        <Input
                          type="number"
                          min={1}
                          aria-label={`${label} ${k === "respond" ? "first response" : "fix by"}`}
                          value={d.sla[p][k]}
                          onChange={(e) => setSla(p, { [k]: e.target.value })}
                          className="w-20 tnum"
                        />
                        <Select
                          aria-label="Unit"
                          value={d.sla[p][k === "respond" ? "respondUnit" : "fixUnit"]}
                          onChange={(e) => setSla(p, { [k === "respond" ? "respondUnit" : "fixUnit"]: e.target.value as Unit })}
                          className="w-28"
                        >
                          <option value="min">minutes</option>
                          <option value="h">hours</option>
                          <option value="d">days</option>
                        </Select>
                      </div>
                      {k === "fix" && errors[`sla-${p}`] && <p className="mt-1 text-xs text-danger" role="alert">{errors[`sla-${p}`]}</p>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="AI"
          description="AI sorts complaints, answers student questions, writes the warden brief and spots repeat faults. Everything still works without it."
          action={
            ai === null ? null : ai.ai ? (
              <Badge tone="ai" icon={<Sparkles className="size-3.5" aria-hidden />}>AI on{ai.provider || ai.model ? ` · ${ai.provider ?? ai.model}` : ""}</Badge>
            ) : (
              <Badge>AI off</Badge>
            )
          }
        />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Daily limit (AI calls)" htmlFor="s-ai" error={errors.aiDailyBudget} hint="When reached, AI pauses for the day and built-in rules take over.">
            <Input id="s-ai" type="number" min={0} value={d.aiDailyBudget} onChange={(e) => set("aiDailyBudget", e.target.value)} className="tnum" />
          </Field>
          <div className="flex flex-col justify-center gap-2">
            <p className="text-[13px] font-medium text-secondary-foreground">Used today</p>
            <Meter value={budget ? (aiCalls / budget) * 100 : 0} tone={aiCalls >= budget ? "bad" : "ai"} label="AI calls used today" />
            <p className="text-xs text-muted-foreground tnum">
              {aiCalls} of {budget} calls
            </p>
          </div>
          {ai && !ai.ai && (
            <p className="text-[13px] text-muted-foreground sm:col-span-2">
              AI is off, so built-in rules sort complaints and write the brief. To turn it on, add a free <code className="rounded bg-muted px-1">GROQ_API_KEY</code> or <code className="rounded bg-muted px-1">GEMINI_API_KEY</code> to the server's <code className="rounded bg-muted px-1">.env</code> and restart it.
            </p>
          )}
        </CardBody>
      </Card>

      <div className="fixed right-6 bottom-6 z-20 lg:hidden">
        <Button size="lg" onClick={save} className="shadow-float">
          <Save className="size-4" aria-hidden /> Save
        </Button>
      </div>

    </div>
  );
}
