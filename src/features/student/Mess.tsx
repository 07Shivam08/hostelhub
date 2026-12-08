import { Coffee, Cookie, Moon, Pencil, PiggyBank, Star, Sun, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useDb, useStudentForUser } from "@/lib/store";
import { dailyMessRate, typicalDaysAway } from "@/lib/rules";
import { cn, fmtDate, money, todayKey } from "@/lib/format";
import type { Meal } from "@/lib/types";
import { Button, Card, CardBody, CardHeader, Input, Kv, PageHeader } from "@/components/ui";
import { IconChip, type ChipTone } from "./kit";

const MEALS: { key: Meal; label: string; icon: LucideIcon; tone: ChipTone }[] = [
  { key: "breakfast", label: "Breakfast", icon: Coffee, tone: "warn" },
  { key: "lunch", label: "Lunch", icon: Sun, tone: "good" },
  { key: "snacks", label: "Snacks", icon: Cookie, tone: "ai" },
  { key: "dinner", label: "Dinner", icon: Moon, tone: "primary" },
];
const WORDS = ["", "Poor", "Okay", "Good", "Great", "Loved it"];

export function StudentMess() {
  const student = useStudentForUser();
  const settings = useDb((s) => s.db.settings);
  const ledger = useDb((s) => s.db.ledger);
  const leaves = useDb((s) => s.db.leaves);
  const weekday = new Date().toLocaleDateString("en-IN", { weekday: "long" });
  const date = todayKey();

  const rebates = useMemo(() => ledger.filter((l) => l.studentId === student?.id && l.note.startsWith("Mess rebate")), [ledger, student?.id]);
  const awayDays = useMemo(() => (student ? typicalDaysAway(leaves, student.id, Date.now()) : 0), [leaves, student]);
  if (!student) return null;
  const rate = dailyMessRate(settings);

  return (
    <div className="page-enter flex flex-col gap-5">
      <PageHeader title="Mess" description="Rate today's meals and see how mess rebates work. The weekly menu is on the mess notice board." />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title={`Today · ${weekday}`} description="Rate each meal after you eat. The mess committee sees a weekly summary, never your name." />
          <CardBody className="flex flex-col gap-2 pt-3">
            {MEALS.map((m) => <MealRow key={m.key} meal={m} studentId={student.id} date={date} />)}
          </CardBody>
        </Card>

        <Card className="h-fit">
          <CardHeader title="Mess rebate" description="No forms. It comes from your gate scans." action={<IconChip icon={PiggyBank} tone="good" size="sm" />} />
          <CardBody>
            <div className="mb-4 rounded-xl bg-success-soft px-4 py-3">
              <p className="text-xs font-medium text-success">Back for each day away</p>
              <p className="text-[26px] leading-tight font-bold text-success tnum">{money(rate)}</p>
            </div>
            <p className="text-sm">Away for <span className="font-semibold">{settings.rebateMinDays} or more days</span> in a row on approved leave and you get <span className="font-semibold tnum">{money(rate)}</span> back for each day. It's added as credit to your next bill.</p>
            <div className="mt-3 divide-y divide-border border-t border-border">
              <Kv k="Monthly mess charge" v={money(settings.messMonthly)} />
              <Kv k="Rebate per day" v={money(rate)} />
              <Kv k="You're usually away" v={`${awayDays} ${awayDays === 1 ? "day" : "days"} a month`} />
              <Kv k="Rebates this term" v={money(rebatesTotal(rebates.map((r) => r.note)))} />
            </div>
            {rebates.length > 0 && (
              <ul className="mt-3 flex flex-col gap-1 text-[13px] text-muted-foreground">
                {rebates.slice(0, 4).map((r) => <li key={r.id}>{fmtDate(r.at)} · {r.note.replace(/^Mess rebate:\s*/, "")}</li>)}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

    </div>
  );
}

/** Sums "₹1,234" amounts written into rebate ledger notes. */
function rebatesTotal(notes: string[]) {
  return notes.reduce((sum, n) => {
    const m = n.match(/₹([\d,]+(?:\.\d+)?)/);
    return sum + (m ? Math.round(parseFloat(m[1].replace(/,/g, "")) * 100) : 0);
  }, 0);
}

function MealRow({ meal, studentId, date }: { meal: (typeof MEALS)[number]; studentId: string; date: string }) {
  const ratings = useDb((s) => s.db.ratings);
  const rateMeal = useDb((s) => s.rateMeal);
  const mine = useMemo(() => ratings.find((r) => r.studentId === studentId && r.date === date && r.meal === meal.key), [ratings, studentId, date, meal.key]);
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(mine?.rating ?? 0);
  const [comment, setComment] = useState(mine?.comment ?? "");
  const showForm = !mine || editing;

  const save = () => {
    if (!rating) return toast.error("Pick a rating first.");
    rateMeal(studentId, date, meal.key, rating, comment.trim() || undefined);
    setEditing(false);
    toast.success("Thanks, feedback saved");
  };

  const [hover, setHover] = useState(0);
  const shown = hover || rating;
  return (
    <div className={cn("rounded-xl border px-4 py-3.5 transition-colors", mine && !editing ? "border-border bg-background/60" : "border-border")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <IconChip icon={meal.icon} tone={meal.tone} size="sm" />
          <p className="font-semibold">{meal.label}</p>
        </div>
        {mine && !editing && (
          <div className="flex items-center gap-3">
            <span className="flex" aria-label={`You rated ${mine.rating} out of 5`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} className={cn("size-4", n <= mine.rating ? "fill-warning text-warning" : "text-border-strong")} aria-hidden />
              ))}
            </span>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline"
              onClick={() => {
                setRating(mine.rating);
                setComment(mine.comment ?? "");
                setEditing(true);
              }}
            >
              <Pencil className="size-3.5" aria-hidden /> Edit
            </button>
          </div>
        )}
      </div>
      {showForm && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="flex" role="radiogroup" aria-label={`Rate ${meal.label.toLowerCase()}`} onMouseLeave={() => setHover(0)}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} out of 5`}
                  onClick={() => setRating(n)}
                  onMouseEnter={() => setHover(n)}
                  className="rounded-md p-1 transition-transform duration-150 hover:scale-115 active:scale-95 motion-reduce:transform-none"
                >
                  <Star className={cn("size-6 transition-colors", n <= shown ? "fill-warning text-warning" : "text-border-strong")} aria-hidden />
                </button>
              ))}
            </div>
            <span className="w-16 text-[13px] font-medium text-muted-foreground">{WORDS[shown]}</span>
          </div>
          <Input aria-label={`Comment on ${meal.label.toLowerCase()}`} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Optional: what was good or bad?" className="h-9 min-w-0 flex-1 basis-48" />
          <Button size="sm" onClick={save} disabled={!rating}>
            Save
          </Button>
        </div>
      )}
    </div>
  );
}
