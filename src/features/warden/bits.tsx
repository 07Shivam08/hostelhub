// Small presentational pieces shared by the warden and manager pages: KPI tiles, section titles and
// the soft icon chip. They only arrange existing tokens from index.css; no new colours.
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/format";

/** Outer wrapper for a staff page: staggered entrance, even spacing, no double gap under the title. */
export const PAGE_CLS = "page-enter flex flex-col gap-6 [&>:first-child]:mb-0";

export type ChipTone = "primary" | "good" | "warn" | "bad" | "ai" | "neutral";

const chipTone: Record<ChipTone, string> = {
  primary: "bg-primary-soft text-primary",
  good: "bg-success-soft text-success",
  warn: "bg-warning-soft text-warning",
  bad: "bg-danger-soft text-danger",
  ai: "bg-ai-soft text-ai",
  neutral: "bg-muted text-secondary-foreground",
};

export function IconChip({ tone = "primary", children, className }: { tone?: ChipTone; children: ReactNode; className?: string }) {
  return <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl [&>svg]:size-[18px]", chipTone[tone], className)}>{children}</span>;
}

/** KPI tile: icon chip, label, big number, one line of context. Whole tile links to the list behind it. */
export function StatTile({
  icon,
  tone = "primary",
  label,
  value,
  hint,
  hintTone,
  to,
  lead,
}: {
  icon: ReactNode;
  tone?: ChipTone;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  hintTone?: "bad" | "good" | "warn";
  to?: string;
  lead?: boolean;
}) {
  const body = (
    <>
      <span className="flex items-center gap-3">
        <IconChip tone={tone}>{icon}</IconChip>
        <span className="min-w-0 flex-1 text-[13px] font-medium text-muted-foreground">{label}</span>
        {to && <ArrowUpRight className="size-4 shrink-0 text-faint transition-[transform,color] duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" aria-hidden />}
      </span>
      <span className={cn("mt-4 block leading-none font-semibold tracking-[-0.02em] tnum", lead ? "text-[34px]" : "text-[28px]")}>{value}</span>
      {hint && (
        <span className={cn("mt-2 block text-xs", hintTone === "bad" ? "font-medium text-danger" : hintTone === "good" ? "font-medium text-success" : hintTone === "warn" ? "font-medium text-warning" : "text-muted-foreground")}>{hint}</span>
      )}
    </>
  );
  const cls = "group block min-w-0 rounded-xl border border-border bg-card p-5 shadow-card transition-[transform,box-shadow,border-color] duration-200";
  return to ? (
    <Link to={to} className={cn(cls, "hover:-translate-y-0.5 hover:border-border-strong hover:shadow-lift motion-reduce:hover:translate-y-0")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Heading above a group of cards, with an optional link on the right. */
export function SectionTitle({ title, hint, action }: { title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
        {hint && <p className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

/** Small text link used in card headers ("All leave", "Open board"). */
export function HeaderLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[13px] font-semibold text-primary transition-colors hover:bg-primary-soft">
      {children}
    </Link>
  );
}
