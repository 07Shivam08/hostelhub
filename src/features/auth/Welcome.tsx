import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useReducedMotion } from "motion/react";
import { ArrowRight, Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/format";
import { Alert, Input } from "@/components/ui";
import { FadeIn, PasswordInput, StrengthMeter } from "@/components/flow";

const SignInSchema = z.object({
  email: z.email("Enter the email you signed up with."),
  password: z.string().min(1, "Enter your password."),
});
const SignUpSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name, as your hostel knows it."),
  email: z.email("Enter a valid email address."),
  password: z.string().min(8, "Use at least 8 characters."),
});

type Mode = "signin" | "signup" | "forgot";

export function Welcome({ inviteCode }: { inviteCode?: string }) {
  const [params, setParams] = useSearchParams();
  const asked = params.get("mode");
  const mode: Mode = asked === "forgot" ? "forgot" : asked === "signup" || (inviteCode && asked !== "signin") ? "signup" : "signin";
  const setMode = (m: Mode) =>
    setParams(
      (p) => {
        p.set("mode", m);
        return p;
      },
      { replace: true },
    );

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <BrandPanel />
      <main className="flex min-h-dvh flex-col px-5 py-8 sm:px-10 lg:min-h-0">
        <div className="flex items-center gap-2.5 lg:hidden">
          <img src="/favicon.svg" alt="" className="size-8" />
          <span className="text-lg font-semibold">HostelHub</span>
        </div>
        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center py-10">
          {inviteCode && (
            <div className="mb-6 rounded-lg border border-primary/30 bg-primary-soft px-4 py-3 text-[13px]">
              <p className="font-medium text-primary">You've been invited to a hostel</p>
              <p className="mt-0.5 text-secondary-foreground">
                {mode === "signup" ? "Create your account" : "Sign in"} and you'll join with code <span className="font-semibold tracking-wider tnum">{inviteCode}</span> straight after.
              </p>
            </div>
          )}
          <FadeIn key={mode}>
            {mode === "signin" && <SignInForm onSwitch={() => setMode("signup")} onForgot={() => setMode("forgot")} />}
            {mode === "signup" && <SignUpForm onSwitch={() => setMode("signin")} />}
            {mode === "forgot" && <ForgotForm onBack={() => setMode("signin")} />}
          </FadeIn>
        </div>
        <p className="mx-auto max-w-[400px] text-center text-xs text-faint">Each hostel's data is private to its own students and staff.</p>
      </main>
    </div>
  );
}

/* ---------------- Forms ---------------- */

export function SubmitButton({ busy, stage, children }: { busy: boolean; stage: string | null; children: React.ReactNode }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="group relative mt-2 inline-flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-md bg-primary px-5 text-[15px] font-medium text-primary-foreground transition-[opacity,transform] duration-150 hover:opacity-92 active:scale-[0.98] disabled:cursor-progress"
    >
      {busy ? (
        <>
          <Loader2 className="size-4 animate-spin" aria-hidden />
          <span aria-live="polite">{stage ?? "Please wait…"}</span>
        </>
      ) : (
        <>
          {children}
          <ArrowRight className="size-4 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
        </>
      )}
    </button>
  );
}

export function FieldRow({ id, label, error, hint, children, aside }: { id: string; label: string; error?: string; hint?: React.ReactNode; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-[13px] font-medium text-secondary-foreground">
          {label}
        </label>
        {aside}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : (
        hint
      )}
    </div>
  );
}

function SignInForm({ onSwitch, onForgot }: { onSwitch: () => void; onForgot: () => void }) {
  const signIn = useAuth((s) => s.signIn);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const { register, handleSubmit, formState, setFocus } = useForm({ resolver: zodResolver(SignInSchema), defaultValues: { email: "", password: "" } });
  useEffect(() => setFocus("email"), [setFocus]);
  const e = formState.errors;
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await signIn(v.email, v.password, setStage);
    } catch (err) {
      setError((err as Error).message);
      setStage(null);
    }
  });
  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <div className="mb-2">
        <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.015em]">Welcome back</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Sign in to see your room, bills, leave and requests.</p>
      </div>
      {error && <Alert tone="bad" title={error} />}
      <FieldRow id="si-email" label="Email" error={e.email?.message}>
        <Input id="si-email" type="email" autoComplete="email" inputMode="email" className="h-11" aria-invalid={!!e.email} aria-describedby={e.email ? "si-email-error" : undefined} {...register("email")} />
      </FieldRow>
      <FieldRow
        id="si-pass"
        label="Password"
        error={e.password?.message}
        aside={
          <button type="button" onClick={onForgot} className="text-[13px] font-medium text-primary hover:underline">
            Forgot password?
          </button>
        }
      >
        <PasswordInput id="si-pass" autoComplete="current-password" aria-invalid={!!e.password} {...register("password")} />
      </FieldRow>
      <SubmitButton busy={formState.isSubmitting} stage={stage}>
        Sign in
      </SubmitButton>
      <p className="mt-2 text-center text-sm text-muted-foreground">
        New to HostelHub?{" "}
        <button type="button" onClick={onSwitch} className="font-medium text-primary hover:underline">
          Create an account
        </button>
      </p>
    </form>
  );
}

