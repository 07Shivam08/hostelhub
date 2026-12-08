import { ArrowDownUp, Banknote, CircleCheck, Clock, FileText, IndianRupee, PiggyBank, Receipt, RotateCcw, SearchX, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useDb } from "@/lib/store";
import { DAY, invoiceState, invoiceTotal } from "@/lib/rules";
import { fmtDate, fmtDayTime, money, moneyShort, plural, relTime } from "@/lib/format";
import { InvoiceBadge, PaymentBadge } from "@/components/status";
import { Badge, Button, Card, CardBody, CardHeader, Dialog, Empty, Field, Input, PageHeader, Select, TabPanel, Tabs, Textarea, useNow } from "@/components/ui";
import type { Invoice, Payment, PaymentStatus } from "@/lib/types";
import { IconChip, PAGE_CLS, StatTile } from "@/features/warden/bits";

function periodOf(t: number) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function nextPeriod(t: number) {
  const d = new Date(t);
  return periodOf(new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime());
}

export function ManagerMoney() {
  const now = useNow(10_000);
  const invoices = useDb((s) => s.db.invoices);
  const payments = useDb((s) => s.db.payments);
  const students = useDb((s) => s.db.students);
  const beds = useDb((s) => s.db.beds);
  const rooms = useDb((s) => s.db.rooms);
  const generateInvoices = useDb((s) => s.generateInvoices);
  const refundCredit = useDb((s) => s.refundCredit);

  const [tab, setTab] = useState("outstanding");
  const [month, setMonth] = useState(() => nextPeriod(Date.now()));
  const [cashFor, setCashFor] = useState<Invoice | null>(null);
  const [refundFor, setRefundFor] = useState<string | null>(null);
  const [refundRef, setRefundRef] = useState("");
  const [rejecting, setRejecting] = useState<Payment | null>(null);
  const verifyPayment = useDb((s) => s.verifyPayment);

  const studentName = (id: string) => students.find((s) => s.id === id)?.name ?? "Student";
  const roomOf = (sid: string) => {
    const bed = beds.find((b) => b.studentId === sid && b.status === "occupied");
    return bed ? rooms.find((r) => r.id === bed.roomId)?.number ?? "–" : "No bed";
  };

  const period = periodOf(now);
  const kpi = useMemo(() => {
    const cur = invoices.filter((i) => i.period === period);
    const billed = cur.reduce((s, i) => s + invoiceTotal(i), 0);
    const collected = cur.reduce((s, i) => s + Math.min(invoiceTotal(i), invoiceState(i, payments, now).paid), 0);
    const outstanding = invoices.reduce((s, i) => s + invoiceState(i, payments, now).due, 0);
    const credits = students.reduce((s, x) => s + x.credit, 0);
    const verifying = payments.filter((p) => p.status === "verifying").length;
    return { billed, collected, outstanding, credits, verifying };
  }, [invoices, payments, students, period, now]);

  const outstanding = useMemo(
    () =>
      invoices
        .map((inv) => ({ inv, st: invoiceState(inv, payments, now) }))
        .filter((x) => x.st.due > 0)
        .sort((a, b) => a.inv.dueAt - b.inv.dueAt),
    [invoices, payments, now],
  );
  const verifying = useMemo(() => payments.filter((p) => p.status === "verifying").sort((a, b) => a.createdAt - b.createdAt), [payments]);
  const credits = useMemo(() => students.filter((s) => s.credit > 0).sort((a, b) => b.credit - a.credit), [students]);

  const [methodF, setMethodF] = useState("all");
  const [statusF, setStatusF] = useState("all");
  const [newestFirst, setNewestFirst] = useState(true);
  const allPayments = useMemo(
    () =>
      payments
        .filter((p) => (methodF === "all" || p.method === methodF) && (statusF === "all" || p.status === statusF))
        .sort((a, b) => (newestFirst ? b.createdAt - a.createdAt : a.createdAt - b.createdAt)),
    [payments, methodF, statusF, newestFirst],
  );
  const [page, setPage] = useState(0);
  const PAGE = 50;
  const pageRows = allPayments.slice(page * PAGE, page * PAGE + PAGE);

  const generate = () => {
    const r = generateInvoices(month);
    if (r.ok) toast.success(`${plural(r.count, "bill")} created for ${month}`);
    else toast.error(r.error);
  };

  const collectedPct = kpi.billed ? Math.round((kpi.collected / kpi.billed) * 100) : 0;

  return (
    <div className={PAGE_CLS}>
      <PageHeader title="Money" description="Bills, collections, UPI payments to confirm, and student credit." />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          icon={<IndianRupee aria-hidden />}
          tone="good"
          label="Collected this month"
          value={moneyShort(kpi.collected)}
          lead
          hint={
            <span className="flex flex-col gap-2">
              <span className="block h-1.5 overflow-hidden rounded-full bg-muted-2">
                <span className="block h-full rounded-full bg-success transition-[width] duration-700" style={{ width: `${collectedPct}%` }} />
              </span>
              <span className="tnum">{kpi.billed ? `${collectedPct}% of ${moneyShort(kpi.billed)} billed` : "Nothing billed yet"}</span>
            </span>
          }
        />
        <StatTile icon={<Receipt aria-hidden />} tone={kpi.outstanding ? "warn" : "primary"} label="Outstanding, all months" value={moneyShort(kpi.outstanding)} hint={plural(outstanding.length, "bill")} />
        <StatTile icon={<PiggyBank aria-hidden />} tone="ai" label="Credit held for students" value={moneyShort(kpi.credits)} hint={plural(credits.length, "student")} />
        <StatTile icon={<Clock aria-hidden />} tone={kpi.verifying ? "warn" : "primary"} label="UPI payments to confirm" value={kpi.verifying} hint={kpi.verifying ? "Check the UTRs below" : "All confirmed"} hintTone={kpi.verifying ? "warn" : undefined} />
      </div>

      <Card>
        <CardHeader
          title={<>Payments to confirm {verifying.length > 0 && <Badge tone="warn">{verifying.length}</Badge>}</>}
          description="Students paid your UPI ID and entered the 12-digit UTR. Find each UTR in your bank statement or UPI business app, then confirm it. Until you confirm, the student sees the payment as being checked."
        />
        {verifying.length === 0 ? (
          <div className="mx-5 mt-4 mb-5 flex items-center gap-3 rounded-xl bg-success-soft px-4 py-3.5 text-sm">
            <CircleCheck className="size-5 shrink-0 text-success" aria-hidden />
            <span>
              <span className="font-semibold">Nothing to confirm.</span> <span className="text-secondary-foreground">New UPI payments appear here as soon as a student submits them.</span>
            </span>
          </div>
        ) : (
          <ul className="mt-4 border-t border-border">
                {verifying.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-4 border-b border-border px-5 py-4 transition-colors last:border-0 hover:bg-muted/40">
                    <IconChip tone="warn">
                      <Wallet aria-hidden />
                    </IconChip>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">
                        {studentName(p.studentId)} <span className="font-normal text-muted-foreground">· {roomOf(p.studentId)}</span>
                      </span>
                      <span className="mt-0.5 block text-[13px] text-muted-foreground">
                        {invoices.find((i) => i.id === p.invoiceId)?.number ?? "–"} · UTR <span className="font-mono font-semibold tracking-wide text-foreground tnum">{p.gatewayRef}</span> · <span title={fmtDayTime(p.createdAt)}>{relTime(p.createdAt, now)}</span>
                      </span>
                    </span>
                    <span className="text-[17px] font-semibold tnum">{money(p.amount)}</span>
                      <span className="flex justify-end gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setRejecting(p)}>
                          <SearchX className="size-4" aria-hidden /> Not found
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            const r = verifyPayment(p.id, true);
                            if (r.ok) toast.success(`${money(p.amount)} from ${studentName(p.studentId)} confirmed`);
                            else toast.error(r.error);
                          }}
                        >
                          <CircleCheck className="size-4" aria-hidden /> Confirm
                        </Button>
                      </span>
                  </li>
                ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Generate monthly bills" description="One bill per student with a bed: rent and mess, minus any credit and mess rebates they've earned. Students who already have a bill for that month are skipped." />
        <CardBody className="flex flex-wrap items-end gap-3">
          <Field label="Month" htmlFor="gen-month" className="w-48">
            <Input id="gen-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </Field>
          <Button onClick={generate}>
            <FileText className="size-4" aria-hidden /> Generate bills
          </Button>
        </CardBody>
      </Card>

      <Tabs
        value={tab}
        onValueChange={setTab}
        tabs={[
          { value: "outstanding", label: <>Outstanding <Badge>{outstanding.length}</Badge></> },
          { value: "credits", label: <>Credits <Badge>{credits.length}</Badge></> },
          { value: "all", label: "All payments" },
        ]}
      >
        <TabPanel value="outstanding">
          <Card>
            {outstanding.length === 0 ? (
              <Empty title="Everyone is paid up">No bills have money due.</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/50 text-left text-[13px] text-muted-foreground">
                      <th scope="col" className="px-4 py-2.5 font-medium">Student</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Room</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Bill</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Due</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Days late</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                      <th scope="col" className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {outstanding.map(({ inv, st }) => {
                      const late = now > inv.dueAt ? Math.floor((now - inv.dueAt) / DAY) : 0;
                      return (
                        <tr key={inv.id} className="h-11 border-b border-border last:border-0 hover:bg-muted/50">
                          <td className="px-4 font-medium">{studentName(inv.studentId)}</td>
                          <td className="px-3">{roomOf(inv.studentId)}</td>
                          <td className="px-3 text-muted-foreground">{inv.number}</td>
                          <td className="px-3 text-right font-medium tnum">{money(st.due)}</td>
                          <td className="px-3 text-right tnum">{late > 0 ? <span className="text-danger">{late}</span> : <span className="text-muted-foreground">Due {fmtDate(inv.dueAt)}</span>}</td>
                          <td className="px-3">
                            <InvoiceBadge status={st.status as "paid" | "verifying" | "part_paid" | "overdue" | "open"} />
                          </td>
                          <td className="px-4 text-right">
                            <Button size="sm" variant="secondary" onClick={() => setCashFor(inv)}>
                              <Banknote className="size-4" aria-hidden /> Record cash
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </TabPanel>

        <TabPanel value="credits">
          <Card>
            {credits.length === 0 ? (
              <Empty title="No credit held">Overpayments and mess rebates show up here until they're used on a bill or refunded.</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/50 text-left text-[13px] text-muted-foreground">
                      <th scope="col" className="px-4 py-2.5 font-medium">Student</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Room</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Credit</th>
                      <th scope="col" className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {credits.map((s) => (
                      <tr key={s.id} className="h-11 border-b border-border last:border-0">
                        <td className="px-4 font-medium">{s.name}</td>
                        <td className="px-3">{roomOf(s.id)}</td>
                        <td className="px-3 text-right font-medium tnum">{money(s.credit)}</td>
                        <td className="px-4 text-right">
                          <Button size="sm" variant="secondary" onClick={() => setRefundFor(s.id)}>
                            <RotateCcw className="size-4" aria-hidden /> Refund
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Credit not refunded is applied automatically to the student's next bill.</p>
          </Card>
        </TabPanel>

        <TabPanel value="all">
          <Card>
            <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
              <Field label="Method" htmlFor="pm-method" className="w-32">
                <Select id="pm-method" value={methodF} onChange={(e) => { setMethodF(e.target.value); setPage(0); }}>
                  <option value="all">All</option>
                  <option value="upi">UPI</option>
                  <option value="cash">Cash</option>
                </Select>
              </Field>
              <Field label="Status" htmlFor="pm-status" className="w-40">
                <Select id="pm-status" value={statusF} onChange={(e) => { setStatusF(e.target.value); setPage(0); }}>
                  <option value="all">All</option>
                  {(["captured", "verifying", "failed", "refunded"] as PaymentStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {s === "captured" ? "Paid" : s[0].toUpperCase() + s.slice(1)}
                    </option>
                  ))}
                </Select>
              </Field>
              <p className="ml-auto text-[13px] text-muted-foreground tnum">{plural(allPayments.length, "payment")}</p>
            </div>
            {allPayments.length === 0 ? (
              <Empty title="No payments match" action={<Button size="sm" variant="secondary" onClick={() => { setMethodF("all"); setStatusF("all"); }}>Clear filters</Button>} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/50 text-left text-[13px] text-muted-foreground">
                      <th scope="col" className="px-4 py-2.5 font-medium" aria-sort={newestFirst ? "descending" : "ascending"}>
                        <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setNewestFirst((v) => !v)}>
                          Date <ArrowDownUp className="size-3.5" aria-hidden />
                        </button>
                      </th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Student</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Method</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Reference</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Amount</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((p) => (
                      <tr key={p.id} className="h-11 border-b border-border last:border-0">
                        <td className="px-4 text-muted-foreground tnum">{fmtDayTime(p.createdAt)}</td>
                        <td className="px-3 font-medium">{studentName(p.studentId)}</td>
                        <td className="px-3">{p.method.toUpperCase()}</td>
                        <td className="max-w-40 truncate px-3 text-muted-foreground" title={p.gatewayRef}>{p.gatewayRef}</td>
                        <td className="px-3 text-right font-medium tnum">{money(p.amount)}</td>
                        <td className="px-4"><PaymentBadge status={p.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {allPayments.length > PAGE && (
              <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-[13px]">
                <span className="text-muted-foreground tnum">
                  {page * PAGE + 1}–{Math.min(allPayments.length, (page + 1) * PAGE)} of {allPayments.length}
                </span>
                <span className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
                  <Button size="sm" variant="secondary" disabled={(page + 1) * PAGE >= allPayments.length} onClick={() => setPage((p) => p + 1)}>Next</Button>
                </span>
              </div>
            )}
          </Card>
        </TabPanel>
      </Tabs>

      <CashDialog invoice={cashFor} onClose={() => setCashFor(null)} studentName={cashFor ? studentName(cashFor.studentId) : ""} due={cashFor ? invoiceState(cashFor, payments, now).due : 0} />

      <Dialog
        open={refundFor !== null}
        onOpenChange={(o) => !o && setRefundFor(null)}
        title="Record a refund"
        description={refundFor ? `Send ${money(students.find((s) => s.id === refundFor)?.credit ?? 0)} to ${studentName(refundFor)} by UPI or bank transfer first, then record it here. Their credit goes to ₹0. This can't be undone.` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => { setRefundFor(null); setRefundRef(""); }}>Keep as credit</Button>
            <Button
              variant="danger"
              onClick={() => {
                const r = refundCredit(refundFor!, refundRef.trim() || undefined);
                if (r.ok) toast.success("Refund recorded");
                else toast.error(r.error);
                setRefundFor(null);
                setRefundRef("");
              }}
            >
              Record refund
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="UPI or bank reference (optional)" htmlFor="refund-ref" hint="Shown to the student and kept in their ledger.">
            <Input id="refund-ref" value={refundRef} onChange={(e) => setRefundRef(e.target.value)} placeholder="UTR or transaction ID" autoComplete="off" />
          </Field>
          <p className="text-sm text-muted-foreground">If you keep it, the credit is taken off the student's next bill automatically.</p>
        </div>
      </Dialog>

      <RejectDialog
        payment={rejecting}
        studentName={rejecting ? studentName(rejecting.studentId) : ""}
        onClose={() => setRejecting(null)}
        onSubmit={(reason) => {
          const r = verifyPayment(rejecting!.id, false, reason);
          if (r.ok) toast.success("Student told the payment wasn't found");
          else toast.error(r.error);
          setRejecting(null);
        }}
      />
    </div>
  );
}

function RejectDialog({ payment, studentName, onClose, onSubmit }: { payment: Payment | null; studentName: string; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setReason("");
    setError(null);
    onClose();
  };
  return (
    <Dialog
      open={payment !== null}
      onOpenChange={(o) => !o && close()}
      title="Payment not found"
      description={payment ? `${studentName} · UTR ${payment.gatewayRef} · ${money(payment.amount)}` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={close}>Cancel</Button>
          <Button
            variant="danger"
            onClick={() => {
              if (!reason.trim()) return setError("Tell the student what's wrong so they can fix it.");
              onSubmit(reason.trim());
              setReason("");
              setError(null);
            }}
          >
            Mark as not found
          </Button>
        </>
      }
    >
      <Field label="Reason the student sees" htmlFor="rej-reason" error={error ?? undefined} hint="The bill goes back to unpaid. They can pay again or bring the UPI receipt to the office.">
        <Textarea id="rej-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="No payment with this UTR reached our account. Check the number in your UPI app." className="min-h-20" />
      </Field>
    </Dialog>
  );
}

function CashDialog({ invoice, onClose, studentName, due }: { invoice: Invoice | null; onClose: () => void; studentName: string; due: number }) {
  const recordCash = useDb((s) => s.recordCash);
  const [amount, setAmount] = useState("");
  const [receipt, setReceipt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const open = invoice !== null;

  const save = () => {
    const paise = Math.round(Number(amount || due / 100) * 100);
    if (!Number.isFinite(paise) || paise <= 0) return setError("Enter an amount above ₹0.");
    const r = recordCash(invoice!.id, paise, receipt);
    if (!r.ok) return setError(r.error);
    toast.success(`Recorded ${money(paise)} cash`);
    setAmount("");
    setReceipt("");
    setError(null);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setError(null);
          onClose();
        }
      }}
      title="Record a cash payment"
      description={invoice ? `${studentName} · ${invoice.number} · ${money(due)} due` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Record payment</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount received (₹)" htmlFor="cash-amt" hint={`Leave blank for the full ${money(due)}`}>
          <Input id="cash-amt" type="number" min={1} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={String(due / 100)} className="tnum" />
        </Field>
        <Field label="Receipt number" htmlFor="cash-rcpt" error={error ?? undefined}>
          <Input id="cash-rcpt" value={receipt} onChange={(e) => setReceipt(e.target.value)} placeholder="R-20431" />
        </Field>
      </div>
    </Dialog>
  );
}
