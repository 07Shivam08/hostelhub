// Razorpay: orders, signature checks, and asking Razorpay directly whether money was captured.
// The browser's word is never enough: every payment is confirmed server-to-server before it's recorded.
import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env";

const keyId = env("RAZORPAY_KEY_ID") ?? "";
const keySecret = env("RAZORPAY_KEY_SECRET") ?? "";
const webhookSecret = env("RAZORPAY_WEBHOOK_SECRET") ?? "";

// Live keys stay switched off unless RAZORPAY_ALLOW_LIVE=true, so real money can't start moving by accident.
const isTest = keyId.startsWith("rzp_test_");
const liveAllowed = env("RAZORPAY_ALLOW_LIVE") === "true";
if (keyId && !isTest && !liveAllowed) console.warn("[pay] Live Razorpay keys found but RAZORPAY_ALLOW_LIVE is not true: online payments are OFF.");
export const razorpay = keyId && keySecret && (isTest || liveAllowed) ? { keyId, test: isTest } : null;

const auth = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;

async function rzp<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(`https://api.razorpay.com/v1${path}`, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: ctrl.signal,
    });
    const json = (await res.json()) as T & { error?: { description?: string } };
    if (!res.ok) throw new Error(`Razorpay ${res.status}: ${json.error?.description ?? "request failed"}`);
    return json;
  } finally {
    clearTimeout(t);
  }
}

export interface RzpOrder {
  id: string;
  amount: number;
  amount_paid: number;
  status: "created" | "attempted" | "paid";
  receipt: string;
  notes: Record<string, string>;
}

export interface RzpPayment {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  method: string;
  notes: Record<string, string>;
}

export const createOrder = (amount: number, receipt: string, notes: Record<string, string>) => rzp<RzpOrder>("/orders", { body: { amount, currency: "INR", receipt: receipt.slice(0, 40), notes } });
export const fetchOrder = (id: string) => rzp<RzpOrder>(`/orders/${encodeURIComponent(id)}`);
export const fetchPayment = (id: string) => rzp<RzpPayment>(`/payments/${encodeURIComponent(id)}`);
export const orderPayments = (id: string) => rzp<{ items: RzpPayment[] }>(`/orders/${encodeURIComponent(id)}/payments`);
export const capture = (p: RzpPayment) => rzp<RzpPayment>(`/payments/${encodeURIComponent(p.id)}/capture`, { body: { amount: p.amount, currency: p.currency } });

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Checkout's handler signature: HMAC-SHA256(order_id|payment_id, key_secret). */
export const checkoutSignatureOk = (orderId: string, paymentId: string, signature: string) =>
  safeEqual(createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex"), signature);

export const webhookEnabled = Boolean(webhookSecret);
export const webhookSignatureOk = (raw: string, signature: string) => safeEqual(createHmac("sha256", webhookSecret).update(raw).digest("hex"), signature);

/** Captured, or captured now if Razorpay left it authorized. Anything else returns null. */
export async function ensureCaptured(p: RzpPayment): Promise<RzpPayment | null> {
  if (p.status === "captured") return p;
  if (p.status === "authorized") return capture(p);
  return null;
}

