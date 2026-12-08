import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowLeft, ArrowRight, BedDouble, Building2, Check, CircleCheck, Copy, KeyRound, Loader2, Plus, Trash2, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn, money } from "@/lib/format";
import { habitSummary } from "@/lib/ai";
import type { Habits } from "@/lib/types";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui";
import { FadeIn, NumberStepper, StepBody, SuccessMark } from "@/components/flow";
import { OnboardingShell, Row, Segments, type RailStep } from "./Shell";

const PENDING_CODE = "hostelhub-join-code";
export const rememberJoinCode = (code: string) => sessionStorage.setItem(PENDING_CODE, code);

/** Accepts a bare code or a pasted invite link like https://…/join/ABCD2345. */
const cleanCode = (raw: string) => {
  const fromLink = raw.match(/join\/([A-Za-z0-9]{8,10})/)?.[1];
  return (fromLink ?? raw).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
};
const digits = (v: string) => v.replace(/\D/g, "").slice(-10);
const firstName = (n?: string) => (n ?? "").trim().split(/\s+/)[0] || "there";

/* ---------------- Shared pieces ---------------- */

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-secondary-foreground transition-colors hover:bg-muted hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden /> Back
    </button>
  );
}

function NextButton({ children, busy, disabled, onClick, type = "button", icon = true }: { children: React.ReactNode; busy?: boolean; disabled?: boolean; onClick?: () => void; type?: "button" | "submit"; icon?: boolean }) {
  return (
    <Button type={type} size="lg" loading={busy} disabled={disabled} onClick={onClick} className="min-w-[148px]">
      {children}
      {icon && !busy && <ArrowRight className="size-4" aria-hidden />}
    </Button>
  );
}

function PhoneInput({ id, value, onChange, invalid }: { id: string; value: string; onChange: (v: string) => void; invalid?: boolean }) {
  return (
    <div className={cn("flex h-11 overflow-hidden rounded-md border bg-card transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/15", invalid ? "border-danger" : "border-border-strong")}>
      <span className="flex items-center border-r border-border bg-muted px-3 text-sm text-muted-foreground tnum">+91</span>
      <input id={id} inputMode="numeric" autoComplete="tel-national" maxLength={14} value={value} onChange={(e) => onChange(digits(e.target.value))} className="w-full min-w-0 bg-transparent px-3 text-sm tnum outline-none" placeholder="98765 43210" />
    </div>
  );
}

const ACCOUNT: RailStep = { title: "Create your account", hint: "Done" };

/* ---------------- Entry ---------------- */

export function Onboarding({ inviteCode }: { inviteCode?: string }) {
  const initial = cleanCode(inviteCode ?? sessionStorage.getItem(PENDING_CODE) ?? "");
  const [path, setPath] = useState<"choose" | "join" | "create">(initial ? "join" : "choose");
  if (path === "join") return <JoinFlow initialCode={initial} onBack={() => setPath("choose")} />;
  if (path === "create") return <CreateHostel onBack={() => setPath("choose")} />;
  return <Choose onPick={setPath} />;
}

/* ---------------- Choose ---------------- */

