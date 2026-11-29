/**
 * Drive Your Dreams (DYD) — Phase 8 (L1) Admin KYC Audit Timeline Tests.
 * Verifies newest-first ordering, safe field rendering, empty/loading/error states,
 * and strict exclusion of sensitive identity, storage, and token fields.
 */
import assert from "node:assert/strict";
import {
  buildKycAuditTimelineEntries,
  resolveKycAuditTimelineState,
} from "../src/kycAuditTimeline.ts";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test("1. Timeline sorts audit events newest-first and formats safe labels & timestamps", () => {
  const entries = buildKycAuditTimelineEntries([
    {
      id: "log-old",
      actor_role: "customer",
      action: "submitted",
      metadata: { customer_type: "indian", doc_count: 2 },
      created_at: "2026-11-28T10:00:00.000Z",
    },
    {
      id: "log-new",
      actor_role: "admin",
      action: "approved",
      metadata: { decision: "approved", has_reason: false },
      created_at: "2026-11-28T12:30:45.000Z",
    },
    {
      id: "log-mid",
      actor_role: "admin",
      action: "handover_blocked",
      metadata: { booking_reference: "DYD-TEST-99", reason_code: "customer_not_verified" },
      created_at: "2026-11-28T11:15:00.000Z",
    },
  ]);

  assert.equal(entries.length, 3);
  assert.equal(entries[0].id, "log-new");
  assert.equal(entries[0].actionLabel, "KYC Approved & Verified");
  assert.equal(entries[0].actorRoleLabel, "Admin");
  assert.equal(entries[0].outcome, "approved");
  assert.equal(entries[0].formattedTimestamp, "2026-11-28 12:30:45 UTC");

  assert.equal(entries[1].id, "log-mid");
  assert.equal(entries[1].actionLabel, "Vehicle Handover Blocked");
  assert.ok(entries[1].summary.includes("Booking: DYD-TEST-99"));
  assert.ok(entries[1].summary.includes("Reason: customer not verified"));

  assert.equal(entries[2].id, "log-old");
  assert.equal(entries[2].actorRoleLabel, "Customer");
  assert.ok(entries[2].summary.includes("Documents attached: 2"));
});

test("2. Loading, error, and empty states resolve accurately", () => {
  const loadingState = resolveKycAuditTimelineState({ loading: true, error: null, rawLogs: [] });
  assert.equal(loadingState.kind, "loading");

  const errorState = resolveKycAuditTimelineState({
    loading: false,
    error: "Unable to load KYC details.",
    rawLogs: [],
  });
  assert.equal(errorState.kind, "error");
  assert.equal(errorState.message, "Unable to load KYC details.");

  const emptyState = resolveKycAuditTimelineState({ loading: false, error: null, rawLogs: [] });
  assert.equal(emptyState.kind, "empty");
  assert.equal(emptyState.message, "No KYC audit history recorded yet.");
});

test("3. Sensitive fields are strictly excluded from rendered timeline entries", () => {
  const sensitiveValues = [
    "kyc/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.enc",
    "123456789012",
    "ABCDE1234F",
    "UP3220201234567",
    "SUPER_SECRET_OAUTH_TOKEN",
    "data:application/pdf;base64,JVBERi0xLjc=",
    "MyPassword123!",
  ];

  const entries = buildKycAuditTimelineEntries([
    {
      id: "log-sec",
      actor_role: "admin",
      action: "document_viewed",
      metadata: {
        document_type: "indian_dl_front",
        storage_key: sensitiveValues[0],
        aadhaar: sensitiveValues[1],
        pan: sensitiveValues[2],
        dl_number: sensitiveValues[3],
        access_token: sensitiveValues[4],
        dataUrl: sensitiveValues[5],
        password: sensitiveValues[6],
      },
      created_at: "2026-11-28T13:00:00.000Z",
    },
  ]);

  const serialized = JSON.stringify(entries);
  assert.ok(serialized.includes("Document: indian dl front"));
  for (const secret of sensitiveValues) {
    assert.ok(!serialized.includes(secret), `Sensitive value must be excluded: ${secret}`);
  }
});

console.log(`\nALL ${passed}/3 ADMIN KYC AUDIT TIMELINE (L1) TESTS PASSED.`);
