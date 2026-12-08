// Small visual kit shared by the student pages: gradient hero panel, coloured icon chips,
// action tiles, compact empty states and list rows. Colours come only from the design tokens.
import { ChevronRight, type LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/format";

export type ChipTone = "primary" | "ai" | "good" | "warn" | "bad" | "neutral";

const chipTones: Record<ChipTone, string> = {
  primary: "bg-primary-soft text-primary",
  ai: "bg-ai-soft text-ai",
  good: "bg-success-soft text-success",
  warn: "bg-warning-soft text-warning",
  bad: "bg-danger-soft text-danger",
  neutral: "bg-muted text-secondary-foreground",
};

/** Rounded square with an icon on a soft tinted background. */
export function IconChip({ icon: Icon, tone = "primary", size = "md", className }: { icon: LucideIcon; tone?: ChipTone; size?: "sm" | "md" | "lg"; className?: string }) {
  const s = size === "sm" ? "size-8 rounded-lg [&>svg]:size-4" : size === "lg" ? "size-12 rounded-2xl [&>svg]:size-6" : "size-10 rounded-xl [&>svg]:size-5";
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center", s, chipTones[tone], className)} aria-hidden>
      <Icon />
    </span>
  );
}

/** Ink/primary gradient panel used for the one thing that matters most on a page. */
export function Hero({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <section
      className={cn(
        "relative isolate overflow-hidden rounded-2xl bg-gradient-to-br from-primary via-[oklch(0.44_0.19_275)] to-[oklch(0.4_0.17_295)] p-6 text-primary-foreground shadow-lift sm:p-7 dark:from-[oklch(0.34_0.12_270)] dark:via-[oklch(0.3_0.11_280)] dark:to-[oklch(0.27_0.1_298)] dark:text-[oklch(0.97_0.01_270)]",
        className,
      )}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 opacity-[0.08]" style={{ backgroundImage: "linear-gradient(currentColor 1px, transparent 1px), linear-gradient(90deg, currentColor 1px, transparent 1px)", backgroundSize: "28px 28px" }} />
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-20 -z-10 size-72 rounded-full bg-[radial-gradient(closest-side,oklch(1_0_0/0.18),transparent)]" />
      {children}
    </section>
  );
}

/** Big tappable tile with a coloured icon chip. Lifts on hover. */
export function ActionTile({ to, icon, label, hint, tone = "primary" }: { to: string; icon: LucideIcon; label: string; hint?: string; tone?: ChipTone }) {
  return (
    <Link
      to={to}
      className="group flex items-center gap-3.5 rounded-xl border border-border bg-card p-4 shadow-card transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-lift active:translate-y-0 motion-reduce:transform-none"
    >
      <IconChip icon={icon} tone={tone} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{hint}</span>}
      </span>
      <ChevronRight className="size-4 shrink-0 text-faint transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-foreground" aria-hidden />
    </Link>
  );
}

/** Compact empty state that sits inside a card without taking over the page. */
export function MiniEmpty({ icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start gap-3.5 px-5 py-5">
      <IconChip icon={icon} tone="neutral" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        {children && <p className="mt-0.5 text-[13px] text-muted-foreground">{children}</p>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  );
}

/** Section heading inside a page (between cards). */
export function SectionTitle({ title, action, className }: { title: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-3 flex items-end justify-between gap-3", className)}>
      <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
      {action}
    </div>
  );
}

/** Row in a list card: icon, title, meta, trailing badge. */
export function ListRow({ icon, tone = "neutral", title, meta, trailing, to, className, ...rest }: { icon: LucideIcon; tone?: ChipTone; title: ReactNode; meta?: ReactNode; trailing?: ReactNode; to?: string } & Omit<ComponentProps<"div">, "title">) {
  const inner = (
    <>
      <IconChip icon={icon} tone={tone} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{title}</span>
        {meta && <span className="mt-0.5 block text-[13px] text-muted-foreground">{meta}</span>}
      </span>
      {trailing && <span className="shrink-0">{trailing}</span>}
    </>
  );
  if (to)
    return (
      <Link to={to} className={cn("flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/60", className)}>
        {inner}
      </Link>
    );
  return (
    <div className={cn("flex items-center gap-3 px-5 py-3.5", className)} {...rest}>
      {inner}
    </div>
  );
}

/** Small stat used inside heroes and summary cards. */
export function Stat({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="text-xs font-medium opacity-75">{label}</p>
      <p className="mt-0.5 truncate text-[17px] font-semibold tnum">{value}</p>
    </div>
  );
}

/** Circular match score (0–100) with the number in the middle. */
export function ScoreRing({ score, tone, size = 44 }: { score: number; tone: "good" | "info" | "warn"; size?: number }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const color = tone === "good" ? "var(--success)" : tone === "info" ? "var(--primary)" : "var(--warning)";
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} role="img" aria-label={`${score}% match`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted-2)" strokeWidth={4} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0, Math.min(100, score)) / 100)} className="transition-[stroke-dashoffset] duration-700 ease-[var(--ease-out)]" />
      </svg>
      <span className="absolute text-[11px] font-bold tnum" style={{ color }}>
        {score}
      </span>
    </span>
  );
}
