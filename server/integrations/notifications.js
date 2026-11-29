/**
 * Drive Your Dreams (DYD) — Durable Idempotent Notification Dispatcher (Phase 8, Step 5 / M2)
 *
 * Security & Reliability Guarantees:
 * - Deterministic per-channel idempotency keys: `<channel>:<eventType>:<referenceId>[:<qualifier>]`
 * - Email and WhatsApp are tracked completely independently.
 * - Atomic DB claim (`INSERT ... ON CONFLICT ... DO UPDATE`) prevents concurrent duplicates,
 *   supports bounded retries on transient failures, stops retrying permanent failures, and
 *   reclaims stale `'processing'` locks after process crashes/restarts.
 * - Never marks a notification `'sent'` before the provider confirms success.
 * - Masks recipient emails and phone numbers before logging; never logs message bodies or secrets.
 * - Gracefully degrades to an in-memory idempotency guard if Migration 011 is not yet applied.
 */
import crypto from "crypto";
import { emailTemplates, getEmailConfig, sendResendEmail } from "./email.js";
import { getWhatsAppConfig, sendWhatsAppTemplate } from "./whatsapp.js";

export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_STALE_LOCK_MS = 5 * 60 * 1000; // 5 minutes
export const DEFAULT_RETRY_BACKOFF_MS = 60 * 1000; // 1 minute base backoff
export const DEFAULT_SERVERLESS_NOTIFICATION_TIMEOUT_MS = 4000;

/**
 * Safely dispatches notification work across both serverless (Vercel) and long-lived Node runtimes.
 * - On Vercel (process.env.VERCEL): awaits completion with a bounded timeout so in-flight
 *   Resend/WhatsApp requests finish before the serverless invocation freezes, without ever
 *   throwing or blocking indefinitely.
 * - Locally: preserves non-blocking fire-and-forget behavior while catching errors cleanly.
 */
export async function dispatchNotificationSafely(
  taskOrPromise,
  { env = process.env, timeoutMs = DEFAULT_SERVERLESS_NOTIFICATION_TIMEOUT_MS } = {}
) {
  let promise;
  try {
    promise =
      typeof taskOrPromise === "function"
        ? Promise.resolve().then(taskOrPromise)
        : Promise.resolve(taskOrPromise);
  } catch (err) {
    console.warn("[notifications] dispatch error:", err?.message || "error");
    return { settled: false, timedOut: false, error: true };
  }

  const safePromise = promise.catch((err) => {
    console.warn("[notifications] delivery error:", err?.message || "error");
    return { error: true };
  });

  if (!env?.VERCEL) {
    return { settled: false, timedOut: false, background: true };
  }

  let timer;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
    if (typeof timer?.unref === "function") timer.unref();
  });

  const outcome = await Promise.race([
    safePromise.then((result) => ({ settled: true, timedOut: false, result })),
    timeoutPromise,
  ]);
  clearTimeout(timer);
  return outcome;
}

// In-memory fallback map when DB pool is unavailable or Migration 011 is not yet applied
const fallbackIdempotencyStore = new Map();

export function resetFallbackIdempotencyStore() {
  fallbackIdempotencyStore.clear();
}

/**
 * Masks email addresses and phone numbers so raw PII is never written to logs.
 */
