import crypto from "crypto";

const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

export function getRazorpayConfig() {
  const keyId = String(process.env.RAZORPAY_KEY_ID || "").trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || "").trim();
  const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();
  return {
    enabled: Boolean(keyId && keySecret),
    keyId: keyId || null,
    hasWebhookSecret: Boolean(webhookSecret),
  };
}

function constantTimeHexEqual(a, b) {
  const s1 = String(a || "").trim().toLowerCase();
  const s2 = String(b || "").trim().toLowerCase();
  if (!s1 || !s2 || s1.length !== s2.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(s1, "utf8"), Buffer.from(s2, "utf8"));
  } catch {
    return false;
  }
}

/**
 * Verifies Razorpay Checkout signature using constant-time HMAC-SHA256.
 * Payload: `${orderId}|${paymentId}`
 */
export function verifyCheckoutSignature({ orderId, paymentId, signature, secretOverride }) {
  const secret = String(secretOverride ?? process.env.RAZORPAY_KEY_SECRET ?? "").trim();
  if (!secret || !orderId || !paymentId || !signature) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  return constantTimeHexEqual(expected, signature);
}

/**
 * Verifies Razorpay Webhook X-Razorpay-Signature against the exact raw request body bytes.
 */
export function verifyWebhookSignature({ rawBody, signature, secretOverride }) {
  const secret = String(secretOverride ?? process.env.RAZORPAY_WEBHOOK_SECRET ?? "").trim();
  if (!secret || !rawBody || !signature) return false;
  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), "utf8");
  const expected = crypto.createHmac("sha256", secret).update(bodyBuf).digest("hex");
  return constantTimeHexEqual(expected, signature);
}

function getAuthHeader() {
  const keyId = String(process.env.RAZORPAY_KEY_ID || "").trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || "").trim();
  if (!keyId || !keySecret) {
    throw new Error("Razorpay credentials are not configured.");
  }
  return "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64");
}

/**
 * Creates a Razorpay Order using the server-calculated amount in paise.
 */
export async function createRazorpayOrder({ amountPaise, receipt, notes = {} }) {
  const amount = Math.round(Number(amountPaise));
  if (!Number.isFinite(amount) || amount < 100) {
    throw new Error("Invalid order amount in paise.");
  }
  const res = await fetch(`${RAZORPAY_API_BASE}/orders`, {
    method: "POST",
    headers: {
      Authorization: getAuthHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount,
      currency: "INR",
      receipt: String(receipt || "").slice(0, 40),
      notes,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.id) {
    const msg = data?.error?.description || `Razorpay order creation failed (HTTP ${res.status})`;
    const err = new Error(msg);
    err.statusCode = res.status;
    throw err;
  }
  return data;
}

/**
 * Initiates a Razorpay Refund for a captured payment.
 */
export async function createRazorpayRefund({ paymentId, amountPaise, notes = {} }) {
  if (!paymentId) throw new Error("Provider payment ID is required for refund.");
  const payload = { notes };
  if (amountPaise !== undefined && amountPaise !== null) {
    const amt = Math.round(Number(amountPaise));
    if (!Number.isFinite(amt) || amt < 100) {
      throw new Error("Invalid refund amount in paise.");
    }
    payload.amount = amt;
  }
  const res = await fetch(`${RAZORPAY_API_BASE}/payments/${encodeURIComponent(paymentId)}/refund`, {
    method: "POST",
    headers: {
      Authorization: getAuthHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.id) {
    const msg = data?.error?.description || `Razorpay refund failed (HTTP ${res.status})`;
    const err = new Error(msg);
    err.statusCode = res.status;
    throw err;
  }
  return data;
}
