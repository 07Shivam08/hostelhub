import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowLeft, ArrowRight, BedDouble, Building2, Check, ChevronRight, Copy, KeyRound, Loader2, LogOut, Plus, Trash2, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn, money } from "@/lib/format";
import { habitSummary } from "@/lib/ai";
import type { Habits } from "@/lib/types";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui";
import { ChoiceChips, FadeIn, NumberStepper, StepActions, StepBody, StepHeader, SuccessMark } from "@/components/flow";

const PENDING_CODE = "hostelhub-join-code";
export const rememberJoinCode = (code: string) => sessionStorage.setItem(PENDING_CODE, code);

/** Accepts a bare code or a pasted invite link like https://…/join/ABCD2345. */
const cleanCode = (raw: string) => {
  const fromLink = raw.match(/join\/([A-Za-z0-9]{8,10})/)?.[1];
  return (fromLink ?? raw).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
};

/* ---------------- Shell ---------------- */

export function Onboarding({ inviteCode }: { inviteCode?: string }) {
  const account = useAuth((s) => s.account);
  const signOut = useAuth((s) => s.signOut);
  const initial = cleanCode(inviteCode ?? sessionStorage.getItem(PENDING_CODE) ?? "");
  const [path, setPath] = useState<"choose" | "join" | "create">(initial ? "join" : "choose");

  return (
    <div className="min-h-dvh bg-background">
      <header className="flex h-14 items-center justify-between border-b border-border bg-card/80 px-4 backdrop-blur lg:px-8">
        <div className="flex items-center gap-2.5">
          <img src="/favicon.svg" alt="" className="size-7" />
          <span className="font-semibold">HostelHub</span>
        </div>
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <span className="hidden max-w-[220px] truncate sm:inline" title={account?.email}>
            {account?.email}
          </span>
          <Button variant="ghost" size="sm" onClick={() => void signOut()}>
            <LogOut className="size-4" aria-hidden /> Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[640px] px-4 pt-8 pb-10 sm:pt-14">
        <FadeIn key={path}>
          {path === "choose" && <Choose name={account?.name ?? ""} onPick={setPath} />}
          {path === "join" && <JoinFlow initialCode={initial} onBack={() => setPath("choose")} />}
          {path === "create" && <CreateHostel onBack={() => setPath("choose")} />}
        </FadeIn>
      </main>
    </div>
  );
}

function Choose({ name, onPick }: { name: string; onPick: (p: "join" | "create") => void }) {
  return (
    <>
      <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.015em]">Hi {name.split(" ")[0] || "there"}, how will you use HostelHub?</h1>
      <p className="mt-2 text-sm text-muted-foreground">You can only be part of one hostel per account.</p>
      <div className="mt-8 flex flex-col gap-3">
        <OptionRow
          icon={<KeyRound className="size-5" aria-hidden />}
          title="I'm joining my hostel"
          text="Students, wardens and staff. Use the code from your hostel office, notice board or invite link."
          onClick={() => onPick("join")}
        />
        <OptionRow
          icon={<Building2 className="size-5" aria-hidden />}
          title="I run a hostel"
          text="Set up blocks, rooms and rent in about two minutes, then invite your wardens and students."
          onClick={() => onPick("create")}
        />
      </div>
    </>
  );
}

function OptionRow({ icon, title, text, onClick }: { icon: React.ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="group flex items-center gap-4 rounded-xl border border-border bg-card p-5 text-left transition-[border-color,box-shadow,transform] duration-200 hover:border-primary/50 hover:shadow-float active:scale-[0.99]"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="mt-0.5 block text-[13px] text-muted-foreground">{text}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-faint transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
    </button>
  );
}

function BackLink({ onClick, children = "Back" }: { onClick: () => void; children?: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex h-10 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-secondary-foreground hover:bg-muted hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden /> {children}
    </button>
  );
}

function PrimaryAction({ children, busy, disabled, onClick, type = "button" }: { children: React.ReactNode; busy?: boolean; disabled?: boolean; onClick?: () => void; type?: "button" | "submit" }) {
  return (
    <Button type={type} size="lg" loading={busy} disabled={disabled} onClick={onClick} className="min-w-36">
      {children}
      {!busy && <ArrowRight className="size-4" aria-hidden />}
    </Button>
  );
}