function Choose({ onPick }: { onPick: (p: "join" | "create") => void }) {
  const account = useAuth((s) => s.account);
  const [pick, setPick] = useState<"join" | "create" | null>(null);
  const options = [
    {
      value: "join" as const,
      icon: KeyRound,
      title: "I'm joining a hostel",
      text: "For students, wardens and staff with a code or invite link.",
      points: ["Pick your bed on a live floor map", "Apply for leave and invite visitors", "Pay bills and track complaints"],
    },
    {
      value: "create" as const,
      icon: Building2,
      title: "I run a hostel",
      text: "For owners and managers setting up HostelHub.",
      points: ["Add blocks, rooms and rent in minutes", "Invite wardens and students", "See occupancy, payments and complaints"],
    },
  ];
  return (
    <OnboardingShell
      steps={[ACCOUNT, { title: "Choose how you'll use it" }, { title: "Your details" }, { title: "Ready to go" }]}
      current={1}
      title={`Welcome, ${firstName(account?.name)}`}
      description="How will you use HostelHub? One account belongs to one hostel."
      footer={
        <>
          <span className="text-[13px] text-muted-foreground">{pick ? "" : "Choose one to continue"}</span>
          <NextButton disabled={!pick} onClick={() => pick && onPick(pick)}>
            Continue
          </NextButton>
        </>
      }
    >
      <div role="radiogroup" aria-label="How you'll use HostelHub" className="grid gap-4 sm:grid-cols-2">
        {options.map((o) => {
          const on = pick === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setPick(o.value)}
              onDoubleClick={() => onPick(o.value)}
              className={cn(
                "group relative flex flex-col rounded-xl border p-5 text-left transition-[border-color,box-shadow,background-color] duration-200",
                on ? "border-primary bg-primary-soft/50 shadow-[0_0_0_3px_color-mix(in_oklch,var(--primary)_18%,transparent)]" : "border-border-strong hover:border-primary/50 hover:bg-muted/40",
              )}
            >
              <span className="flex items-start justify-between">
                <span className={cn("flex size-11 items-center justify-center rounded-lg transition-colors", on ? "bg-primary text-primary-foreground" : "bg-primary-soft text-primary")}>
                  <o.icon className="size-5" aria-hidden />
                </span>
                <span className={cn("flex size-5 items-center justify-center rounded-full border-2 transition-colors", on ? "border-primary bg-primary" : "border-border-strong")} aria-hidden>
                  {on && <span className="size-2 rounded-full bg-primary-foreground" />}
                </span>
              </span>
              <span className="mt-4 text-[17px] font-semibold">{o.title}</span>
              <span className="mt-1 text-[13px] text-muted-foreground">{o.text}</span>
              <span className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
                {o.points.map((p) => (
                  <span key={p} className="flex items-start gap-2 text-[13px] text-secondary-foreground">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-success" strokeWidth={3} aria-hidden /> {p}
                  </span>
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </OnboardingShell>
  );
}

/* ---------------- Join ---------------- */

interface CodeInfo {
  hostelName: string;
  role: "student" | "warden" | "manager";
  title?: string;
}

const STUDENT_STEPS: RailStep[] = [ACCOUNT, { title: "Hostel code", hint: "From your hostel office" }, { title: "About you" }, { title: "Parent or guardian" }, { title: "How you live", hint: "For roommate matching" }];
const STAFF_STEPS: RailStep[] = [ACCOUNT, { title: "Invite code" }, { title: "Your details" }];

function CodeBoxes({ value, onChange, state }: { value: string; onChange: (v: string) => void; state: "idle" | "checking" | "ok" | "bad" }) {
  const ref = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const length = value.length > 8 ? 10 : 8;
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="relative cursor-text" onClick={() => ref.current?.focus()}>
      <input
        ref={ref}
        id="join-code"
        value={value}
        onChange={(e) => onChange(cleanCode(e.target.value))}
        onPaste={(e) => {
          e.preventDefault();
          onChange(cleanCode(e.clipboardData.getData("text")));
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        aria-label="Hostel or invite code"
        aria-invalid={state === "bad"}
        aria-describedby="join-code-status"
        className="absolute inset-0 z-10 w-full cursor-text opacity-0"
      />
      <div className="flex gap-1.5 sm:gap-2" aria-hidden>
        {Array.from({ length }, (_, i) => {
          const ch = value[i];
          const caret = focused && i === Math.min(value.length, length - 1) && state !== "ok";
          return (
            <span
              key={i}
              className={cn(
                "relative flex h-14 min-w-0 flex-1 items-center justify-center rounded-lg border bg-card text-[22px] font-semibold uppercase tnum transition-[border-color,box-shadow] duration-150 sm:h-16 sm:text-[26px]",
                state === "ok" ? "border-success" : state === "bad" ? "border-danger" : caret ? "border-primary shadow-[0_0_0_3px_color-mix(in_oklch,var(--primary)_18%,transparent)]" : ch ? "border-border-strong" : "border-border",
              )}
            >
              {ch ?? ""}
              {caret && !ch && <span className="absolute h-7 w-0.5 animate-[blink_1s_steps(1)_infinite] bg-primary" />}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function JoinFlow({ initialCode, onBack }: { initialCode: string; onBack: () => void }) {
  const [code, setCode] = useState(initialCode);
  const [info, setInfo] = useState<CodeInfo | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const reqId = useRef(0);

  // Check the code as soon as it's complete (8 = student code, 10 = staff invite).
  useEffect(() => {
    setInfo(null);
    setError(null);
    if (code.length !== 8 && code.length !== 10) return;
    const id = ++reqId.current;
    setChecking(true);
    const t = setTimeout(async () => {
      try {
        const r = await api<CodeInfo>(`/api/join/${encodeURIComponent(code)}`);
        if (id === reqId.current) setInfo(r);
      } catch (e) {
        if (id === reqId.current) setError((e as Error).message);
      } finally {
        if (id === reqId.current) setChecking(false);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [code]);

  if (info && confirmed)
    return info.role === "student" ? <StudentJoin code={code} hostelName={info.hostelName} onBack={() => setConfirmed(false)} /> : <StaffJoin code={code} info={info} onBack={() => setConfirmed(false)} />;

  const staff = info && info.role !== "student";
  return (
    <OnboardingShell
      steps={staff ? STAFF_STEPS : STUDENT_STEPS}
      current={1}
      title="Enter your hostel code"
      description="You'll find it on the hostel notice board, or in the link your warden or manager shared. Pasting the whole link works too."
      footer={
        <>
          <BackButton onClick={onBack} />
          <NextButton disabled={!info} onClick={() => setConfirmed(true)}>
            Continue
          </NextButton>
        </>
      }
    >
      <CodeBoxes value={code} onChange={setCode} state={checking ? "checking" : info ? "ok" : error ? "bad" : "idle"} />
      <div id="join-code-status" className="mt-5 min-h-[84px]" aria-live="polite">
        {checking && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Checking the code…
          </p>
        )}
        {error && !checking && <p className="text-sm text-danger">{error}</p>}
        {!error && !info && !checking && <p className="text-[13px] text-muted-foreground">Students get an 8-character code. Staff invites have 10 characters and work once.</p>}
        {info && (
          <FadeIn>
            <div className="flex items-center gap-4 rounded-xl border border-success/30 bg-success-soft p-4">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-card text-success ring-1 ring-success/25">
                <Building2 className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold">{info.hostelName}</p>
                <p className="text-[13px] text-secondary-foreground">You'll join as {info.role === "student" ? "a student" : info.title || (info.role === "manager" ? "a manager" : "a warden")}</p>
              </div>
              <CircleCheck className="size-6 shrink-0 text-success" aria-hidden />
            </div>
          </FadeIn>
        )}
      </div>
    </OnboardingShell>
  );
}

/* ----- Student profile, in three short steps ----- */

const Profile = z.object({
  name: z.string().trim().min(2, "Enter your full name."),
  roll: z.string().trim().min(1, "Enter your roll or admission number."),
  course: z.string().trim().min(1, "Enter your course, for example B.Tech CSE."),
  year: z.number().int().min(1).max(5),
  gender: z.enum(["M", "F"]),
  dob: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter your date of birth.")
    .refine((d) => {
      const age = (Date.now() - new Date(d).getTime()) / (365.25 * 86_400_000);
      return age > 14 && age < 60;
    }, "Check your date of birth."),
  phone: z.string().regex(/^[6-9]\d{9}$/, "Enter your 10-digit mobile number."),
  parentName: z.string().trim().min(2, "Enter a parent or guardian's name."),
  parentPhone: z.string().regex(/^[6-9]\d{9}$/, "Enter their 10-digit mobile number."),
  sleep: z.enum(["early", "normal", "late"]),
  tidiness: z.number().int().min(1).max(5),
  study: z.enum(["silent", "music", "group"]),
  guests: z.enum(["rarely", "sometimes", "often"]),
  diet: z.enum(["veg", "nonveg", "egg"]),
  note: z.string().max(120).optional(),
});
type ProfileValues = z.infer<typeof Profile>;

const STEP_FIELDS: (keyof ProfileValues)[][] = [
  ["name", "roll", "course", "year", "gender", "dob", "phone"],
  ["parentName", "parentPhone"],
  ["sleep", "tidiness", "study", "guests", "diet", "note"],
];

function StudentJoin({ code, hostelName, onBack }: { code: string; hostelName: string; onBack: () => void }) {
  const account = useAuth((s) => s.account);
  const refresh = useAuth((s) => s.refresh);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [opening, setOpening] = useState(false);
  const { register, handleSubmit, formState, watch, setValue, trigger } = useForm<ProfileValues>({
    resolver: zodResolver(Profile),
    mode: "onTouched",
    defaultValues: { name: account?.name ?? "", roll: "", course: "", year: 1, gender: "M", dob: "", phone: "", parentName: "", parentPhone: "", sleep: "normal", tidiness: 3, study: "silent", guests: "sometimes", diet: "veg", note: "" },
  });
  const e = formState.errors;
  const v = watch();

  const next = async () => {
    if (!(await trigger(STEP_FIELDS[step]))) return;
    setDir(1);
    setStep((s) => s + 1);
    window.scrollTo({ top: 0 });
  };
  const back = () => {
    setError(null);
    if (step === 0) return onBack();
    setDir(-1);
    setStep((s) => s - 1);
  };

  const submit = handleSubmit(async (p) => {
    setError(null);
    try {
      await api("/api/join", {
        body: {
          code,
          profile: {
            name: p.name,
            roll: p.roll,
            course: p.course,
            year: p.year,
            gender: p.gender,
            dob: p.dob,
            phone: p.phone,
            parentName: p.parentName,
            parentPhone: p.parentPhone,
            habits: { sleep: p.sleep, tidiness: p.tidiness, study: p.study, guests: p.guests, diet: p.diet, note: p.note || undefined },
          },
        },
      });
      sessionStorage.removeItem(PENDING_CODE);
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    }
  });

  if (done)
    return (
      <OnboardingShell
        steps={STUDENT_STEPS}
        current={STUDENT_STEPS.length}
        title={`You're in, ${firstName(v.name)}`}
        description={`Welcome to ${hostelName}. Next, pick your bed on the floor map.`}
        footer={
          <>
            <span />
            <NextButton
              busy={opening}
              onClick={() => {
                setOpening(true);
                void refresh();
              }}
            >
              Find my bed
            </NextButton>
          </>
        }
      >
        <SuccessMark />
        <ul className="mt-8 grid gap-3 sm:grid-cols-2">
          <NextTip icon={<BedDouble className="size-4" aria-hidden />} title="Book a specific bed" text="Every room shows how well you'd match with the people already in it." />
          <NextTip icon={<UsersRound className="size-4" aria-hidden />} title="Your profile stays private" text="Other students only see your habits, never your name or phone." />
        </ul>
      </OnboardingShell>
    );

  const meta = [
    { title: "About you", description: `This is how ${hostelName} will know you. Other students never see your phone number.` },
    { title: "Parent or guardian", description: "When you apply for leave, they approve it from a link on their phone. No app or login needed." },
    { title: "How you live", description: "Used to match you with compatible roommates. Others see this without your name." },
  ][step];

  return (
    <form
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault();
        if (step < 2) void next();
        else void submit();
      }}
    >
      <OnboardingShell
        steps={STUDENT_STEPS}
        current={step + 2}
        eyebrow={`Joining ${hostelName}`}
        title={meta.title}
        description={meta.description}
        footer={
          <>
            <BackButton onClick={back} />
            <NextButton type="submit" busy={formState.isSubmitting}>
              {step < 2 ? "Continue" : "Join hostel"}
            </NextButton>
          </>
        }
      >
        {error && (
          <div className="mb-6">
            <Alert tone="bad" title={error} />
          </div>
        )}
        <StepBody stepKey={step} dir={dir}>
          {step === 0 && (
            <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
              <Field label="Full name" htmlFor="p-name" error={e.name?.message} className="sm:col-span-2">
                <Input id="p-name" className="h-11" autoComplete="name" {...register("name")} />
              </Field>
              <Field label="Roll or admission number" htmlFor="p-roll" error={e.roll?.message}>
                <Input id="p-roll" className="h-11" autoComplete="off" {...register("roll")} />
              </Field>
              <Field label="Course" htmlFor="p-course" error={e.course?.message}>
                <Input id="p-course" className="h-11" placeholder="B.Tech CSE" {...register("course")} />
              </Field>
              <div className="sm:col-span-2">
                <p className="mb-1.5 text-[13px] font-medium text-secondary-foreground">Year of study</p>
                <Segments label="Year of study" value={v.year} onChange={(x) => setValue("year", x, { shouldDirty: true })} options={[1, 2, 3, 4, 5].map((y) => ({ value: y, label: `Year ${y}` }))} />
              </div>
              <div className="sm:col-span-2">
                <p className="mb-1.5 text-[13px] font-medium text-secondary-foreground">Gender</p>
                <Segments
                  label="Gender"
                  value={v.gender}
                  onChange={(x) => setValue("gender", x, { shouldDirty: true })}
                  options={[
                    { value: "M", label: "Male", sub: "Boys' blocks" },
                    { value: "F", label: "Female", sub: "Girls' blocks" },
                  ]}
                />
              </div>
              <Field label="Date of birth" htmlFor="p-dob" hint="Under 18s always need a parent's approval for leave." error={e.dob?.message}>
                <Input id="p-dob" type="date" className="h-11" {...register("dob")} />
              </Field>
              <Field label="Your mobile number" htmlFor="p-phone" error={e.phone?.message}>
                <PhoneInput id="p-phone" value={v.phone} invalid={!!e.phone} onChange={(x) => setValue("phone", x, { shouldValidate: !!e.phone })} />
              </Field>
            </div>
          )}
          {step === 1 && (
            <div className="flex flex-col gap-8">
              <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
                <Field label="Their name" htmlFor="p-pname" error={e.parentName?.message}>
                  <Input id="p-pname" className="h-11" {...register("parentName")} />
                </Field>
                <Field label="Their mobile number" htmlFor="p-pphone" error={e.parentPhone?.message}>
                  <PhoneInput id="p-pphone" value={v.parentPhone} invalid={!!e.parentPhone} onChange={(x) => setValue("parentPhone", x, { shouldValidate: !!e.parentPhone })} />
                </Field>
              </div>
              <figure className="rounded-xl bg-muted p-5">
                <figcaption className="mb-3 text-[13px] font-medium text-muted-foreground">What {v.parentName.trim() ? firstName(v.parentName) : "they"} will get when you apply for leave</figcaption>
                <div className="max-w-[360px] rounded-2xl rounded-tl-md bg-card px-4 py-3 text-sm leading-relaxed shadow-[0_1px_2px_oklch(0.21_0.03_265/0.1)]">
                  {v.name.trim() ? firstName(v.name) : "Your child"} has asked for leave from Fri, 6 pm to Sun, 8 pm (home). Please approve or decline: <span className="text-primary underline underline-offset-2">hostelhub-sand.vercel.app/consent/…</span>
                  <span className="mt-1.5 block text-right text-[11px] text-faint">{hostelName}</span>
                </div>
              </figure>
            </div>
          )}
          {step === 2 && (
            <div>
              <Row label="Sleep" hint="When you usually sleep">
                <Segments label="Sleep" value={v.sleep} onChange={(x) => setValue("sleep", x)} options={[{ value: "early", label: "Early", sub: "Before 11 pm" }, { value: "normal", label: "Midnight", sub: "Around 12" }, { value: "late", label: "Late", sub: "After 1 am" }]} />
              </Row>
              <Row label="Tidiness" hint="1 is relaxed, 5 is very tidy">
                <Segments label="Tidiness" value={v.tidiness} onChange={(x) => setValue("tidiness", x)} options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))} />
              </Row>
              <Row label="Studying">
                <Segments label="Studying" value={v.study} onChange={(x) => setValue("study", x)} options={[{ value: "silent", label: "In silence" }, { value: "music", label: "With music" }, { value: "group", label: "In groups" }]} />
              </Row>
              <Row label="Friends over">
                <Segments label="Friends over" value={v.guests} onChange={(x) => setValue("guests", x)} options={[{ value: "rarely", label: "Rarely" }, { value: "sometimes", label: "Sometimes" }, { value: "often", label: "Often" }]} />
              </Row>
              <Row label="Food">
                <Segments label="Food" value={v.diet} onChange={(x) => setValue("diet", x)} options={[{ value: "veg", label: "Veg" }, { value: "egg", label: "Egg" }, { value: "nonveg", label: "Non-veg" }]} />
              </Row>
              <Row label="Anything else" hint="Optional" htmlFor="p-note">
                <Textarea id="p-note" maxLength={120} placeholder="Light sleeper, early gym, I play guitar…" className="min-h-[72px]" {...register("note")} />
              </Row>
              <div className="mt-6 flex items-start gap-3 rounded-xl bg-primary-soft p-4">
                <UsersRound className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                <p className="text-[13px] text-secondary-foreground">
                  <span className="font-medium text-foreground">How possible roommates see you: </span>a student who {habitSummary({ sleep: v.sleep, tidiness: v.tidiness as Habits["tidiness"], study: v.study, guests: v.guests, diet: v.diet })}.{v.note ? ` "${v.note}"` : ""}
                </p>
              </div>
            </div>
          )}
        </StepBody>
      </OnboardingShell>
    </form>
  );
}

function NextTip({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <li className="flex gap-3 rounded-xl border border-border p-4">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">{icon}</span>
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="mt-0.5 block text-[13px] text-muted-foreground">{text}</span>
      </span>
    </li>
  );
}

function StaffJoin({ code, info, onBack }: { code: string; info: CodeInfo; onBack: () => void }) {
  const account = useAuth((s) => s.account);
  const refresh = useAuth((s) => s.refresh);
  const [name, setName] = useState(account?.name ?? "");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const role = info.title || (info.role === "manager" ? "Manager" : "Warden");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError("Enter your full name.");
    if (!/^[6-9]\d{9}$/.test(phone)) return setError("Enter your 10-digit mobile number.");
    setError(null);
    setBusy(true);
    try {
      await api("/api/join", { body: { code, profile: { name, phone } } });
      sessionStorage.removeItem(PENDING_CODE);
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <OnboardingShell
        steps={STAFF_STEPS}
        current={STAFF_STEPS.length}
        title={`Welcome to ${info.hostelName}`}
        description="Today's view shows what needs you: leave to approve, complaints near their deadline and visitors at the gate."
        footer={
          <>
            <span />
            <NextButton
              busy={busy}
              onClick={() => {
                setBusy(true);
                void refresh();
              }}
            >
              Open today's view
            </NextButton>
          </>
        }
      >
        <SuccessMark />
      </OnboardingShell>
    );

  return (
    <form onSubmit={submit} noValidate>
      <OnboardingShell
        steps={STAFF_STEPS}
        current={2}
        eyebrow={`${role} · ${info.hostelName}`}
        title="Your details"
        description="Students see your name on approvals. Your number is shown to them only for emergencies."
        footer={
          <>
            <BackButton onClick={onBack} />
            <NextButton type="submit" busy={busy}>
              Join
            </NextButton>
          </>
        }
      >
        {error && (
          <div className="mb-6">
            <Alert tone="bad" title={error} />
          </div>
        )}
        <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
          <Field label="Full name" htmlFor="s-name">
            <Input id="s-name" className="h-11" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Mobile number" htmlFor="s-phone">
            <PhoneInput id="s-phone" value={phone} onChange={setPhone} />
          </Field>
        </div>
      </OnboardingShell>
    </form>
  );
}

/* ---------------- Create a hostel ---------------- */

interface BlockDraft {
  key: number;
  code: string;
  name: string;
  gender: "M" | "F";
  floors: number;
  roomsPerFloor: number;
  type: "single" | "double" | "triple";
  rent: number; // rupees
  ac: boolean;
  attachedBath: boolean;
}

const newBlock = (i: number): BlockDraft => ({ key: Date.now() + i, code: String.fromCharCode(65 + i), name: `Block ${String.fromCharCode(65 + i)}`, gender: i % 2 ? "F" : "M", floors: 3, roomsPerFloor: 8, type: "double", rent: 6000, ac: false, attachedBath: false });
const bedsPer = { single: 1, double: 2, triple: 3 } as const;
const CREATE_STEPS: RailStep[] = [ACCOUNT, { title: "Your hostel" }, { title: "Blocks and rooms", hint: "Rooms are numbered for you" }, { title: "Fees and review" }];

function CreateHostel({ onBack }: { onBack: () => void }) {
  const account = useAuth((s) => s.account);
  const refresh = useAuth((s) => s.refresh);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [hostelName, setHostelName] = useState("");
  const [city, setCity] = useState("");
  const [yourName, setYourName] = useState(account?.name ?? "");
  const [phone, setPhone] = useState("");
  const [mess, setMess] = useState(3000);
  const [upiId, setUpiId] = useState("");
  const [blocks, setBlocks] = useState<BlockDraft[]>([newBlock(0)]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ joinCode?: string } | null>(null);
  const [opening, setOpening] = useState(false);

  const totals = useMemo(() => {
    const rooms = blocks.reduce((a, b) => a + b.floors * b.roomsPerFloor, 0);
    const beds = blocks.reduce((a, b) => a + b.floors * b.roomsPerFloor * bedsPer[b.type], 0);
    return { rooms, beds };
  }, [blocks]);

  const update = (key: number, patch: Partial<BlockDraft>) => setBlocks((bs) => bs.map((b) => (b.key === key ? { ...b, ...patch } : b)));

  const problemsFor = (s: number): string | null => {
    if (s === 0) {
      if (hostelName.trim().length < 2) return "Name your hostel.";
      if (yourName.trim().length < 2) return "Enter your name.";
      if (!/^[6-9]\d{9}$/.test(phone)) return "Enter your 10-digit mobile number.";
    }
    if (s === 1) {
      if (blocks.some((b) => !b.name.trim())) return "Name every block.";
      if (blocks.some((b) => !/^[A-Z0-9]{1,3}$/.test(b.code.trim().toUpperCase()))) return "Give each block a short code like A or B2.";
      if (new Set(blocks.map((b) => b.code.trim().toUpperCase())).size !== blocks.length) return "Each block needs a different code.";
      if (blocks.some((b) => b.roomsPerFloor > 0 && b.rent <= 0)) return "Set the rent for each block.";
    }
    if (s === 2 && upiId && !/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(upiId)) return "That UPI ID looks wrong. It should look like name@bank.";
    return null;
  };

  const go = (to: number) => {
    setError(null);
    setDir(to > step ? 1 : -1);
    setStep(to);
    window.scrollTo({ top: 0 });
  };
  const next = () => {
    const p = problemsFor(step);
    if (p) return setError(p);
    go(step + 1);
  };
  const back = () => (step === 0 ? onBack() : go(step - 1));

  const create = async () => {
    const p = problemsFor(2);
    if (p) return setError(p);
    setError(null);
    setBusy(true);
    try {
      await api("/api/hostels", {
        body: {
          hostelName,
          city: city || undefined,
          yourName,
          phone,
          messMonthly: Math.round(mess * 100),
          upiId: upiId || undefined,
          blocks: blocks.map(({ key: _key, rent, code, ...b }) => ({ ...b, code: code.trim().toUpperCase(), rent: Math.round(rent * 100) })),
        },
      });
      const access = await api<{ joinCode: string }>("/api/hostel/access").catch(() => null);
      setDone({ joinCode: access?.joinCode });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    const link = done.joinCode ? `${window.location.origin}/join/${done.joinCode}` : "";
    return (
      <OnboardingShell
        steps={CREATE_STEPS}
        current={CREATE_STEPS.length}
        title={`${hostelName} is ready`}
        description={`${totals.rooms} rooms and ${totals.beds} beds are set up. Share the join code with students so they can sign up and book beds.`}
        footer={
          <>
            <span className="hidden text-[13px] text-muted-foreground sm:inline">You'll also find the code under People.</span>
            <NextButton
              busy={opening}
              onClick={() => {
                setOpening(true);
                void refresh();
              }}
            >
              Open my dashboard
            </NextButton>
          </>
        }
      >
        <SuccessMark />
        {done.joinCode && (
          <div className="mt-8 overflow-hidden rounded-xl border border-border">
            <div className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div>
                <p className="text-[13px] font-medium text-muted-foreground">Student join code</p>
                <p className="mt-1 text-[30px] leading-none font-semibold tracking-[0.18em] tnum">{done.joinCode}</p>
              </div>
              <Button
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard.writeText(link).then(
                    () => toast.success("Join link copied"),
                    () => toast.error("Couldn't copy. Select the code instead."),
                  )
                }
              >
                <Copy className="size-4" aria-hidden /> Copy join link
              </Button>
            </div>
            <p className="truncate border-t border-border bg-muted px-5 py-2.5 text-[13px] text-muted-foreground" title={link}>
              {link}
            </p>
          </div>
        )}
      </OnboardingShell>
    );
  }

  const meta = [
    { title: "Your hostel", description: "The basics. Students see the hostel name when they join." },
    { title: "Blocks and rooms", description: "Add each building or wing. Rooms and beds are created for you, numbered like A-101." },
    { title: "Fees and review", description: "Check everything, then create your hostel. You can change all of it later." },
  ][step];

  return (
    <OnboardingShell
      steps={CREATE_STEPS}
      current={step + 1}
      wide={step === 1}
      eyebrow={`Step ${step + 1} of 3`}
      title={meta.title}
      description={meta.description}
      footer={
        <>
          <BackButton onClick={back} />
          {step < 2 ? (
            <NextButton onClick={next}>Continue</NextButton>
          ) : (
            <NextButton busy={busy} onClick={() => void create()} icon={false}>
              {busy ? "Creating rooms…" : "Create hostel"}
            </NextButton>
          )}
        </>
      }
    >
      {error && (
        <div className="mb-6">
          <Alert tone="bad" title={error} />
        </div>
      )}
      <StepBody stepKey={step} dir={dir}>
        {step === 0 && (
          <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
            <Field label="Hostel name" htmlFor="h-name" className="sm:col-span-2">
              <Input id="h-name" className="h-11" value={hostelName} onChange={(e) => setHostelName(e.target.value)} placeholder="Sunrise Residency" autoFocus />
            </Field>
            <Field label="City" htmlFor="h-city" hint="Optional">
              <Input id="h-city" className="h-11" value={city} onChange={(e) => setCity(e.target.value)} />
            </Field>
            <Field label="Your name" htmlFor="h-you">
              <Input id="h-you" className="h-11" value={yourName} onChange={(e) => setYourName(e.target.value)} />
            </Field>
            <Field label="Your mobile number" htmlFor="h-phone" className="sm:col-span-2">
              <PhoneInput id="h-phone" value={phone} onChange={setPhone} />
            </Field>
          </div>
        )}

        {step === 1 && (
          <div className="flex flex-col gap-4">
            {blocks.map((b) => {
              const code = b.code.trim().toUpperCase() || "?";
              const last = `${code}-${b.floors}${String(Math.max(1, b.roomsPerFloor)).padStart(2, "0")}`;
              return (
                <section key={b.key} className="overflow-hidden rounded-xl border border-border" aria-label={b.name || "Block"}>
                  <div className="flex items-end gap-3 border-b border-border bg-muted/50 px-5 py-4">
                    <span className="mb-0.5 flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-[15px] font-semibold text-primary-foreground">{code}</span>
                    <Field label="Block name" htmlFor={`b-name-${b.key}`} className="flex-1">
                      <Input id={`b-name-${b.key}`} value={b.name} onChange={(e) => update(b.key, { name: e.target.value })} />
                    </Field>
                    <Field label="Code" htmlFor={`b-code-${b.key}`} className="w-20">
                      <Input id={`b-code-${b.key}`} value={b.code} maxLength={3} className="text-center" onChange={(e) => update(b.key, { code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} />
                    </Field>
                    {blocks.length > 1 && (
                      <button type="button" onClick={() => setBlocks((bs) => bs.filter((x) => x.key !== b.key))} aria-label={`Remove ${b.name}`} className="mb-0.5 flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-danger-soft hover:text-danger">
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    )}
                  </div>
                  <div className="grid gap-5 px-5 py-5 sm:grid-cols-2">
                    <div>
                      <p className="mb-1.5 text-[13px] font-medium text-secondary-foreground">Who lives here</p>
                      <Segments label="Who lives here" value={b.gender} onChange={(x) => update(b.key, { gender: x })} options={[{ value: "M", label: "Boys" }, { value: "F", label: "Girls" }]} />
                    </div>
                    <div>
                      <p className="mb-1.5 text-[13px] font-medium text-secondary-foreground">Room type</p>
                      <Segments label="Room type" value={b.type} onChange={(x) => update(b.key, { type: x })} options={[{ value: "single", label: "Single" }, { value: "double", label: "Double" }, { value: "triple", label: "Triple" }]} />
                    </div>
                    <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-3">
                      <NumberStepper id={`b-f-${b.key}`} label="Floors" value={b.floors} min={1} max={30} onChange={(x) => update(b.key, { floors: x })} />
                      <NumberStepper id={`b-r-${b.key}`} label="Rooms per floor" value={b.roomsPerFloor} min={1} max={60} onChange={(x) => update(b.key, { roomsPerFloor: x })} />
                      <Field label="Rent per bed (₹/month)" htmlFor={`b-rent-${b.key}`} className="col-span-2 sm:col-span-1">
                        <Input id={`b-rent-${b.key}`} inputMode="numeric" className="h-10 tnum" value={b.rent || ""} onChange={(e) => update(b.key, { rent: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
                      </Field>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3">
                    <div className="flex flex-wrap gap-2">
                      <ToggleChip on={b.ac} onClick={() => update(b.key, { ac: !b.ac })}>
                        AC
                      </ToggleChip>
                      <ToggleChip on={b.attachedBath} onClick={() => update(b.key, { attachedBath: !b.attachedBath })}>
                        Attached bathroom
                      </ToggleChip>
                    </div>
                    <p className="text-[13px] text-muted-foreground tnum">
                      {code}-101 to {last} · <span className="font-medium text-foreground">{b.floors * b.roomsPerFloor} rooms</span> · {b.floors * b.roomsPerFloor * bedsPer[b.type]} beds
                    </p>
                  </div>
                </section>
              );
            })}
            <button
              type="button"
              disabled={blocks.length >= 20}
              onClick={() => setBlocks((bs) => [...bs, newBlock(bs.length)])}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong text-sm font-medium text-secondary-foreground transition-colors hover:border-primary hover:bg-primary-soft/50 hover:text-primary"
            >
              <Plus className="size-4" aria-hidden /> Add another block
            </button>
            <p className="text-right text-sm text-muted-foreground tnum">
              Total: <span className="font-semibold text-foreground">{totals.rooms} rooms · {totals.beds} beds</span>
            </p>
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-8">
            <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
              <Field label="Mess fee per month (₹)" htmlFor="h-mess" hint="Rebates for days away are worked out from this.">
                <Input id="h-mess" inputMode="numeric" className="h-11 tnum" value={mess || ""} onChange={(e) => setMess(Number(e.target.value.replace(/\D/g, "")) || 0)} />
              </Field>
              <Field label="UPI ID" htmlFor="h-upi" hint="Optional. For students paying you directly.">
                <Input id="h-upi" className="h-11" value={upiId} onChange={(e) => setUpiId(e.target.value.trim())} placeholder="hostel@okhdfcbank" />
              </Field>
            </div>
            <div>
              <p className="mb-3 text-sm font-semibold">Review</p>
              <dl className="divide-y divide-border overflow-hidden rounded-xl border border-border">
                <ReviewRow k="Hostel" v={`${hostelName}${city ? `, ${city}` : ""}`} onEdit={() => go(0)} />
                <ReviewRow k="Manager" v={`${yourName} · +91 ${phone}`} onEdit={() => go(0)} />
                <ReviewRow
                  k="Blocks"
                  v={
                    <span className="flex flex-col gap-1">
                      {blocks.map((b) => (
                        <span key={b.key} className="tnum">
                          {b.name} <span className="text-muted-foreground">({b.gender === "M" ? "boys" : "girls"})</span> · {b.floors * b.roomsPerFloor} {b.type} rooms · {money(b.rent * 100)} a bed
                        </span>
                      ))}
                    </span>
                  }
                  onEdit={() => go(1)}
                />
                <ReviewRow k="In total" v={<span className="font-semibold tnum">{totals.rooms} rooms · {totals.beds} beds</span>} />
              </dl>
            </div>
          </div>
        )}
      </StepBody>
    </OnboardingShell>
  );
}

function ToggleChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors", on ? "border-primary bg-primary-soft text-primary" : "border-border-strong text-secondary-foreground hover:border-primary/50")}
    >
      {on ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
      {children}
    </button>
  );
}

function ReviewRow({ k, v, onEdit }: { k: string; v: React.ReactNode; onEdit?: () => void }) {
  return (
    <div className="flex items-start gap-4 px-5 py-3.5 text-sm">
      <dt className="w-24 shrink-0 text-muted-foreground">{k}</dt>
      <dd className="min-w-0 flex-1">{v}</dd>
      {onEdit && (
        <button type="button" onClick={onEdit} className="shrink-0 text-[13px] font-medium text-primary hover:underline">
          Edit
        </button>
      )}
    </div>
  );
}
