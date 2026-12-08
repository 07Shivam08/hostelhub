import { ArrowDownLeft, ArrowUpRight, Building2, Check, Copy, CreditCard, Hourglass, ReceiptText, Smartphone, Wallet } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useDb, useStudentForUser } from "@/lib/store";
import { invoiceState, invoiceTotal, paidAgainst } from "@/lib/rules";
import { cn, fmtDate, fmtDayTime, money, relTime } from "@/lib/format";
import type { Db, Invoice } from "@/lib/types";
import { api } from "@/lib/api";
import { aiStatus, type ServerInfo } from "@/lib/ai";
import { payOnline } from "@/lib/razorpay";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Dialog, Field, Input, Kv, PageHeader, useNow } from "@/components/ui";
import { InvoiceBadge, PaymentBadge } from "@/components/status";
import { IconChip, MiniEmpty } from "./kit";

const periodLabel = (p: string) => {
  const [y, m] = p.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
};

export function StudentPayments() {
  const student = useStudentForUser();
  const invoices = useDb((s) => s.db.invoices);
  const payments = useDb((s) => s.db.payments);
  const ledger = useDb((s) => s.db.ledger);
  const now = useNow(2000);
  const [payFor, setPayFor] = useState<Invoice | null>(null);
  const settings = useDb((s) => s.db.settings);
  const [gateway, setGateway] = useState<ServerInfo["payments"]>(null);
  const [paying, setPaying] = useState(false);
  useEffect(() => {
    void aiStatus().then((i) => {
      setGateway(i.payments ?? null);
      // A payment whose window was closed before it confirmed gets matched here.
      if (i.payments)
        void api<{ recorded: number; db?: Db; version?: number }>("/api/pay/reconcile", { body: {} })
          .then((r) => {
            if (r.recorded && r.db && r.version !== undefined) {
              useDb.getState().adopt(r.db, r.version);
              toast.success("Payment received", { description: "We matched a payment that was still being confirmed." });
            }
          })
          .catch(() => undefined);
    });
  }, []);

  const startOnline = async (invoiceId: string) => {
    setPaying(true);
    try {
      const r = await payOnline(invoiceId);
      if (r.kind === "paid") toast.success("Payment received", { description: "Your receipt is in the payments list below." });
      else if (r.kind === "failed") toast.error("Payment didn't go through", { description: `${r.message} No money was taken; if it was, your bank returns it.` });
      else if (r.kind === "pending") toast(r.message);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPaying(false);
    }
  };

  const myInvoices = useMemo(() => invoices.filter((i) => i.studentId === student?.id).sort((a, b) => b.period.localeCompare(a.period) || b.issuedAt - a.issuedAt), [invoices, student?.id]);
  const myPayments = useMemo(() => payments.filter((p) => p.studentId === student?.id).sort((a, b) => b.createdAt - a.createdAt), [payments, student?.id]);
  const myLedger = useMemo(() => ledger.filter((l) => l.studentId === student?.id).sort((a, b) => b.at - a.at), [ledger, student?.id]);

  if (!student) return null;
  const current = myInvoices.find((i) => invoiceState(i, payments, now).due > 0) ?? myInvoices[0];
  const st = current ? invoiceState(current, payments, now) : null;
  const verifying = current ? myPayments.find((p) => p.invoiceId === current.id && p.status === "verifying") : undefined;
  const lastFailed = current && !verifying ? myPayments.find((p) => p.invoiceId === current.id && p.status === "failed" && now - (p.settledAt ?? p.createdAt) < 14 * 86_400_000) : undefined;
  const canPayUpi = Boolean(settings.upiId);

  return (
    <div className="page-enter flex flex-col gap-5">
      <PageHeader title="Payments" description="Rent and mess bills, receipts and your full account history." />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
        {current && st ? (
          <Card className="overflow-hidden">
            <div className="border-b border-border bg-gradient-to-br from-primary-soft to-transparent px-5 pt-5 pb-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[15px] font-semibold">{periodLabel(current.period)} bill</p>
                  <p className="text-[13px] text-muted-foreground tnum">
                    {current.number} · due {fmtDate(current.dueAt)}
                  </p>
                </div>
                <InvoiceBadge status={st.status} />
              </div>
              <p className="mt-4 text-[13px] font-medium text-muted-foreground">{st.due > 0 ? "Amount due" : "Total"}</p>
              <p className="text-[40px] leading-tight font-bold tracking-[-0.02em] tnum">{money(st.due > 0 ? st.due : st.total)}</p>
            </div>
            <CardBody>
              <div className="divide-y divide-border">
                {current.lines.map((l, i) => <Kv key={i} k={l.label} v={<span className={cn(l.amount < 0 && "text-success")}>{l.amount < 0 ? `−${money(-l.amount)}` : money(l.amount)}</span>} />)}
                {st.paid > 0 && <Kv k="Paid so far" v={`−${money(st.paid)}`} />}
              </div>

              {lastFailed && st.due > 0 && (
                <div className="mt-4">
                  <Alert tone="bad" title="The office couldn't match your last payment">
                    {lastFailed.note ? `${lastFailed.note} ` : ""}Check the UTR in your UPI app and submit it again, or show the UPI receipt at the hostel office.
                  </Alert>
                </div>
              )}

              {verifying ? (
                <div className="mt-4 flex items-start gap-3 rounded-lg bg-warning-soft px-4 py-3" role="status" aria-live="polite">
                  <Hourglass className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                  <div className="text-[13px]">
                    <p className="font-medium text-warning">Confirming with the office</p>
                    <p className="text-foreground/80">
                      You sent {money(verifying.amount)} {relTime(verifying.createdAt, now)} (UTR {verifying.gatewayRef}). The office checks it against the bank statement, usually within 1 working day. Please don't pay again.
                    </p>
                  </div>
                </div>
              ) : st.due > 0 ? (
                gateway || canPayUpi ? (
                  <div className="mt-4 flex flex-col gap-2">
                    {gateway ? (
                      <>
                        <Button size="lg" className="w-full sm:w-fit" loading={paying} onClick={() => void startOnline(current.id)}>
                          <CreditCard className="size-4" aria-hidden />
                          Pay {money(st.due)}
                        </Button>
                        <p className="text-xs text-muted-foreground">UPI, cards, net banking or wallets, through Razorpay. Your receipt appears as soon as the bank confirms.</p>
                        {gateway.test && (
                          <p className="rounded-md bg-muted px-3 py-2 text-xs text-secondary-foreground">
                            Test mode: no real money moves. In the payment window pick UPI and enter <span className="font-medium">success@razorpay</span>, or pick net banking and choose success.
                          </p>
                        )}
                        {canPayUpi && (
                          <button className="w-fit text-[13px] font-medium text-primary hover:underline" onClick={() => setPayFor(current)}>
                            Already paid to the hostel's UPI ID? Enter the UTR
                          </button>
                        )}
                      </>
                    ) : (
                      <Button size="lg" className="w-full sm:w-fit" onClick={() => setPayFor(current)}>
                        <CreditCard className="size-4" aria-hidden />
                        Pay {money(st.due)}
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="mt-4 flex items-start gap-3 rounded-lg bg-muted px-4 py-3 text-[13px]">
                    <Building2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <div>
                      <p className="font-medium">Pay at the hostel office</p>
                      <p className="text-muted-foreground">Take {money(st.due)} in cash or pay by UPI at the office counter, and quote bill {current.number}. Your receipt shows up here once it's recorded.</p>
                    </div>
                  </div>
                )
              ) : (
                <p className="mt-4 flex items-center gap-1.5 text-[13px] text-success">
                  <Check className="size-4" aria-hidden /> Paid in full. Thank you.
                </p>
              )}
            </CardBody>
          </Card>
        ) : (
          <Card>
            <MiniEmpty icon={ReceiptText} title="No bills yet">
              Your first bill appears when your room is confirmed. It's prorated to the day you move in.
            </MiniEmpty>
          </Card>
        )}

        <Card className="p-5">
          <div className="flex items-center gap-3">
            <IconChip icon={Wallet} tone="good" />
            <div>
              <p className="text-[15px] font-semibold">Credit</p>
              <p className="text-[13px] text-muted-foreground">Mess rebates and any extra you paid</p>
            </div>
          </div>
          <div>
            <p className="mt-5 text-[34px] leading-tight font-bold tracking-[-0.02em] text-success tnum">{money(student.credit)}</p>
            <p className="mt-2 text-[13px] text-muted-foreground">{student.credit > 0 ? "Applied to your next bill automatically. Ask the office if you'd rather have it refunded." : "Rebates from leave and any extra payments collect here and come off your next bill."}</p>
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader title="All bills" />
        <div className="overflow-x-auto">
          <table className="mt-3 w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-y border-border bg-muted/60 text-left text-xs text-muted-foreground">
                <th className="px-5 py-2.5 font-medium">Month</th>
                <th className="px-5 py-2.5 font-medium">Bill</th>
                <th className="px-5 py-2.5 text-right font-medium">Total</th>
                <th className="px-5 py-2.5 text-right font-medium">Paid</th>
                <th className="px-5 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {myInvoices.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">No bills yet.</td></tr>}
              {myInvoices.map((i) => {
                const s = invoiceState(i, payments, now);
                return (
                  <tr key={i.id} className="border-b border-border transition-colors last:border-0 hover:bg-muted/40">
                    <td className="px-5 py-3">{periodLabel(i.period)}</td>
                    <td className="px-5 py-3 text-muted-foreground tnum">{i.number}</td>
                    <td className="px-5 py-3 text-right tnum">{money(invoiceTotal(i))}</td>
                    <td className="px-5 py-3 text-right tnum">{money(paidAgainst(i.id, payments))}</td>
                    <td className="px-5 py-3"><InvoiceBadge status={s.status} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader title="Payments" />
          <div className="mt-3 divide-y divide-border border-t border-border">
            {myPayments.length === 0 && <MiniEmpty icon={CreditCard} title="No payments yet">Your receipts show up here as soon as a payment is confirmed.</MiniEmpty>}
            {myPayments.slice(0, 12).map((p) => (
              <div key={p.id} className="flex items-center gap-3 px-5 py-3.5">
                <IconChip icon={ArrowUpRight} tone={p.status === "captured" ? "good" : p.status === "failed" ? "bad" : "warn"} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium tnum">{money(p.amount)} <span className="font-normal text-muted-foreground">· {p.method.toUpperCase()}</span></p>
                  <p className="text-xs text-muted-foreground tnum">{fmtDayTime(p.createdAt)} · ref {p.gatewayRef}</p>
                  {p.note && <p className="text-xs text-muted-foreground">{p.note}</p>}
                </div>
                {p.status === "verifying" ? <Badge tone="warn">Office checking</Badge> : <PaymentBadge status={p.status} />}
              </div>
            ))}
          </div>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="Account history" description="Every charge and credit, oldest entries never change" />
          <div className="mt-3 divide-y divide-border border-t border-border">
            {myLedger.length === 0 && <MiniEmpty icon={ReceiptText} title="Nothing yet">Bills, payments and rebates are listed here in order.</MiniEmpty>}
            {myLedger.slice(0, 15).map((l) => (
              <div key={l.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                <IconChip icon={l.credit > 0 ? ArrowDownLeft : ReceiptText} tone={l.credit > 0 ? "good" : "neutral"} size="sm" />
                <div className="min-w-0 flex-1">
                  <p>{l.note}</p>
                  <p className="text-xs text-muted-foreground tnum">{fmtDayTime(l.at)}</p>
                </div>
                <span className={cn("shrink-0 font-medium tnum", l.credit > 0 ? "text-success" : l.debit > 0 ? "" : "text-muted-foreground")}>
                  {l.credit > 0 ? `+${money(l.credit)}` : l.debit > 0 ? `−${money(l.debit)}` : "note"}
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {payFor && <PayDialog invoice={payFor} onClose={() => setPayFor(null)} />}
    </div>
  );
}

const rupees2 = (paise: number) => (paise / 100).toFixed(2);

function PayDialog({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const payInvoice = useDb((s) => s.payInvoice);
  const payments = useDb((s) => s.db.payments);
  const settings = useDb((s) => s.db.settings);
  const [utr, setUtr] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const st = invoiceState(invoice, payments, Date.now());
  const amount = st.due > 0 ? st.due : st.total;
  const payee = settings.upiName || settings.hostelName;
  const upiUrl = `upi://pay?pa=${encodeURIComponent(settings.upiId ?? "")}&pn=${encodeURIComponent(payee)}&am=${rupees2(amount)}&cu=INR&tn=${encodeURIComponent(invoice.number)}`;
  const clean = utr.replace(/\s/g, "");
  const valid = /^\d{12}$/.test(clean);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(settings.upiId ?? "");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the UPI ID and copy it yourself.");
    }
  };

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!valid) return setError("The UTR is the 12-digit number in your UPI app's payment details.");
    const r = payInvoice(invoice.id, clean, amount);
    if (!r.ok) return setError(r.error);
    if (r.reused) toast("Already sent", { description: "This UTR is already with the office for this bill." });
    else toast.success("Payment sent for confirmation", { description: "The office checks it against the bank statement, usually within 1 working day." });
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={`Pay ${money(amount)}`}
      description={`Bill ${invoice.number} to ${payee}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => submit()} disabled={!valid}>
            I've paid, submit UTR
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-5">
        <div>
          <p className="mb-2 text-[13px] font-medium text-secondary-foreground">1. Pay from any UPI app</p>
          <div className="flex flex-col items-center gap-4 rounded-lg border border-border p-4 sm:flex-row sm:items-start">
            <div className="shrink-0 rounded-md bg-white p-2">
              <QRCodeSVG value={upiUrl} size={148} fgColor="#131A2B" bgColor="#FFFFFF" level="M" aria-label={`UPI QR code to pay ${money(amount)}`} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2 text-[13px]">
              <p className="text-muted-foreground">Scan with Google Pay, PhonePe, Paytm or your bank app. The amount and bill number fill in by themselves.</p>
              <div className="flex items-center gap-2">
                <span className="min-w-0 truncate rounded-md bg-muted px-2 py-1 font-medium" title={settings.upiId}>
                  {settings.upiId}
                </span>
                <Button type="button" variant="ghost" size="sm" onClick={copy} aria-label="Copy UPI ID">
                  {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
              <a href={upiUrl} className="inline-flex h-8 w-fit items-center gap-1.5 rounded-md border border-border-strong px-3 font-medium hover:bg-muted sm:hidden">
                <Smartphone className="size-4" aria-hidden /> Open UPI app
              </a>
              <Kv k="Amount" v={<span className="tnum">{money(amount)}</span>} />
            </div>
          </div>
        </div>
        <Field label="2. Enter the UTR" htmlFor="utr" hint="Find the 12-digit UTR (or UPI reference number) in your UPI app under payment details." error={error ?? undefined}>
          <Input
            id="utr"
            inputMode="numeric"
            autoComplete="off"
            maxLength={14}
            value={utr}
            onChange={(e) => {
              setError(null);
              setUtr(e.target.value.replace(/[^\d\s]/g, ""));
            }}
            placeholder="12-digit number"
            className="tnum tracking-wider"
          />
        </Field>
      </form>
    </Dialog>
  );
}