function SignUpForm({ onSwitch }: { onSwitch: () => void }) {
  const signUp = useAuth((s) => s.signUp);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const { register, handleSubmit, formState, watch, setFocus } = useForm({ resolver: zodResolver(SignUpSchema), defaultValues: { name: "", email: "", password: "" } });
  useEffect(() => setFocus("name"), [setFocus]);
  const e = formState.errors;
  const password = watch("password");
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await signUp(v.name, v.email, v.password, setStage);
    } catch (err) {
      setError((err as Error).message);
      setStage(null);
    }
  });
  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <div className="mb-2">
        <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.015em]">Create your account</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">For students, wardens and hostel managers. Next you'll join your hostel or set one up.</p>
      </div>
      {error && (
        <Alert
          tone="bad"
          title={error}
          action={
            /already exists/i.test(error) ? (
              <button type="button" onClick={onSwitch} className="text-sm font-medium text-danger underline">
                Sign in
              </button>
            ) : undefined
          }
        />
      )}
      <FieldRow id="su-name" label="Full name" error={e.name?.message}>
        <Input id="su-name" autoComplete="name" className="h-11" aria-invalid={!!e.name} {...register("name")} />
      </FieldRow>
      <FieldRow id="su-email" label="Email" error={e.email?.message}>
        <Input id="su-email" type="email" autoComplete="email" inputMode="email" className="h-11" aria-invalid={!!e.email} {...register("email")} />
      </FieldRow>
      <FieldRow id="su-pass" label="Password" error={e.password?.message} hint={<StrengthMeter password={password} />}>
        <PasswordInput id="su-pass" autoComplete="new-password" aria-invalid={!!e.password} {...register("password")} />
      </FieldRow>
      <SubmitButton busy={formState.isSubmitting} stage={stage}>
        Create account
      </SubmitButton>
      <p className="mt-2 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <button type="button" onClick={onSwitch} className="font-medium text-primary hover:underline">
          Sign in
        </button>
      </p>
    </form>
  );
}