/* ---------------- Join ---------------- */

interface CodeInfo {
  hostelName: string;
  role: "student" | "warden" | "manager";
  title?: string;
}

function JoinFlow({ initialCode, onBack }: { initialCode: string; onBack: () => void }) {
  const [code, setCode] = useState(initialCode);
  const [info, setInfo] = useState<CodeInfo | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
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
    }, 250);
    return () => clearTimeout(t);
  }, [code]);

  useEffect(() => {
    if (!initialCode) inputRef.current?.focus();
  }, [initialCode]);

  if (info && confirmed) return info.role === "student" ? <StudentJoin code={code} hostelName={info.hostelName} onBack={() => setConfirmed(false)} /> : <StaffJoin code={code} info={info} onBack={() => setConfirmed(false)} />;

  return (
    <>
      <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.015em]">Enter your hostel code</h1>
      <p className="mt-2 text-sm text-muted-foreground">It's on the notice board, or in the link your warden or manager shared. Pasting the whole link works too.</p>
      <div className="mt-8">
        <label htmlFor="join-code" className="sr-only">
          Hostel or invite code
        </label>
        <div className="relative">
          <input
            ref={inputRef}
            id="join-code"
            value={code}
            onChange={(e) => setCode(cleanCode(e.target.value))}
            onPaste={(e) => {
              e.preventDefault();
              setCode(cleanCode(e.clipboardData.getData("text")));
            }}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="ABCD2345"
            aria-invalid={!!error}
            aria-describedby="join-code-status"
            className={cn(
              "h-16 w-full rounded-xl border bg-card px-5 text-center text-[26px] font-semibold tracking-[0.28em] uppercase tnum transition-colors outline-none placeholder:text-muted-2 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring/30",
              error ? "border-danger" : info ? "border-success" : "border-border-strong focus:border-ring",
            )}
          />
          {checking && <Loader2 className="absolute top-1/2 right-5 size-5 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />}
        </div>
        <div id="join-code-status" className="mt-3 min-h-[76px]" aria-live="polite">
          {error && <p className="text-sm text-danger">{error}</p>}
          {!error && !info && !checking && <p className="text-[13px] text-muted-foreground">Students get an 8-character code. Staff invites have 10 characters and work once.</p>}
          {info && (
            <FadeIn>
              <div className="flex items-center gap-3 rounded-xl border border-success/40 bg-success-soft px-4 py-3.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-success text-white">
                  <Check className="size-5" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="font-semibold">{info.hostelName}</p>
                  <p className="text-[13px] text-secondary-foreground">You'll join as {info.role === "student" ? "a student" : info.title || (info.role === "manager" ? "a manager" : "a warden")}.</p>
                </div>
              </div>
            </FadeIn>
          )}
        </div>
      </div>
      <StepActions>
        <BackLink onClick={onBack} />
        <PrimaryAction disabled={!info} onClick={() => setConfirmed(true)}>
          Continue
        </PrimaryAction>
      </StepActions>
    </>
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

const digits = (v: string) => v.replace(/\D/g, "").slice(-10);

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
      <DonePanel
        title={`You're in, ${v.name.split(" ")[0]}`}
        text={`Welcome to ${hostelName}. Next, pick your bed on the floor map. You'll see how well you'd match with the people already in each room.`}
        action="Find my bed"
        busy={opening}
        onAction={() => {
          setOpening(true);
          void refresh();
        }}
      />
    );

  const titles = [
    { title: "About you", description: `This is how ${hostelName} will know you. Other students never see your phone number.` },
    { title: "Parent or guardian", description: "When you apply for leave, they approve it from a link on their phone. No app or login needed." },
    { title: "How you live", description: "Used to match you with compatible roommates. Others see this without your name." },
  ];

  return (
    <form
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault();
        if (step < 2) void next();
        else void submit();
      }}
    >
      <StepHeader step={step + 1} total={3} title={titles[step].title} description={titles[step].description} />
      {error && (
        <div className="mb-4">
          <Alert tone="bad" title={error} />
        </div>
      )}
      <StepBody stepKey={step} dir={dir}>
        {step === 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="p-name" error={e.name?.message} className="sm:col-span-2">
              <Input id="p-name" className="h-11" autoComplete="name" {...register("name")} />
            </Field>
            <Field label="Roll or admission number" htmlFor="p-roll" error={e.roll?.message}>
              <Input id="p-roll" className="h-11" autoComplete="off" {...register("roll")} />
            </Field>
            <Field label="Course" htmlFor="p-course" error={e.course?.message}>
              <Input id="p-course" className="h-11" placeholder="B.Tech CSE" {...register("course")} />
            </Field>
            <ChoiceChips label="Year" value={v.year} onChange={(x) => setValue("year", x, { shouldDirty: true })} options={[1, 2, 3, 4, 5].map((y) => ({ value: y, label: `Year ${y}` }))} className="sm:col-span-2" />
            <ChoiceChips
              label="Gender"
              value={v.gender}
              onChange={(x) => setValue("gender", x, { shouldDirty: true })}
              options={[
                { value: "M", label: "Male", hint: "Boys' blocks" },
                { value: "F", label: "Female", hint: "Girls' blocks" },
              ]}
            />
            <Field label="Date of birth" htmlFor="p-dob" hint="Under 18s always need a parent's approval for leave." error={e.dob?.message}>
              <Input id="p-dob" type="date" className="h-11" {...register("dob")} />
            </Field>
            <Field label="Your mobile number" htmlFor="p-phone" error={e.phone?.message} className="sm:col-span-2">
              <PhoneInput id="p-phone" value={v.phone} onChange={(x) => setValue("phone", x, { shouldValidate: !!e.phone })} />
            </Field>
          </div>
        )}
        {step === 1 && (
          <div className="flex flex-col gap-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" htmlFor="p-pname" error={e.parentName?.message}>
                <Input id="p-pname" className="h-11" {...register("parentName")} />
              </Field>
              <Field label="Mobile number" htmlFor="p-pphone" error={e.parentPhone?.message}>
                <PhoneInput id="p-pphone" value={v.parentPhone} onChange={(x) => setValue("parentPhone", x, { shouldValidate: !!e.parentPhone })} />
              </Field>
            </div>
            <div className="rounded-xl border border-border bg-muted/60 p-4">
              <p className="mb-2 text-xs font-medium text-muted-foreground">What {v.parentName.split(" ")[0] || "they"} will get when you apply for leave</p>
              <div className="max-w-[340px] rounded-lg rounded-tl-sm bg-card px-3.5 py-2.5 text-[13px] shadow-sm ring-1 ring-border">
                {v.name.split(" ")[0] || "Your child"} has asked for leave from Fri 6 pm to Sun 8 pm (home). Please approve or decline: <span className="text-primary underline">hostelhub.app/consent/…</span>
                <span className="mt-1 block text-right text-[11px] text-faint">{hostelName}</span>
              </div>
            </div>
          </div>
        )}
        {step === 2 && (
          <div className="flex flex-col gap-5">
            <ChoiceChips label="Sleep" value={v.sleep} onChange={(x) => setValue("sleep", x)} options={[{ value: "early", label: "Early", hint: "Before 11 pm" }, { value: "normal", label: "Around midnight" }, { value: "late", label: "Late", hint: "After 1 am" }]} />
            <ChoiceChips
              label="Tidiness"
              value={v.tidiness}
              onChange={(x) => setValue("tidiness", x)}
              options={[
                { value: 1, label: "1", hint: "Relaxed" },
                { value: 2, label: "2" },
                { value: 3, label: "3", hint: "Fairly tidy" },
                { value: 4, label: "4" },
                { value: 5, label: "5", hint: "Very tidy" },
              ]}
            />
            <ChoiceChips label="Studying" value={v.study} onChange={(x) => setValue("study", x)} options={[{ value: "silent", label: "In silence" }, { value: "music", label: "With music" }, { value: "group", label: "In groups" }]} />
            <ChoiceChips label="Friends over" value={v.guests} onChange={(x) => setValue("guests", x)} options={[{ value: "rarely", label: "Rarely" }, { value: "sometimes", label: "Sometimes" }, { value: "often", label: "Often" }]} />
            <ChoiceChips label="Food" value={v.diet} onChange={(x) => setValue("diet", x)} options={[{ value: "veg", label: "Vegetarian" }, { value: "egg", label: "Eggetarian" }, { value: "nonveg", label: "Non-vegetarian" }]} />
            <Field label="Anything roommates should know (optional)" htmlFor="p-note">
              <Textarea id="p-note" maxLength={120} placeholder="Light sleeper, early gym, I play guitar…" className="min-h-16" {...register("note")} />
            </Field>
            <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4">
              <UsersRound className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <div className="text-[13px]">
                <p className="font-medium">How possible roommates see you</p>
                <p className="mt-0.5 text-muted-foreground">A student who {habitSummary({ sleep: v.sleep, tidiness: v.tidiness as Habits["tidiness"], study: v.study, guests: v.guests, diet: v.diet })}.{v.note ? ` "${v.note}"` : ""}</p>
              </div>
            </div>
          </div>
        )}
      </StepBody>
      <StepActions>
        <BackLink onClick={back} />
        <PrimaryAction type="submit" busy={formState.isSubmitting}>
          {step < 2 ? "Continue" : `Join ${hostelName}`}
        </PrimaryAction>
      </StepActions>
    </form>
  );
}

