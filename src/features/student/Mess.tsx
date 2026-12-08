import { Star } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useDb, useStudentForUser } from "@/lib/store";
import { dailyMessRate, typicalDaysAway } from "@/lib/rules";
import { cn, fmtDate, money, todayKey } from "@/lib/format";
import type { Meal } from "@/lib/types";
import { Button, Card, CardBody, CardHeader, Input, Kv, PageHeader } from "@/components/ui";

const MEALS: { key: Meal; label: string }[] = [
  { key: "breakfast", label: "Breakfast" },
  { key: "lunch", label: "Lunch" },
  { key: "snacks", label: "Snacks" },
  { key: "dinner", label: "Dinner" },
];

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
    <>
      <PageHeader title="Mess" description="Rate today's meals and see how mess rebates work. The weekly menu is on the mess notice board." />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title={`Today · ${weekday}`} description="Rate each meal after you eat. The mess committee sees a weekly summary, never your name." />
          <CardBody className="flex flex-col divide-y divide-border pt-2">
            {MEALS.map((m) => <MealRow key={m.key} meal={m} studentId={student.id} date={date} />)}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Mess rebate" description="No forms. It comes from your gate scans." />
          <CardBody>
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

    </>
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

  return (
    <div className="py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">{meal.label}</p>
        {mine && !editing && (
          <button type="button" className="text-[13px] font-medium text-primary" onClick={() => { setRating(mine.rating); setComment(mine.comment ?? ""); setEditing(true); }}>
            You rated {mine.rating}/5 · edit
          </button>
        )}
      </div>
      {showForm && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="flex" role="radiogroup" aria-label={`Rate ${meal.label.toLowerCase()}`}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} out of 5`} onClick={() => setRating(n)} className="rounded p-1 hover:bg-muted">
                <Star className={cn("size-5", n <= rating ? "fill-warning text-warning" : "text-faint")} aria-hidden />
              </button>
            ))}
          </div>
          <Input aria-label={`Comment on ${meal.label.toLowerCase()}`} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Optional: what was good or bad?" className="h-8 min-w-0 flex-1 basis-48" />
          <Button size="sm" variant="secondary" onClick={save}>Save</Button>
        </div>
      )}
    </div>
  );
}