function ForgotForm({ onBack }: { onBack: () => void }) {
  const requestReset = useAuth((s) => s.requestReset);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const { register, handleSubmit, formState, setFocus, getValues } = useForm({ resolver: zodResolver(SignInSchema.pick({ email: true })), defaultValues: { email: "" } });
  useEffect(() => setFocus("email"), [setFocus]);
  useEffect(() => {
    if (!cooldown) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  const send = async (email: string) => {
    setError(null);
    try {
      await requestReset(email);
      setSentTo(email);
      setCooldown(60);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const submit = handleSubmit((v) => send(v.email));

  if (sentTo)
    return (
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.015em]">Check your email</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            If an account exists for <span className="font-medium text-foreground">{sentTo}</span>, we've sent a link to set a new password. It works once and expires in an hour. Check spam if it's not there in a minute.
          </p>
        </div>
        {error && <Alert tone="bad" title={error} />}
        <button
          type="button"
          disabled={cooldown > 0}
          onClick={() => void send(getValues("email"))}
          className="h-11 rounded-md border border-border-strong bg-card text-sm font-medium transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:text-muted-foreground"
        >
          {cooldown > 0 ? `Send again in ${cooldown}s` : "Send the link again"}
        </button>
        <button type="button" onClick={onBack} className="text-center text-sm font-medium text-primary hover:underline">
          Back to sign in
        </button>
      </div>
    );

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <div className="mb-2">
        <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.015em]">Reset your password</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Enter the email you signed up with and we'll send you a link to choose a new password.</p>
      </div>
      {error && <Alert tone="bad" title={error} />}
      <FieldRow id="fp-email" label="Email" error={formState.errors.email?.message}>
        <Input id="fp-email" type="email" autoComplete="email" inputMode="email" className="h-11" aria-invalid={!!formState.errors.email} {...register("email")} />
      </FieldRow>
      <SubmitButton busy={formState.isSubmitting} stage="Sending the link…">
        Send reset link
      </SubmitButton>
      <button type="button" onClick={onBack} className="mt-2 text-center text-sm font-medium text-primary hover:underline">
        Back to sign in
      </button>
    </form>
  );
}

/* ---------------- Brand panel with a live floor map ---------------- */

type Tile = "free" | "taken" | "held" | "mine";
const FLOORS = 3;
const ROOMS = 6;

function seedTiles(): Tile[] {
  const pattern = "ttftttftttttfthttttftttfttfttttttftt"; // 36 beds: 3 floors × 6 rooms × 2
  return pattern.split("").map((c) => (c === "f" ? "free" : c === "h" ? "held" : "taken"));
}

export function BrandPanel() {
  const reduce = useReducedMotion();
  const [tiles, setTiles] = useState<Tile[]>(seedTiles);
  const [left, setLeft] = useState(9 * 60 + 42);

  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => {
      setTiles((prev) => {
        const next = [...prev];
        const i = Math.floor(Math.random() * next.length);
        if (next[i] === "mine") return prev;
        next[i] = next[i] === "free" ? "taken" : next[i] === "taken" ? "free" : "taken";
        return next;
      });
      setLeft((s) => (s > 1 ? s - 2 : 9 * 60 + 59));
    }, 2000);
    return () => clearInterval(t);
  }, [reduce]);

  const mineIndex = 2 * ROOMS * 2 + 3 * 2 + 1; // floor 1 (from top), room 4, bed B
  const shown = useMemo(() => tiles.map((t, i) => (i === mineIndex ? "mine" : t)), [tiles, mineIndex]);
  const free = shown.filter((t) => t === "free").length;

  return (
    <aside className="relative hidden overflow-hidden bg-primary text-primary-foreground lg:flex lg:flex-col lg:justify-between lg:p-12" aria-label="About HostelHub">
      {/* faint blueprint grid */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{ backgroundImage: "linear-gradient(currentColor 1px, transparent 1px), linear-gradient(90deg, currentColor 1px, transparent 1px)", backgroundSize: "32px 32px" }}
      />
      <div aria-hidden className="pointer-events-none absolute -top-32 -right-32 size-[520px] rounded-full bg-[radial-gradient(closest-side,oklch(1_0_0/0.12),transparent)]" />

      <div className="relative flex items-center gap-2.5">
        <span className="flex size-9 items-center justify-center rounded-lg bg-primary-foreground/12 text-base font-semibold ring-1 ring-primary-foreground/20">H</span>
        <span className="text-lg font-semibold">HostelHub</span>
      </div>

      <div className="relative max-w-[460px]">
        <h2 className="text-[34px] leading-[1.12] font-semibold tracking-[-0.02em] text-balance">Your hostel, without the register book.</h2>
        <p className="mt-3 text-[15px] text-primary-foreground/75 text-pretty">Pick an exact bed, see who you'd room with, get leave approved by your parents from a link, and pay bills in one place.</p>

        <figure className="mt-10 rounded-xl bg-primary-foreground/[0.07] p-5 ring-1 ring-primary-foreground/15 backdrop-blur-sm">
          <figcaption className="mb-4 flex items-center justify-between text-[13px]">
            <span className="font-medium">Aravali block · live</span>
            <span className="text-primary-foreground/70 tnum">{free} beds free</span>
          </figcaption>
          <div className="flex flex-col gap-2.5">
            {Array.from({ length: FLOORS }, (_, f) => (
              <div key={f} className="flex items-center gap-3">
                <span className="w-6 text-xs text-primary-foreground/60 tnum">F{FLOORS - f}</span>
                <div className="grid flex-1 grid-cols-6 gap-2">
                  {Array.from({ length: ROOMS }, (_, r) => (
                    <div key={r} className="flex gap-1 rounded-md bg-primary-foreground/[0.06] p-1 ring-1 ring-primary-foreground/10">
                      {[0, 1].map((b) => {
                        const t = shown[(f * ROOMS + r) * 2 + b];
                        return (
                          <span
                            key={b}
                            className={cn(
                              "h-5 flex-1 rounded-[3px] transition-colors duration-700",
                              t === "free" && "bg-transparent ring-1 ring-primary-foreground/45 ring-inset",
                              t === "taken" && "bg-primary-foreground/25",
                              t === "held" && "bg-warning",
                              t === "mine" && "bg-success shadow-[0_0_0_3px_oklch(1_0_0/0.18)]",
                            )}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-primary-foreground px-3.5 py-2.5 text-[13px] text-primary">
            <span>
              <span className="font-semibold">A-104 · bed B</span> held for you
            </span>
            <span className="font-medium tnum">
              {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} left
            </span>
          </div>
        </figure>
      </div>

      <ul className="relative flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-primary-foreground/70">
        <li>Roommate match before you book</li>
        <li>Parent approval by link</li>
        <li>Complaints with a deadline</li>
      </ul>
    </aside>
  );
}
