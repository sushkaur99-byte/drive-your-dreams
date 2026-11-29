/**
 * Drive Your Dreams (DYD) — Phase 8, Step 5 (M2) Notification Deduplication & Idempotency Tests.
 * Covers all 8 required assertions using an in-memory mock DB simulating PostgreSQL
 * UNIQUE(idempotency_key) atomic ON CONFLICT DO UPDATE + crash recovery + retry backoff.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  buildNotificationIdempotencyKey,
  dispatchIdempotentNotification,
  maskRecipientForLog,
  resetFallbackIdempotencyStore,
} from "../server/integrations/notifications.js";

function createMockNotificationDb() {
  const rowsByKey = new Map();
  const rowsById = new Map();

  return {
    rowsByKey,
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, " ").trim();

      if (s.startsWith("INSERT INTO notification_logs")) {
        const [channel, event_type, recipient, reference_id, idempotency_key, max_attempts, nowIso, staleCutoffIso] = params;
        const nowMs = Date.parse(nowIso);
        const staleMs = Date.parse(staleCutoffIso);
        const existing = rowsByKey.get(idempotency_key);

        if (!existing) {
          const row = {
            id: crypto.randomUUID(),
            channel,
            event_type,
            recipient,
            reference_id,
            status: "processing",
            idempotency_key,
            attempt_count: 1,
            max_attempts,
            is_permanent_failure: false,
            locked_at: nowIso,
            next_retry_at: null,
            provider_message_id: null,
            error_message: null,
          };
          rowsByKey.set(idempotency_key, row);
          rowsById.set(row.id, row);
          return { rows: [{ id: row.id, attempt_count: row.attempt_count, max_attempts: row.max_attempts }] };
        }

        const canRetryFailed =
          (existing.status === "pending" || existing.status === "failed") &&
          existing.is_permanent_failure === false &&
          existing.attempt_count < existing.max_attempts &&
          (!existing.next_retry_at || Date.parse(existing.next_retry_at) <= nowMs);

        const canReclaimStale =
          existing.status === "processing" &&
          existing.locked_at !== null &&
          Date.parse(existing.locked_at) <= staleMs;

        if (!canRetryFailed && !canReclaimStale) {
          return { rows: [] };
        }

        existing.status = "processing";
        existing.attempt_count += 1;
        existing.locked_at = nowIso;
        return { rows: [{ id: existing.id, attempt_count: existing.attempt_count, max_attempts: existing.max_attempts }] };
      }

      if (s.startsWith("UPDATE notification_logs")) {
        const [id, status, provider_message_id, error_message, is_permanent_failure, next_retry_at] = params;
        const row = rowsById.get(id);
        if (row) {
          row.status = status;
          row.provider_message_id = provider_message_id;
          row.error_message = error_message;
          row.is_permanent_failure = is_permanent_failure;
          row.locked_at = null;
          row.next_retry_at = next_retry_at;
        }
        return { rows: [] };
      }

      throw new Error(`Unexpected SQL in mock notification DB: ${s}`);
    },
  };
}

let passed = 0;
async function test(name, fn) {
  resetFallbackIdempotencyStore();
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// 1. Same event processed twice creates only one delivery per channel
await test("1. Same event processed twice creates only one provider delivery", async () => {
  const db = createMockNotificationDb();
  let calls = 0;
  const send = async () => {
    calls += 1;
    return { status: "sent", providerMessageId: "msg-1" };
  };

  const r1 = await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_confirmation",
    recipient: "customer@example.invalid",
    referenceId: "DYD-TEST-101",
    providerSend: send,
  });
  const r2 = await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_confirmation",
    recipient: "customer@example.invalid",
    referenceId: "DYD-TEST-101",
    providerSend: send,
  });

  assert.equal(calls, 1);
  assert.equal(r1.status, "sent");
  assert.equal(r2.status, "duplicate_suppressed");
  assert.equal(r2.deduplicated, true);
});

// 2. Different events for the same booking are NOT suppressed
await test("2. Different events for the same booking send independently", async () => {
  const db = createMockNotificationDb();
  let calls = 0;
  const send = async () => {
    calls += 1;
    return { status: "sent", providerMessageId: `msg-${calls}` };
  };

  const confirm = await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_confirmation",
    recipient: "customer@example.invalid",
    referenceId: "DYD-TEST-102",
    providerSend: send,
  });
  const cancel = await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_cancellation",
    recipient: "customer@example.invalid",
    referenceId: "DYD-TEST-102",
    providerSend: send,
  });

  assert.equal(calls, 2);
  assert.equal(confirm.status, "sent");
  assert.equal(cancel.status, "sent");
});

// 3. Email and WhatsApp idempotency are independent
await test("3. Email and WhatsApp channels track idempotency independently", async () => {
  const db = createMockNotificationDb();
  let emailCalls = 0;
  let waCalls = 0;

  await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_confirmation",
    recipient: "customer@example.invalid",
    referenceId: "DYD-TEST-103",
    providerSend: async () => ({ status: "sent", providerMessageId: `e-${++emailCalls}` }),
  });
  await dispatchIdempotentNotification(db, {
    channel: "whatsapp",
    eventType: "booking_confirmation",
    recipient: "9876543210",
    referenceId: "DYD-TEST-103",
    providerSend: async () => ({ status: "sent", providerMessageId: `w-${++waCalls}` }),
  });

  assert.equal(emailCalls, 1);
  assert.equal(waCalls, 1);
  assert.notEqual(
    buildNotificationIdempotencyKey({ channel: "email", eventType: "booking_confirmation", referenceId: "DYD-TEST-103" }),
    buildNotificationIdempotencyKey({ channel: "whatsapp", eventType: "booking_confirmation", referenceId: "DYD-TEST-103" })
  );
});

// 4. Concurrent duplicate processing is safe
await test("4. Concurrent duplicate dispatch executes provider exactly once", async () => {
  const db = createMockNotificationDb();
  let calls = 0;
  const slowSend = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 25));
    return { status: "sent", providerMessageId: "msg-concurrent" };
  };

  const results = await Promise.all([
    dispatchIdempotentNotification(db, {
      channel: "email",
      eventType: "booking_confirmation",
      recipient: "customer@example.invalid",
      referenceId: "DYD-TEST-104",
      providerSend: slowSend,
    }),
    dispatchIdempotentNotification(db, {
      channel: "email",
      eventType: "booking_confirmation",
      recipient: "customer@example.invalid",
      referenceId: "DYD-TEST-104",
      providerSend: slowSend,
    }),
    dispatchIdempotentNotification(db, {
      channel: "email",
      eventType: "booking_confirmation",
      recipient: "customer@example.invalid",
      referenceId: "DYD-TEST-104",
      providerSend: slowSend,
    }),
  ]);

  assert.equal(calls, 1);
  assert.equal(results.filter((r) => r.status === "sent").length, 1);
  assert.equal(results.filter((r) => r.status === "duplicate_suppressed").length, 2);
});

// 5. Failed transient delivery can be retried; permanent failure is NOT retried
await test("5. Transient provider failure retries after backoff; permanent 4xx failure stops retrying", async () => {
  const db = createMockNotificationDb();
  let nowMs = 1_700_000_000_000;
  let attempts = 0;

  // Attempt 1: transient 503 failure
  const r1 = await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_confirmation",
    recipient: "customer@example.invalid",
    referenceId: "DYD-TEST-105",
    now: () => nowMs,
    retryBackoffMs: 10_000,
    providerSend: async () => {
      attempts += 1;
      return { status: "failed", httpStatus: 503, error: "Temporary outage" };
    },
  });
  assert.equal(r1.status, "failed");
  assert.equal(r1.permanentFailure, false);

  // Too early (before backoff) -> suppressed
  const rEarly = await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_confirmation",
    recipient: "customer@example.invalid",
    referenceId: "DYD-TEST-105",
    now: () => nowMs + 5_000,
    retryBackoffMs: 10_000,
    providerSend: async () => {
      attempts += 1;
      return { status: "sent" };
    },
  });
  assert.equal(rEarly.status, "duplicate_suppressed");
  assert.equal(attempts, 1);

  // After backoff -> succeeds
  nowMs += 15_000;
  const r2 = await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_confirmation",
    recipient: "customer@example.invalid",
    referenceId: "DYD-TEST-105",
    now: () => nowMs,
    providerSend: async () => {
      attempts += 1;
      return { status: "sent", providerMessageId: "msg-retry-ok" };
    },
  });
  assert.equal(r2.status, "sent");
  assert.equal(attempts, 2);

  // Permanent 422 failure must NOT retry even after backoff
  let permCalls = 0;
  const p1 = await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_confirmation",
    recipient: "bad@example.invalid",
    referenceId: "DYD-TEST-105-PERM",
    now: () => nowMs,
    providerSend: async () => {
      permCalls += 1;
      return { status: "failed", httpStatus: 422, error: "Invalid recipient" };
    },
  });
  assert.equal(p1.permanentFailure, true);
  const p2 = await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_confirmation",
    recipient: "bad@example.invalid",
    referenceId: "DYD-TEST-105-PERM",
    now: () => nowMs + 999_999,
    providerSend: async () => {
      permCalls += 1;
      return { status: "sent" };
    },
  });
  assert.equal(p2.status, "duplicate_suppressed");
  assert.equal(permCalls, 1);
});

// 6. Successful delivery is never sent again even far in the future
await test("6. Successful delivery is never re-sent even after stale window passes", async () => {
  const db = createMockNotificationDb();
  let nowMs = 1_700_000_000_000;
  let calls = 0;

  await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "vendor_approved",
    recipient: "vendor@example.invalid",
    referenceId: "VENDOR-001",
    now: () => nowMs,
    providerSend: async () => ({ status: "sent", providerMessageId: `m-${++calls}` }),
  });

  const later = await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "vendor_approved",
    recipient: "vendor@example.invalid",
    referenceId: "VENDOR-001",
    now: () => nowMs + 24 * 60 * 60 * 1000,
    providerSend: async () => ({ status: "sent", providerMessageId: `m-${++calls}` }),
  });

  assert.equal(calls, 1);
  assert.equal(later.status, "duplicate_suppressed");
});

// 7. Crash/restart recovery reclaims stale 'processing' lock without losing notification
await test("7. Crash/restart recovery reclaims stale processing lock and delivers notification", async () => {
  const db = createMockNotificationDb();
  const t0 = 1_700_000_000_000;
  const key = buildNotificationIdempotencyKey({
    channel: "email",
    eventType: "booking_confirmation",
    referenceId: "DYD-CRASH-001",
  });

  // Simulate process crash mid-processing (row stuck in 'processing' at t0)
  db.rowsByKey.set(key, {
    id: crypto.randomUUID(),
    channel: "email",
    event_type: "booking_confirmation",
    recipient: "c***@example.invalid",
    reference_id: "DYD-CRASH-001",
    status: "processing",
    idempotency_key: key,
    attempt_count: 1,
    max_attempts: 3,
    is_permanent_failure: false,
    locked_at: new Date(t0).toISOString(),
    next_retry_at: null,
  });

  // Within lock window -> still suppressed
  let calls = 0;
  const fresh = await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_confirmation",
    recipient: "customer@example.invalid",
    referenceId: "DYD-CRASH-001",
    staleLockMs: 60_000,
    now: () => t0 + 30_000,
    providerSend: async () => ({ status: "sent", providerMessageId: `m-${++calls}` }),
  });
  assert.equal(fresh.status, "duplicate_suppressed");
  assert.equal(calls, 0);

  // After stale lock window -> reclaimed and delivered!
  const recovered = await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_confirmation",
    recipient: "customer@example.invalid",
    referenceId: "DYD-CRASH-001",
    staleLockMs: 60_000,
    now: () => t0 + 90_000,
    providerSend: async () => ({ status: "sent", providerMessageId: `m-${++calls}` }),
  });
  assert.equal(recovered.status, "sent");
  assert.equal(calls, 1);
});

// 8. Recipient PII is masked in notification_logs (never raw email or phone)
await test("8. Recipient emails and phone numbers are masked before persisting to notification_logs", async () => {
  const db = createMockNotificationDb();
  await dispatchIdempotentNotification(db, {
    channel: "email",
    eventType: "booking_confirmation",
    recipient: "aarav.sharma@example.invalid",
    referenceId: "DYD-PII-001",
    providerSend: async () => ({ status: "sent", providerMessageId: "m-pii" }),
  });
  const stored = Array.from(db.rowsByKey.values())[0];
  assert.ok(!stored.recipient.includes("aarav.sharma"));
  assert.equal(stored.recipient, "a***@example.invalid");
  assert.equal(maskRecipientForLog("9876543210"), "******3210");
});

console.log(`\nALL ${passed}/8 NOTIFICATION IDEMPOTENCY TESTS PASSED.`);
