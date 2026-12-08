// Razorpay Checkout in the browser. The server creates the order and confirms the payment with Razorpay;
// this only opens Razorpay's own payment window and hands its signed answer back to the server.
import { api } from "./api";
import { useDb } from "./store";
import type { Db } from "./types";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void };
  }
}

let loading: Promise<void> | null = null;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error("Couldn't load the payment window. Check your connection and try again."));
    };
    document.head.appendChild(s);
  });
  return loading;
}

interface Order {
  keyId: string;
  test: boolean;
  orderId: string;
  amount: number;
  hostelName: string;
  invoiceNumber: string;
  prefill: { name: string; email: string; contact: string };
}

export type PayOutcome = { kind: "paid" } | { kind: "closed" } | { kind: "failed"; message: string } | { kind: "pending"; message: string };

export async function payOnline(invoiceId: string): Promise<PayOutcome> {
  const [order] = await Promise.all([api<Order>("/api/pay/order", { body: { invoiceId } }), loadCheckout()]);
  return new Promise<PayOutcome>((resolve) => {
    let failedMessage: string | null = null;
    const rzp = new window.Razorpay!({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: "INR",
      name: order.hostelName,
      description: `Bill ${order.invoiceNumber}`,
      prefill: order.prefill,
      notes: { invoice: order.invoiceNumber },
      theme: { color: "#2E4A8F" },
      handler: async (r: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
        try {
          const res = await api<{ db: Db; version: number }>("/api/pay/verify", { body: { orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature } });
          useDb.getState().adopt(res.db, res.version);
          resolve({ kind: "paid" });
        } catch (e) {
          resolve({ kind: "pending", message: (e as Error).message });
        }
      },
      modal: {
        ondismiss: () => resolve(failedMessage ? { kind: "failed", message: failedMessage } : { kind: "closed" }),
        confirm_close: true,
      },
    });
    rzp.on("payment.failed", (r) => {
      failedMessage = r.error?.description ?? "The payment didn't go through.";
    });
    rzp.open();
  });
}