export function maskRecipientForLog(rawRecipient) {
  const val = String(rawRecipient || "").trim();
  if (!val) return "unknown";
  if (val.includes("@")) {
    const [local, domain] = val.split("@");
    const prefix = local.slice(0, 1) || "*";
    return `${prefix}***@${domain || "redacted"}`;
  }
  const digits = val.replace(/\D/g, "");
  if (digits.length >= 4) {
    return `${"*".repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
  }
  return "***";
}

/**
 * Builds a deterministic, channel-scoped idempotency key (max 160 chars).
 */
export function buildNotificationIdempotencyKey({ channel, eventType, referenceId, qualifier = null }) {
  const cleanChannel = String(channel || "email").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  const cleanEvent = String(eventType || "generic").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  const cleanRef = String(referenceId || "none").trim().toUpperCase().replace(/[^A-Z0-9._:@-]/g, "");
  const cleanQual = qualifier ? String(qualifier).trim().replace(/[^a-zA-Z0-9._-]/g, "") : "";
  const rawKey = cleanQual
    ? `${cleanChannel}:${cleanEvent}:${cleanRef}:${cleanQual}`
    : `${cleanChannel}:${cleanEvent}:${cleanRef}`;
  if (rawKey.length <= 160) return rawKey;
  const hashSuffix = crypto.createHash("sha256").update(rawKey).digest("hex").slice(0, 16);
  return `${rawKey.slice(0, 143)}:${hashSuffix}`;
}

/**
 * Classifies provider failures into permanent (do not retry) vs transient (retryable).
 */
export function isPermanentProviderError(result) {
  if (!result) return false;
  if (result.permanent === true) return true;
  const code = Number(result.httpStatus || result.statusCode || 0);
  if (code === 400 || code === 401 || code === 403 || code === 404 || code === 422) {
    return true;
  }
  const msg = String(result.error || "").toLowerCase();
  if (msg.includes("invalid email") || msg.includes("invalid recipient") || msg.includes("unsubscribed")) {
    return true;
  }
  return false;
}

function claimInMemory({ idempotencyKey, maxAttempts, staleLockMs, nowMs }) {
  const existing = fallbackIdempotencyStore.get(idempotencyKey);
  if (!existing) {
    const rec = {
      id: crypto.randomUUID(),
      status: "processing",
      attempt_count: 1,
      max_attempts: maxAttempts,
      is_permanent_failure: false,
      locked_at: nowMs,
      next_retry_at: null,
    };
    fallbackIdempotencyStore.set(idempotencyKey, rec);
    return { claimed: true, id: rec.id, attemptCount: 1, mode: "memory" };
  }

  if (existing.status === "sent" || existing.status === "skipped") {
    return { claimed: false, reason: "already_delivered", mode: "memory" };
  }
  if (existing.is_permanent_failure || existing.attempt_count >= existing.max_attempts) {
    return { claimed: false, reason: "retries_exhausted_or_permanent", mode: "memory" };
  }
  if (existing.status === "processing") {
    if (nowMs - existing.locked_at < staleLockMs) {
      return { claimed: false, reason: "in_progress", mode: "memory" };
    }
    // Stale lock recovery after crash/restart
  }
  if (existing.status === "failed" && existing.next_retry_at && nowMs < existing.next_retry_at) {
    return { claimed: false, reason: "retry_backoff_active", mode: "memory" };
  }

  existing.status = "processing";
  existing.attempt_count += 1;
  existing.locked_at = nowMs;
  return { claimed: true, id: existing.id, attemptCount: existing.attempt_count, mode: "memory" };
}

function finalizeInMemory({ idempotencyKey, status, permanentFailure, nextRetryAtMs }) {
  const existing = fallbackIdempotencyStore.get(idempotencyKey);
  if (!existing) return;
  existing.status = status;
  existing.is_permanent_failure = Boolean(permanentFailure);
  existing.locked_at = null;
  existing.next_retry_at = nextRetryAtMs || null;
}

/**
 * Core durable idempotent notification dispatcher.
 * Atomically claims the idempotency key before invoking the external provider,
 * then transitions status to 'sent', 'skipped', or 'failed' based on provider confirmation.
 */
export async function dispatchIdempotentNotification(
  pool,
  {
    channel,
    eventType,
    recipient,
    referenceId,
    qualifier = null,
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
    staleLockMs = DEFAULT_STALE_LOCK_MS,
    retryBackoffMs = DEFAULT_RETRY_BACKOFF_MS,
    now = () => Date.now(),
    providerSend,
  }
) {
  const idempotencyKey = buildNotificationIdempotencyKey({ channel, eventType, referenceId, qualifier });
  const maskedRecipient = maskRecipientForLog(recipient);
  const nowMs = now();
  const staleCutoffIso = new Date(nowMs - staleLockMs).toISOString();
  const nowIso = new Date(nowMs).toISOString();

  let claim = null;

  if (pool) {
    try {
      const claimRes = await pool.query(
        `INSERT INTO notification_logs (
           channel, event_type, recipient, reference_id, status,
           idempotency_key, attempt_count, max_attempts, is_permanent_failure, locked_at, updated_at
         ) VALUES ($1, $2, $3, $4, 'processing', $5, 1, $6, FALSE, $7::timestamptz, $7::timestamptz)
         ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL
         DO UPDATE SET
           status = 'processing',
           attempt_count = notification_logs.attempt_count + 1,
           locked_at = $7::timestamptz,
           updated_at = $7::timestamptz
         WHERE (
           notification_logs.status IN ('pending', 'failed')
           AND notification_logs.is_permanent_failure = FALSE
           AND notification_logs.attempt_count < notification_logs.max_attempts
           AND (notification_logs.next_retry_at IS NULL OR notification_logs.next_retry_at <= $7::timestamptz)
         ) OR (
           notification_logs.status = 'processing'
           AND notification_logs.locked_at IS NOT NULL
           AND notification_logs.locked_at <= $8::timestamptz
         )
         RETURNING id, attempt_count, max_attempts`,
        [
          channel,
          String(eventType || "generic").slice(0, 60),
          maskedRecipient.slice(0, 255),
          referenceId ? String(referenceId).slice(0, 80) : null,
          idempotencyKey,
          maxAttempts,
          nowIso,
          staleCutoffIso,
        ]
      );

      if (claimRes.rows.length === 0) {
        return {
          status: "duplicate_suppressed",
          deduplicated: true,
          idempotencyKey,
        };
      }
      claim = {
        claimed: true,
        id: claimRes.rows[0].id,
        attemptCount: Number(claimRes.rows[0].attempt_count || 1),
        mode: "db",
      };
    } catch (err) {
      // If Migration 011 is not yet applied (undefined_column 42703 or invalid_column_reference 42P10),
      // safely fall back to in-memory idempotency without breaking bookings/KYC/notifications.
      if (err?.code === "42703" || err?.code === "42P10" || err?.code === "23514") {
        claim = claimInMemory({ idempotencyKey, maxAttempts, staleLockMs, nowMs });
        if (!claim.claimed) {
          return { status: "duplicate_suppressed", deduplicated: true, idempotencyKey, reason: claim.reason };
        }
      } else {
        console.warn("[notification_idempotency] DB claim error:", err?.code || "error");
        claim = claimInMemory({ idempotencyKey, maxAttempts, staleLockMs, nowMs });
        if (!claim.claimed) {
          return { status: "duplicate_suppressed", deduplicated: true, idempotencyKey, reason: claim.reason };
        }
      }
    }
  } else {
    claim = claimInMemory({ idempotencyKey, maxAttempts, staleLockMs, nowMs });
    if (!claim.claimed) {
      return { status: "duplicate_suppressed", deduplicated: true, idempotencyKey, reason: claim.reason };
    }
  }

  // Invoke external provider ONLY after winning the atomic lock
  let result;
  try {
    result = await providerSend();
  } catch (err) {
    result = {
      status: "failed",
      error: err?.message ? String(err.message).slice(0, 200) : "Provider dispatch exception",
      permanent: Boolean(err?.permanent),
      httpStatus: err?.httpStatus || err?.statusCode || null,
    };
  }

  const finalStatus =
    result?.status === "sent" ? "sent" : result?.status === "skipped" ? "skipped" : "failed";
  const permanent = finalStatus === "failed" && isPermanentProviderError(result);
  const nextRetryAtMs =
    finalStatus === "failed" && !permanent && claim.attemptCount < maxAttempts
      ? now() + retryBackoffMs * claim.attemptCount
      : null;

  if (claim.mode === "db" && pool) {
    try {
      await pool.query(
        `UPDATE notification_logs
         SET status = $2,
             provider_message_id = $3,
             error_message = $4,
             is_permanent_failure = $5,
             locked_at = NULL,
             next_retry_at = $6,
             updated_at = NOW()
         WHERE id = $1`,
        [
          claim.id,
          finalStatus,
          result?.providerMessageId ? String(result.providerMessageId).slice(0, 140) : null,
          result?.error ? String(result.error).slice(0, 500) : null,
          permanent,
          nextRetryAtMs ? new Date(nextRetryAtMs).toISOString() : null,
        ]
      );
    } catch (err) {
      console.warn("[notification_logs] finalize error:", err?.code || "error");
    }
  } else {
    finalizeInMemory({ idempotencyKey, status: finalStatus, permanentFailure: permanent, nextRetryAtMs });
  }

  return {
    ...result,
    status: finalStatus,
    deduplicated: false,
    idempotencyKey,
    attemptCount: claim.attemptCount,
    permanentFailure: permanent,
  };
}

async function dispatchEmail(pool, { eventType, to, template, referenceId, qualifier = null }) {
  return dispatchIdempotentNotification(pool, {
    channel: "email",
    eventType,
    recipient: to,
    referenceId,
    qualifier,
    providerSend: () =>
      sendResendEmail({
        to,
        subject: template.subject,
        html: template.html,
        text: template.text,
      }),
  });
}

async function dispatchWhatsApp(pool, { eventType, toPhone, templateName, bodyParams, referenceId, qualifier = null }) {
  return dispatchIdempotentNotification(pool, {
    channel: "whatsapp",
    eventType,
    recipient: toPhone,
    referenceId,
    qualifier,
    providerSend: () => sendWhatsAppTemplate({ toPhone, templateName, bodyParams }),
  });
}

export async function notifyPasswordReset(pool, { email, name, code }) {
  // Hash code so each reset request has a unique idempotency key without ever storing plaintext code
  const codeHash = crypto.createHash("sha256").update(String(code || "")).digest("hex").slice(0, 12);
  return dispatchEmail(pool, {
    eventType: "password_reset",
    to: email,
    template: emailTemplates.passwordReset({ name, code }),
    referenceId: maskRecipientForLog(email),
    qualifier: codeHash,
  });
}

export async function notifyWelcomeRegistration(pool, { email, name, customerId }) {
  return dispatchEmail(pool, {
    eventType: "welcome_registration",
    to: email,
    template: emailTemplates.welcomeRegistration({ name }),
    referenceId: customerId,
  });
}

export async function notifyBookingCreated(pool, { booking }) {
  const emailCfg = getEmailConfig();
  const waCfg = getWhatsAppConfig();
  const tasks = [
    dispatchEmail(pool, {
      eventType: "booking_confirmation",
      to: booking.customer_email,
      template: emailTemplates.bookingConfirmation({ booking }),
      referenceId: booking.booking_reference,
    }),
    dispatchWhatsApp(pool, {
      eventType: "booking_confirmation",
      toPhone: booking.customer_phone,
      templateName: waCfg.bookingTemplate,
      bodyParams: [
        booking.customer_name,
        booking.booking_reference,
        booking.vehicle_name,
        String(booking.pickup_date).slice(0, 10),
      ],
      referenceId: booking.booking_reference,
    }),
  ];

  if (emailCfg.adminNotificationEmail) {
    tasks.push(
      dispatchEmail(pool, {
        eventType: "admin_booking_alert",
        to: emailCfg.adminNotificationEmail,
        template: emailTemplates.adminAlert({
          headline: `New Booking ${booking.booking_reference}`,
          summaryLines: [
            `Vehicle: ${booking.vehicle_name}`,
            `Customer: ${booking.customer_name} (${booking.customer_phone})`,
            `Dates: ${String(booking.pickup_date).slice(0, 10)} to ${String(booking.return_date).slice(0, 10)}`,
            `Pickup Hub: ${booking.pickup_location}`,
            `Payment Status: ${booking.payment_status}`,
          ],
        }),
        referenceId: booking.booking_reference,
      })
    );
  }

  return Promise.allSettled(tasks);
}

export async function notifyOnlinePaymentCaptured(pool, { booking, paymentId, amountPaise }) {
  return dispatchEmail(pool, {
    eventType: "online_payment_receipt",
    to: booking.customer_email,
    template: emailTemplates.onlinePaymentReceipt({ booking, paymentId, amountPaise }),
    referenceId: booking.booking_reference,
    qualifier: paymentId,
  });
}

export async function notifyBookingCancelled(pool, { booking, reason }) {
  return dispatchEmail(pool, {
    eventType: "booking_cancellation",
    to: booking.customer_email,
    template: emailTemplates.bookingCancellation({ booking, reason }),
    referenceId: booking.booking_reference,
  });
}

export async function notifyRefundUpdate(pool, { booking, status, refundId, amountPaise }) {
  return dispatchEmail(pool, {
    eventType: "refund_update",
    to: booking.customer_email,
    template: emailTemplates.refundUpdate({ booking, status, refundId, amountPaise }),
    referenceId: booking.booking_reference,
    qualifier: `${refundId || "ref"}_${status || "updated"}`,
  });
}

export async function notifyVendorApplication(pool, { vendor }) {
  const emailCfg = getEmailConfig();
  const tasks = [
    dispatchEmail(pool, {
      eventType: "vendor_application_received",
      to: vendor.email,
      template: emailTemplates.vendorApplicationReceived({ vendor }),
      referenceId: vendor.id,
    }),
  ];
  if (emailCfg.adminNotificationEmail) {
    tasks.push(
      dispatchEmail(pool, {
        eventType: "admin_vendor_alert",
        to: emailCfg.adminNotificationEmail,
        template: emailTemplates.adminAlert({
          headline: `New Vendor Partner Application: ${vendor.business_name}`,
          summaryLines: [
            `Owner: ${vendor.owner_name}`,
            `City: ${vendor.city}`,
            `Status: ${vendor.status}`,
          ],
        }),
        referenceId: vendor.id,
      })
    );
  }
  return Promise.allSettled(tasks);
}

export async function notifyVendorStatusDecision(pool, { vendor }) {
  return dispatchEmail(pool, {
    eventType: `vendor_${vendor.status}`,
    to: vendor.email,
    template: emailTemplates.vendorStatusDecision({ vendor }),
    referenceId: vendor.id,
  });
}

export async function notifyVehicleApprovalDecision(pool, { vendor, vehicle }) {
  if (!vendor?.email) return null;
  return dispatchEmail(pool, {
    eventType: `vehicle_${vehicle.approval_status}`,
    to: vendor.email,
    template: emailTemplates.vehicleApprovalDecision({ vendor, vehicle }),
    referenceId: vehicle.slug,
  });
}

export async function notifyVendorPayoutSettled(pool, { vendor, payout }) {
  if (!vendor?.email) return null;
  return dispatchEmail(pool, {
    eventType: "vendor_payout_settled",
    to: vendor.email,
    template: emailTemplates.vendorPayoutSettled({ vendor, payout }),
    referenceId: payout.id,
  });
}