function PhoneInput({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex h-11 overflow-hidden rounded-md border border-border-strong bg-card focus-within:border-ring">
      <span className="flex items-center border-r border-border bg-muted px-3 text-sm text-muted-foreground tnum">+91</span>
      <input id={id} inputMode="numeric" autoComplete="tel-national" maxLength={14} value={value} onChange={(e) => onChange(digits(e.target.value))} className="w-full min-w-0 bg-transparent px-3 text-sm tnum outline-none" />
    </div>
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
  const valid = name.trim().length >= 2 && /^[6-9]\d{9}$/.test(phone);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return setError(name.trim().length < 2 ? "Enter your full name." : "Enter your 10-digit mobile number.");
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
      <DonePanel
        title={`Welcome to ${info.hostelName}`}
        text="Today's view shows what needs you: leave to approve, complaints near their deadline and visitors at the gate."
        action="Open today's view"
        busy={busy}
        onAction={() => {
          setBusy(true);
          void refresh();
        }}
      />
    );
  return (
    <form onSubmit={submit} noValidate>
      <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.015em]">Join {info.hostelName}</h1>
      <p className="mt-2 text-sm text-muted-foreground">You've been invited as {info.title || (info.role === "manager" ? "a manager" : "a warden")}.</p>
      {error && (
        <div className="mt-5">
          <Alert tone="bad" title={error} />
        </div>
      )}
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <Field label="Full name" htmlFor="s-name">
          <Input id="s-name" className="h-11" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Mobile number" htmlFor="s-phone" hint="Shown to students only for emergencies.">
          <PhoneInput id="s-phone" value={phone} onChange={setPhone} />
        </Field>
      </div>
      <StepActions>
        <BackLink onClick={onBack} />
        <PrimaryAction type="submit" busy={busy}>
          Join
        </PrimaryAction>
      </StepActions>
    </form>
  );
}

