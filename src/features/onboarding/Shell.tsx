// Layout for the whole post-sign-up flow: an ink step rail on the left (same brand panel as sign-in),
// the current step on a clean surface on the right, and Back / Continue pinned to the bottom.
import { Check, LogOut } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/format";

export interface RailStep {
  title: string;
  hint?: string;
}

export function OnboardingShell({
  steps,
  current,
  eyebrow,
  title,
  description,
  footer,
  children,
  wide,
}: {
  steps: RailStep[];
  /** Index of the current step; steps.length means everything is done. */
  current: number;
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  const account = useAuth((s) => s.account);
  const signOut = useAuth((s) => s.signOut);
  const pct = Math.round((Math.min(current, steps.length) / steps.length) * 100);
  // The page behind (and the scrollbar gutter) matches the white content surface while setup is open.
  useEffect(() => {
    const html = document.documentElement;
    const prev = html.style.background;
    html.style.background = "var(--card)";
    return () => {
      html.style.background = prev;
    };
  }, []);

  return (
    <div className="flex min-h-dvh bg-card lg:grid lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)]">
      {/* Step rail (desktop) */}
      <aside className="relative hidden overflow-hidden bg-primary text-primary-foreground lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:px-9 lg:py-10" aria-label="Setup steps">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.06]" style={{ backgroundImage: "linear-gradient(currentColor 1px, transparent 1px), linear-gradient(90deg, currentColor 1px, transparent 1px)", backgroundSize: "32px 32px" }} />
        <div className="relative flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary-foreground/12 text-base font-semibold ring-1 ring-primary-foreground/20">H</span>
          <span className="text-lg font-semibold">HostelHub</span>
        </div>

        <ol className="relative mt-14 flex flex-col">
          {steps.map((s, i) => {
            const done = i < current;
            const active = i === current;
            return (
              <li key={s.title} className="relative flex gap-4 pb-7 last:pb-0">
                {i < steps.length - 1 && <span aria-hidden className={cn("absolute top-8 left-[15px] h-[calc(100%-32px)] w-px", done ? "bg-primary-foreground/60" : "bg-primary-foreground/18")} />}
                <span
                  className={cn(
                    "relative flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold tnum transition-colors duration-300",
                    done && "bg-primary-foreground text-primary",
                    active && "bg-primary-foreground/15 text-primary-foreground ring-2 ring-primary-foreground",
                    !done && !active && "text-primary-foreground/55 ring-1 ring-primary-foreground/25",
                  )}
                  aria-hidden
                >
                  {done ? <Check className="size-4" strokeWidth={3} /> : i + 1}
                </span>
                <span className="min-w-0 pt-1">
                  <span className={cn("block text-[15px] leading-tight font-medium", !done && !active && "text-primary-foreground/60")}>
                    {s.title}
                    <span className="sr-only">{done ? " (done)" : active ? " (current step)" : ""}</span>
                  </span>
                  {s.hint && <span className={cn("mt-1 block text-[13px] leading-snug", active ? "text-primary-foreground/75" : "text-primary-foreground/45")}>{s.hint}</span>}
                </span>
              </li>
            );
          })}
        </ol>

        <div className="relative mt-auto border-t border-primary-foreground/15 pt-5 text-[13px]">
          <p className="text-primary-foreground/60">Signed in as</p>
          <p className="truncate font-medium" title={account?.email}>
            {account?.email}
          </p>
          <button onClick={() => void signOut()} className="mt-3 inline-flex items-center gap-1.5 text-primary-foreground/70 hover:text-primary-foreground">
            <LogOut className="size-3.5" aria-hidden /> Sign out
          </button>
        </div>
      </aside>

      {/* Content */}
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        {/* Mobile top bar with progress */}
        <header className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur lg:hidden">
          <div className="flex h-14 items-center justify-between px-4">
            <div className="flex items-center gap-2">
              <img src="/favicon.svg" alt="" className="size-7" />
              <span className="font-semibold">HostelHub</span>
            </div>
            <button onClick={() => void signOut()} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] text-muted-foreground hover:bg-muted">
              <LogOut className="size-3.5" aria-hidden /> Sign out
            </button>
          </div>
          <div className="h-1 bg-muted-2" aria-hidden>
            <div className="h-full bg-primary transition-[width] duration-500 ease-[var(--ease-out)]" style={{ width: `${pct}%` }} />
          </div>
        </header>

        <main className="flex flex-1 flex-col">
          <div className={cn("mx-auto w-full flex-1 px-5 pt-8 pb-10 sm:px-8 lg:mx-0 lg:px-16 lg:pt-20 xl:px-24", wide ? "max-w-[760px] lg:max-w-[856px] xl:max-w-[952px]" : "max-w-[600px] lg:max-w-[728px] xl:max-w-[792px]")}>
            {eyebrow && <p className="mb-2 text-[13px] font-medium text-primary tnum">{eyebrow}</p>}
            <h1 className="text-[28px] leading-[1.15] font-semibold tracking-[-0.02em] text-balance sm:text-[32px]">{title}</h1>
            {description && <p className="mt-2.5 max-w-[58ch] text-[15px] text-muted-foreground text-pretty">{description}</p>}
            <div className="mt-9">{children}</div>
          </div>
          {footer && (
            <div className="sticky bottom-0 z-10 border-t border-border bg-card/95 backdrop-blur">
              <div className={cn("mx-auto flex w-full items-center justify-between gap-3 px-5 py-3.5 sm:px-8 lg:mx-0 lg:px-16 xl:px-24", wide ? "max-w-[760px] lg:max-w-[856px] xl:max-w-[952px]" : "max-w-[600px] lg:max-w-[728px] xl:max-w-[792px]")}>{footer}</div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

/** Aligned settings row: question on the left, answer on the right. Stacks on phones. */
export function Row({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor?: string }) {
  const Label = htmlFor ? "label" : "p";
  return (
    <div className="grid gap-3 border-b border-border py-5 first:pt-0 last:border-0 last:pb-0 sm:grid-cols-[190px_minmax(0,1fr)] sm:gap-6">
      <div>
        <Label {...(htmlFor ? { htmlFor } : {})} className="block text-sm font-medium">
          {label}
        </Label>
        {hint && <p className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Segmented single choice that fills its row evenly. */
export function Segments<T extends string | number>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; sub?: string }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-muted p-1">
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
              "min-h-10 rounded-md px-2 py-1.5 text-center text-[13px] font-medium transition-[background-color,color,box-shadow] duration-150",
              on ? "bg-card text-foreground shadow-[0_1px_2px_oklch(0.21_0.03_265/0.12),0_0_0_1px_oklch(0.21_0.03_265/0.06)]" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="block leading-tight">{o.label}</span>
            {o.sub && <span className={cn("mt-0.5 block text-[11px] leading-tight font-normal", on ? "text-muted-foreground" : "text-faint")}>{o.sub}</span>}
          </button>
        );
      })}
    </div>
  );
}
