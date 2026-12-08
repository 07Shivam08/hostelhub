// Building blocks for multi-step flows (sign-up, joining, hostel setup): step header, animated step body,
// tappable choice chips, password field, number stepper and a success panel.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, Eye, EyeOff, Minus, Plus } from "lucide-react";
import { forwardRef, useId, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/format";

/* ---------------- Step header with progress ---------------- */

export function StepHeader({ step, total, title, description }: { step: number; total: number; title: string; description?: ReactNode }) {
  return (
    <div className="mb-6">
      <div className="mb-3 flex items-center gap-3">
        <span className="text-[13px] font-medium text-muted-foreground tnum">
          Step {step} of {total}
        </span>
        <div className="flex flex-1 gap-1.5" aria-hidden>
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-muted-2">
              <span className={cn("block h-full rounded-full bg-primary transition-transform duration-500 ease-[var(--ease-out)] origin-left", i < step ? "scale-x-100" : "scale-x-0")} />
            </span>
          ))}
        </div>
      </div>
      <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.01em]">{title}</h1>
      {description && <p className="mt-1 max-w-[60ch] text-sm text-muted-foreground text-pretty">{description}</p>}
    </div>
  );
}

/** Slides between steps. `dir` 1 = forward, -1 = back. */
export function StepBody({ stepKey, dir, children }: { stepKey: string | number; dir: number; children: ReactNode }) {
  const reduce = useReducedMotion();
  const x = reduce ? 0 : 24 * dir;
  return (
    <AnimatePresence mode="wait" initial={false} custom={dir}>
      <motion.div
        key={stepKey}
        initial={{ opacity: 0, x }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: reduce ? 0 : -24 * dir }}
        transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/** Fades whole screens in (used when moving between sign-in, setup and success). */
export function FadeIn({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div className={className} initial={{ opacity: 0, y: reduce ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}>
      {children}
    </motion.div>
  );
}

/** Back / Continue row. Sticks to the bottom of the screen on phones so the main action is always reachable. */
export function StepActions({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-4 mt-8 flex items-center justify-between gap-3 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 sm:backdrop-blur-none">
      {children}
    </div>
  );
}

/* ---------------- Choice chips (radio group) ---------------- */

export function ChoiceChips<T extends string | number>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; hint?: string }[];
  className?: string;
}) {
  const id = useId();
  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend id={id} className="mb-2 text-[13px] font-medium text-secondary-foreground">
        {label}
      </legend>
      <div role="radiogroup" aria-labelledby={id} className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={String(o.value)}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 py-1.5 text-left text-[13px] font-medium transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97]",
                on ? "border-primary bg-primary-soft text-primary" : "border-border-strong bg-card text-secondary-foreground hover:border-primary/50 hover:text-foreground",
              )}
            >
              {on && <Check className="size-3.5 shrink-0" aria-hidden />}
              <span>
                {o.label}
                {o.hint && <span className={cn("block text-xs font-normal", on ? "text-primary/80" : "text-muted-foreground")}>{o.hint}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/* ---------------- Password field ---------------- */

const control =
  "w-full rounded-md border border-border-strong bg-card px-3 text-sm text-foreground placeholder:text-faint transition-colors focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring/30 aria-[invalid=true]:border-danger";

export const PasswordInput = forwardRef<HTMLInputElement, ComponentProps<"input">>(function PasswordInput({ className, ...rest }, ref) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input ref={ref} type={show ? "text" : "password"} className={cn(control, "h-11 pr-11", className)} {...rest} />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground"
        aria-label={show ? "Hide password" : "Show password"}
        aria-pressed={show}
      >
        {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </div>
  );
});

/** Rough strength for a helpful hint; the server only requires 8+ characters. */
export function passwordStrength(pw: string): { score: 0 | 1 | 2 | 3; label: string } {
  if (pw.length < 8) return { score: 0, label: pw ? `${8 - pw.length} more ${8 - pw.length === 1 ? "character" : "characters"}` : "At least 8 characters" };
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (pw.length >= 12 && kinds >= 3) return { score: 3, label: "Strong password" };
  if (kinds >= 2) return { score: 2, label: "Good. Longer is stronger" };
  return { score: 1, label: "Okay. Add numbers or symbols" };
}

export function StrengthMeter({ password }: { password: string }) {
  const s = passwordStrength(password);
  const tone = s.score === 3 ? "bg-success" : s.score === 2 ? "bg-primary" : s.score === 1 ? "bg-warning" : "bg-border-strong";
  return (
    <div className="mt-1.5" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3].map((i) => (
          <span key={i} className={cn("h-1 flex-1 rounded-full transition-colors duration-200", s.score >= i ? tone : "bg-muted-2")} />
        ))}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{s.label}</p>
    </div>
  );
}

/* ---------------- Number stepper ---------------- */

export function NumberStepper({ label, value, onChange, min, max, id, suffix }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; id: string; suffix?: string }) {
  const clamp = (n: number) => Math.max(min, Math.min(max, Number.isFinite(n) ? n : min));
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-secondary-foreground">
        {label}
      </label>
      <div className="flex h-10 items-stretch overflow-hidden rounded-md border border-border-strong bg-card focus-within:border-ring">
        <button type="button" onClick={() => onChange(clamp(value - 1))} disabled={value <= min} className="flex w-9 shrink-0 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40" aria-label={`Fewer ${label.toLowerCase()}`}>
          <Minus className="size-3.5" aria-hidden />
        </button>
        <input
          id={id}
          inputMode="numeric"
          value={value}
          onChange={(e) => onChange(clamp(Number(e.target.value.replace(/\D/g, "")) || 0))}
          className="w-full min-w-0 bg-transparent text-center text-sm font-medium tnum outline-none"
        />
        {suffix && <span className="flex items-center pr-1 text-xs text-muted-foreground">{suffix}</span>}
        <button type="button" onClick={() => onChange(clamp(value + 1))} disabled={value >= max} className="flex w-9 shrink-0 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40" aria-label={`More ${label.toLowerCase()}`}>
          <Plus className="size-3.5" aria-hidden />
        </button>
      </div>
    </div>
  );
}

/* ---------------- Success panel ---------------- */

export function SuccessMark() {
  const reduce = useReducedMotion();
  return (
    <motion.span
      initial={{ scale: reduce ? 1 : 0.6, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 380, damping: 22 }}
      className="flex size-14 items-center justify-center rounded-full bg-success-soft text-success"
    >
      <Check className="size-7" strokeWidth={2.5} aria-hidden />
    </motion.span>
  );
}