function DonePanel({ title, text, action, busy, onAction, children }: { title: string; text: string; action: string; busy: boolean; onAction: () => void; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start">
      <SuccessMark />
      <h1 className="mt-5 text-[28px] leading-tight font-semibold tracking-[-0.015em]">{title}</h1>
      <p className="mt-2 max-w-[52ch] text-sm text-muted-foreground">{text}</p>
      {children}
      <div className="mt-8">
        <PrimaryAction busy={busy} onClick={onAction}>
          {action}
        </PrimaryAction>
      </div>
    </div>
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
    if (s === 2) {
      if (upiId && !/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(upiId)) return "That UPI ID looks wrong. It should look like name@bank.";
    }
    return null;
  };

  const next = () => {
    const p = problemsFor(step);
    if (p) return setError(p);
    setError(null);
    setDir(1);
    setStep((s) => s + 1);
  };
  const back = () => {
    setError(null);
    if (step === 0) return onBack();
    setDir(-1);
    setStep((s) => s - 1);
  };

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
      <DonePanel
        title={`${hostelName} is ready`}
        text={`${totals.rooms} rooms and ${totals.beds} beds are set up. Share this code with students so they can join and book beds. You'll also find it later under People.`}
        action="Open my dashboard"
        busy={opening}
        onAction={() => {
          setOpening(true);
          void refresh();
        }}
      >
        {done.joinCode && (
          <div className="mt-6 w-full rounded-xl border border-border bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">Student join code</p>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[26px] font-semibold tracking-[0.2em] tnum">{done.joinCode}</span>
              <Button
                variant="secondary"
                size="sm"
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
            <p className="mt-1 truncate text-xs text-muted-foreground" title={link}>
              {link}
            </p>
          </div>
        )}
      </DonePanel>
    );
  }

  const titles = [
    { title: "Your hostel", description: "The basics. Students see the hostel name when they join." },
    { title: "Blocks and rooms", description: "Add each building or wing. Rooms and beds are created for you, numbered like A-101." },
    { title: "Fees and review", description: "Check everything, then create your hostel. You can change all of it later." },
  ];

  return (
    <div>
      <StepHeader step={step + 1} total={3} title={titles[step].title} description={titles[step].description} />
      {error && (
        <div className="mb-4">
          <Alert tone="bad" title={error} />
        </div>
      )}
      <StepBody stepKey={step} dir={dir}>
        {step === 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Hostel name" htmlFor="h-name" className="sm:col-span-2">
              <Input id="h-name" className="h-11" value={hostelName} onChange={(e) => setHostelName(e.target.value)} placeholder="Sunrise Residency" autoFocus />
            </Field>
            <Field label="City (optional)" htmlFor="h-city">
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
          <div className="flex flex-col gap-3">
            {blocks.map((b) => {
              const code = b.code.trim().toUpperCase() || "?";
              const last = `${code}-${b.floors}${String(Math.max(1, b.roomsPerFloor)).padStart(2, "0")}`;
              return (
                <section key={b.key} className="rounded-xl border border-border bg-card p-4" aria-label={b.name || "Block"}>
                  <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-[15px] font-semibold text-primary">{code}</span>
                    <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-[minmax(0,1fr)_88px]">
                      <Field label="Block name" htmlFor={`b-name-${b.key}`}>
                        <Input id={`b-name-${b.key}`} value={b.name} onChange={(e) => update(b.key, { name: e.target.value })} />
                      </Field>
                      <Field label="Code" htmlFor={`b-code-${b.key}`}>
                        <Input id={`b-code-${b.key}`} value={b.code} maxLength={3} onChange={(e) => update(b.key, { code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} />
                      </Field>
                    </div>
                    {blocks.length > 1 && (
                      <button type="button" onClick={() => setBlocks((bs) => bs.filter((x) => x.key !== b.key))} aria-label={`Remove ${b.name}`} className="mt-6 rounded-md p-2 text-muted-foreground hover:bg-danger-soft hover:text-danger">
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    )}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-x-6 gap-y-4">
                    <ChoiceChips label="Who lives here" value={b.gender} onChange={(x) => update(b.key, { gender: x })} options={[{ value: "M", label: "Boys" }, { value: "F", label: "Girls" }]} />
                    <ChoiceChips label="Room type" value={b.type} onChange={(x) => update(b.key, { type: x })} options={[{ value: "single", label: "Single" }, { value: "double", label: "Double" }, { value: "triple", label: "Triple" }]} />
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <NumberStepper id={`b-f-${b.key}`} label="Floors" value={b.floors} min={1} max={30} onChange={(x) => update(b.key, { floors: x })} />
                    <NumberStepper id={`b-r-${b.key}`} label="Rooms per floor" value={b.roomsPerFloor} min={1} max={60} onChange={(x) => update(b.key, { roomsPerFloor: x })} />
                    <Field label="Rent per bed (₹/month)" htmlFor={`b-rent-${b.key}`} className="col-span-2 sm:col-span-1">
                      <Input id={`b-rent-${b.key}`} inputMode="numeric" className="h-10 tnum" value={b.rent || ""} onChange={(e) => update(b.key, { rent: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
                    </Field>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                    <div className="flex flex-wrap gap-2">
                      <ToggleChip on={b.ac} onClick={() => update(b.key, { ac: !b.ac })}>
                        AC
                      </ToggleChip>
                      <ToggleChip on={b.attachedBath} onClick={() => update(b.key, { attachedBath: !b.attachedBath })}>
                        Attached bathroom
                      </ToggleChip>
                    </div>
                    <p className="text-[13px] text-muted-foreground tnum">
                      {code}-101 to {last} · {b.floors * b.roomsPerFloor} rooms · {b.floors * b.roomsPerFloor * bedsPer[b.type]} beds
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
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Mess fee per month (₹)" htmlFor="h-mess" hint="Rebates for days away are worked out from this.">
                <Input id="h-mess" inputMode="numeric" className="h-11 tnum" value={mess || ""} onChange={(e) => setMess(Number(e.target.value.replace(/\D/g, "")) || 0)} />
              </Field>
              <Field label="UPI ID (optional)" htmlFor="h-upi" hint="For students who pay you directly by UPI. Online payments work without it.">
                <Input id="h-upi" className="h-11" value={upiId} onChange={(e) => setUpiId(e.target.value.trim())} placeholder="hostel@okhdfcbank" />
              </Field>
            </div>
            <dl className="divide-y divide-border rounded-xl border border-border bg-card">
              <ReviewRow k="Hostel" v={`${hostelName}${city ? `, ${city}` : ""}`} onEdit={() => (setDir(-1), setStep(0))} />
              <ReviewRow k="Manager" v={`${yourName} · +91 ${phone}`} onEdit={() => (setDir(-1), setStep(0))} />
              <ReviewRow
                k="Blocks"
                v={
                  <span className="flex flex-col gap-0.5">
                    {blocks.map((b) => (
                      <span key={b.key} className="tnum">
                        {b.name} ({b.gender === "M" ? "boys" : "girls"}): {b.floors * b.roomsPerFloor} {b.type} rooms, {money(b.rent * 100)} a bed
                      </span>
                    ))}
                  </span>
                }
                onEdit={() => (setDir(-1), setStep(1))}
              />
              <ReviewRow k="Total" v={<span className="font-semibold tnum">{totals.rooms} rooms · {totals.beds} beds</span>} />
            </dl>
          </div>
        )}
      </StepBody>
      <StepActions>
        <BackLink onClick={back} />
        {step < 2 ? (
          <PrimaryAction onClick={next}>Continue</PrimaryAction>
        ) : (
          <Button size="lg" loading={busy} onClick={() => void create()} className="min-w-36">
            {!busy && <BedDouble className="size-4" aria-hidden />}
            {busy ? "Creating rooms…" : "Create hostel"}
          </Button>
        )}
      </StepActions>
    </div>
  );
}

function ToggleChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium transition-colors",
        on ? "border-primary bg-primary-soft text-primary" : "border-border-strong text-secondary-foreground hover:border-primary/50",
      )}
    >
      {on ? <Check className="size-3.5" aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
      {children}
    </button>
  );
}

function ReviewRow({ k, v, onEdit }: { k: string; v: React.ReactNode; onEdit?: () => void }) {
  return (
    <div className="flex items-start gap-4 px-4 py-3 text-sm">
      <dt className="w-20 shrink-0 text-muted-foreground">{k}</dt>
      <dd className="min-w-0 flex-1">{v}</dd>
      {onEdit && (
        <button type="button" onClick={onEdit} className="shrink-0 text-[13px] font-medium text-primary hover:underline">
          Edit
        </button>
      )}
    </div>
  );
}
