import { Loader2, MessageCircleQuestion, Send } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { askHostelHub, type Answer } from "@/lib/ai";
import { useDb, useStudentForUser } from "@/lib/store";
import { bedContext, currentBedOf, invoiceState } from "@/lib/rules";
import { LEAVE_STATUS } from "@/components/status";
import { fmtDate, money } from "@/lib/format";
import { AiChip, Button, Sheet } from "@/components/ui";

const SUGGESTIONS = ["When is the gate curfew?", "How do mess rebates work?", "Is my payment through?", "Can my cousin stay overnight?"];

interface Turn {
  id: number;
  q: string;
  a?: Answer;
}

export function AskButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="group fixed right-5 z-30 inline-flex h-12 items-center gap-2 rounded-full bg-gradient-to-br from-primary to-[oklch(0.5_0.18_295)] px-4 text-sm font-semibold text-primary-foreground shadow-float ring-1 ring-white/15 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-lift active:scale-[0.97] motion-reduce:transform-none"
        style={{ bottom: "calc(5rem + env(safe-area-inset-bottom, 0px))" }}
        aria-label="Ask HostelHub"
      >
        <MessageCircleQuestion className="size-5 transition-transform duration-200 group-hover:rotate-[-8deg]" aria-hidden />
        <span className="hidden sm:inline">Ask HostelHub</span>
      </button>
      <Sheet open={open} onOpenChange={setOpen} title="Ask HostelHub" description="Questions about rules, bills, leave or your requests.">
        <AskPanel />
      </Sheet>
    </>
  );
}

function AskPanel() {
  const student = useStudentForUser();
  const settings = useDb((s) => s.db.settings);
  const beds = useDb((s) => s.db.beds);
  const rooms = useDb((s) => s.db.rooms);
  const blocks = useDb((s) => s.db.blocks);
  const invoices = useDb((s) => s.db.invoices);
  const payments = useDb((s) => s.db.payments);
  const leaves = useDb((s) => s.db.leaves);
  const complaints = useDb((s) => s.db.complaints);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const sid = student?.id ?? "";
  const facts = useMemo(() => {
    if (!student) return [];
    const now = Date.now();
    const out: string[] = [];
    const bed = currentBedOf({ beds }, sid);
    const ctx = bed ? bedContext({ beds, rooms, blocks }, bed.id) : undefined;
    out.push(ctx?.room ? `Room: ${ctx.room.number}, bed ${ctx.bed?.label}, ${ctx.block?.name} block` : "Room: none yet");
    const mine = invoices.filter((i) => i.studentId === sid).sort((a, b) => b.issuedAt - a.issuedAt);
    const latest = mine[0];
    if (latest) {
      const st = invoiceState(latest, payments, now);
      const statusText = { paid: "paid", verifying: "waiting for the office to confirm the UPI payment (usually within 1 working day)", part_paid: "part paid", overdue: "overdue", open: "due" }[st.status];
      out.push(`Payment status: bill ${latest.number} for ${money(st.total)} is ${statusText}${st.due > 0 ? `, ${money(st.due)} left, due ${fmtDate(latest.dueAt)}` : ""}`);
      const failed = payments.find((p) => p.invoiceId === latest.id && p.status === "failed");
      if (failed) out.push(`Payment failed recently: ${money(failed.amount)}. ${failed.note ?? ""}`);
    }
    if (student.credit > 0) out.push(`Credit balance: ${money(student.credit)} (goes on the next bill)`);
    const leave = leaves.filter((l) => l.studentId === sid).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (leave) out.push(`Leave status: latest leave to ${leave.destination} (${fmtDate(leave.from)} to ${fmtDate(leave.to)}) is "${LEAVE_STATUS[leave.status].label}"`);
    const open = complaints.filter((c) => c.studentId === sid && !["closed", "rejected"].includes(c.status));
    out.push(`Complaint status: ${open.length} open${open.length ? ` (${open.map((c) => `${c.code} ${c.title}`).join("; ")})` : ""}`);
    return out;
  }, [student, sid, beds, rooms, blocks, invoices, payments, leaves, complaints]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    const id = Date.now();
    setTurns((t) => [...t, { id, q: question }]);
    setText("");
    setBusy(true);
    try {
      const a = await askHostelHub(question, facts, settings);
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, a } : x)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex-1 overflow-y-auto px-5 py-4" aria-live="polite">
        {turns.length === 0 ? (
          <div>
            <p className="text-sm text-muted-foreground">Try one of these:</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => ask(s)} className="rounded-full border border-border-strong bg-card px-3.5 py-1.5 text-[13px] font-medium transition-[background-color,border-color,transform] duration-150 hover:-translate-y-px hover:border-primary/40 hover:bg-primary-soft hover:text-primary">
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {turns.map((t) => (
              <li key={t.id} className="flex flex-col gap-2">
                <p className="ml-auto max-w-[85%] animate-[rise_220ms_var(--ease-out)] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm text-primary-foreground">{t.q}</p>
                {t.a ? (
                  <div className="max-w-[92%] animate-[rise_260ms_var(--ease-out)] rounded-2xl rounded-bl-md border border-border bg-muted px-3.5 py-3">
                    <div className="mb-1.5">
                      <AiChip source={t.a.source} />
                    </div>
                    <p className="text-sm whitespace-pre-line">{t.a.text}</p>
                    {t.a.cites.length > 0 && (
                      <p className="mt-2 text-xs text-muted-foreground">From the rulebook: {t.a.cites.map((c) => `§${c.id} ${c.title}`).join(", ")}</p>
                    )}
                    {t.a.action && (
                      <Link to={t.a.action.to} className="mt-2 inline-flex h-8 items-center rounded-md border border-border-strong bg-card px-3 text-[13px] font-medium hover:bg-muted">
                        {t.a.action.label}
                      </Link>
                    )}
                  </div>
                ) : (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" aria-hidden /> Thinking…
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        <div ref={endRef} />
      </div>
      <form
        className="border-t border-border px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        <div className="flex gap-2">
          <label htmlFor="ask-input" className="sr-only">Your question</label>
          <input
            id="ask-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Ask anything about the hostel…"
            maxLength={500}
            className="h-10 min-w-0 flex-1 rounded-lg border border-border-strong bg-card px-3 text-sm placeholder:text-faint focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20 focus-visible:outline-none"
          />
          <Button type="submit" size="lg" className="h-10 px-3" disabled={!text.trim() || busy} aria-label="Send">
            <Send className="size-4" aria-hidden />
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Answers come from the hostel rulebook and your own records. It can't approve anything.</p>
      </form>
    </>
  );
}
