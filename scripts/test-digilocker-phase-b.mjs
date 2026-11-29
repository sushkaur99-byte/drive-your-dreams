/**
 * DigiLocker Phase B, Step 2 — Credential-Independent Security & Architecture Tests.
 * Runs purely in-memory with a stateful mock DB adapter; zero real DB or storage writes.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  DIGILOCKER_OAUTH_CALLBACK_ENABLED,
  consumeOAuthStateRecord,
  createOAuthStateRecord,
  generateOAuthState,
  generatePkcePair,
  getDigiLockerReadiness,
  hashOAuthState,
  validateCallbackPreconditions,
  verifyCustomerBookingOwnership,
} from "../server/digilocker.js";
import {
  decryptSecretString,
  encryptSecretString,
  evaluateBookingHandoverKycEligibility,
  parseAndValidateKycUpload,
} from "../server/kyc-storage.js";

const originalKey = process.env.KYC_ENCRYPTION_KEY;
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// In-memory mock PostgreSQL adapter mimicking kyc_oauth_states and bookings
function createMockDb({ bookings = [] } = {}) {
  const oauthStates = [];
  return {
    oauthStates,
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, " ").trim();

      if (normalized.startsWith("INSERT INTO kyc_oauth_states")) {
        const [customer_id, state_hash, code_verifier_encrypted, booking_reference, expires_at] = params;
        const row = {
          id: crypto.randomUUID(),
          customer_id,
          state_hash,
          code_verifier_encrypted,
          booking_reference,
          expires_at,
          used_at: null,
          created_at: new Date().toISOString(),
        };
        oauthStates.push(row);
        return { rows: [row] };
      }

      if (normalized.startsWith("UPDATE kyc_oauth_states SET used_at = NOW()")) {
        const [state_hash, customer_id] = params;
        const now = Date.now();
        const match = oauthStates.find(
          (r) =>
            r.state_hash === state_hash &&
            String(r.customer_id) === String(customer_id) &&
            r.used_at === null &&
            new Date(r.expires_at).getTime() > now
        );
        if (!match) return { rows: [] };
        match.used_at = new Date().toISOString();
        return { rows: [{ ...match }] };
      }

      if (normalized.startsWith("SELECT customer_id, used_at, expires_at FROM kyc_oauth_states")) {
        const [state_hash] = params;
        const match = oauthStates.find((r) => r.state_hash === state_hash);
        return { rows: match ? [{ ...match }] : [] };
      }

      if (normalized.includes("FROM bookings WHERE UPPER(booking_reference)")) {
        const [ref] = params;
        const match = bookings.find((b) => String(b.booking_reference).toUpperCase() === String(ref).toUpperCase());
        return { rows: match ? [{ ...match }] : [] };
      }

      throw new Error(`Unexpected SQL in mock DB: ${normalized}`);
    },
  };
}

try {
  // 1. PKCE generation & verifier AES-256-GCM encryption/decryption
  await test("1. PKCE S256 generation and AES-256-GCM verifier encryption/decryption", () => {
    const pkce = generatePkcePair();
    assert.equal(pkce.codeChallengeMethod, "S256");
    assert.ok(pkce.codeVerifier.length >= 43);
    const expectedChallenge = crypto.createHash("sha256").update(pkce.codeVerifier, "ascii").digest("base64url");
    assert.equal(pkce.codeChallenge, expectedChallenge);

    const enc = encryptSecretString(pkce.codeVerifier);
    assert.ok(enc.startsWith("v1:"));
    assert.notEqual(enc, pkce.codeVerifier);
    assert.equal(decryptSecretString(enc), pkce.codeVerifier);
  });

  // 2. State creation, SHA-256 hashing, TTL clamping, single-use consumption, replay & expiry rejection
  await test("2. OAuth state creation, single-use consumption, replay rejection, and expiry rejection", async () => {
    const db = createMockDb();
    const custId = crypto.randomUUID();

    // TTL > 30 min must be clamped to <= 30 min
    const created = await createOAuthStateRecord(db, {
      customerId: custId,
      bookingReference: "DYD-TEST-001",
      ttlMinutes: 120,
    });
    assert.equal(created.stateHash, hashOAuthState(created.state));
    assert.equal(db.oauthStates.length, 1);
    assert.ok(db.oauthStates[0].code_verifier_encrypted.startsWith("v1:"));
    const ttlMs = new Date(created.expiresAt).getTime() - Date.now();
    assert.ok(ttlMs <= 30 * 60 * 1000 + 2000 && ttlMs > 29 * 60 * 1000);

    // First consumption succeeds and decrypts verifier
    const first = await consumeOAuthStateRecord(db, {
      rawState: created.state,
      authenticatedCustomerId: custId,
    });
    assert.equal(first.ok, true);
    assert.equal(first.bookingReference, "DYD-TEST-001");
    assert.equal(
      crypto.createHash("sha256").update(first.codeVerifier, "ascii").digest("base64url"),
      created.codeChallenge
    );

    // Second consumption (replay) must return uniform external 400 error while preserving internalReason
    const replay = await consumeOAuthStateRecord(db, {
      rawState: created.state,
      authenticatedCustomerId: custId,
    });
    assert.equal(replay.ok, false);
    assert.equal(replay.status, 400);
    assert.equal(replay.code, "INVALID_OR_EXPIRED_OAUTH_STATE");
    assert.equal(replay.internalReason, "state_replayed");

    // Expired state must return uniform external 400 error while preserving internalReason
    const createdExp = await createOAuthStateRecord(db, { customerId: custId, ttlMinutes: 5 });
    db.oauthStates[1].expires_at = new Date(Date.now() - 60_000).toISOString();
    const expired = await consumeOAuthStateRecord(db, {
      rawState: createdExp.state,
      authenticatedCustomerId: custId,
    });
    assert.equal(expired.ok, false);
    assert.equal(expired.status, 400);
    assert.equal(expired.code, "INVALID_OR_EXPIRED_OAUTH_STATE");
    assert.equal(expired.internalReason, "state_expired");
  });

  // 3. Customer & booking ownership enforcement
  await test("3. Customer/booking ownership enforcement & cross-customer state rejection", async () => {
    const custA = crypto.randomUUID();
    const custB = crypto.randomUUID();
    const db = createMockDb({
      bookings: [
        { id: crypto.randomUUID(), booking_reference: "DYD-OWN-001", customer_id: custA, customer_email: "a@example.invalid" },
      ],
    });

    const ownOk = await verifyCustomerBookingOwnership(db, {
      customerId: custA,
      customerEmail: "a@example.invalid",
      bookingReference: "DYD-OWN-001",
    });
    assert.equal(ownOk.ok, true);
    assert.equal(ownOk.bookingReference, "DYD-OWN-001");

    const otherBlocked = await verifyCustomerBookingOwnership(db, {
      customerId: custB,
      customerEmail: "b@example.invalid",
      bookingReference: "DYD-OWN-001",
    });
    assert.equal(otherBlocked.ok, false);
    assert.equal(otherBlocked.status, 403);
    assert.equal(otherBlocked.code, "BOOKING_OWNERSHIP_MISMATCH");

    // Cross-customer OAuth state consumption must return uniform external 400 error (no existence oracle)
    const stateA = await createOAuthStateRecord(db, { customerId: custA, bookingReference: "DYD-OWN-001" });
    const crossConsume = await consumeOAuthStateRecord(db, {
      rawState: stateA.state,
      authenticatedCustomerId: custB,
    });
    assert.equal(crossConsume.ok, false);
    assert.equal(crossConsume.status, 400);
    assert.equal(crossConsume.code, "INVALID_OR_EXPIRED_OAUTH_STATE");
    assert.equal(crossConsume.internalReason, "customer_mismatch");
  });

  // 4. Missing credential / endpoint fail-closed behavior
  await test("4. Missing credentials/endpoints fail closed; callback disabled until official spec", () => {
    assert.equal(DIGILOCKER_OAUTH_CALLBACK_ENABLED, false);
    const empty = getDigiLockerReadiness({});
    assert.equal(empty.configured, false);
    assert.equal(empty.credentialsConfigured, false);
    assert.equal(empty.endpointsConfigured, false);
    assert.equal(empty.callbackEnabled, false);
    assert.equal(empty.sandboxReady, false);
    assert.equal(empty.status, "unavailable");
    assert.equal(empty.autoApprovalEnabled, false);
    assert.ok(empty.missingKeys.includes("DIGILOCKER_CLIENT_ID"));
    assert.ok(empty.missingKeys.includes("DIGILOCKER_CLIENT_SECRET"));
    assert.ok(empty.missingKeys.includes("DIGILOCKER_REDIRECT_URI"));
  });

  // 5. Invalid callback / state rejection
  await test("5. Invalid callback parameters, unauthenticated callback, and disabled callback rejected", () => {
    // Disabled by default -> 503
    const unconfigured = validateCallbackPreconditions({
      query: { code: "dummy", state: generateOAuthState().state },
      authenticatedUser: { id: crypto.randomUUID() },
      readiness: getDigiLockerReadiness({}),
    });
    assert.equal(unconfigured.ok, false);
    assert.equal(unconfigured.status, 503);
    assert.equal(unconfigured.code, "DIGILOCKER_UNAVAILABLE");

    // Even with a mock-enabled readiness object, missing auth -> 401
    const fakeEnabledReadiness = { configured: true, callbackEnabled: true };
    const unauth = validateCallbackPreconditions({
      query: { code: "dummy", state: generateOAuthState().state },
      authenticatedUser: null,
      readiness: fakeEnabledReadiness,
    });
    assert.equal(unauth.ok, false);
    assert.equal(unauth.status, 401);

    // Missing code/state -> 400
    const missingParams = validateCallbackPreconditions({
      query: { state: "" },
      authenticatedUser: { id: crypto.randomUUID() },
      readiness: fakeEnabledReadiness,
    });
    assert.equal(missingParams.ok, false);
    assert.equal(missingParams.status, 400);

    // Provider consent denial -> 400
    const denied = validateCallbackPreconditions({
      query: { error: "access_denied" },
      authenticatedUser: { id: crypto.randomUUID() },
      readiness: fakeEnabledReadiness,
    });
    assert.equal(denied.ok, false);
    assert.equal(denied.status, 400);
    assert.equal(denied.code, "DIGILOCKER_CONSENT_DENIED");
  });

  // 6. Zero token or secret leakage in readiness responses
  await test("6. Zero secret or credential leakage in readiness payloads", () => {
    const dummySecret = "SUPER_SECRET_DO_NOT_LEAK_998877";
    const dummyClientId = "CLIENT_ID_DO_NOT_LEAK_112233";
    const dummyRedirect = "https://example.invalid/api/kyc/digilocker/callback";
    const readiness = getDigiLockerReadiness({
      NODE_ENV: "production",
      DIGILOCKER_CLIENT_ID: dummyClientId,
      DIGILOCKER_CLIENT_SECRET: dummySecret,
      DIGILOCKER_REDIRECT_URI: dummyRedirect,
    });
    const serialized = JSON.stringify(readiness);
    assert.ok(!serialized.includes(dummySecret));
    assert.ok(!serialized.includes(dummyClientId));
    assert.ok(!serialized.includes(dummyRedirect));
    assert.equal(readiness.configured, false); // Still fail-closed (no endpoints & callback disabled)
  });

  // 7. Manual KYC fallback remains fully functional
  await test("7. Manual KYC upload validation & handover gate remain functional", () => {
    const validPdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF", "ascii");
    const dataUrl = `data:application/pdf;base64,${validPdf.toString("base64")}`;
    const parsed = parseAndValidateKycUpload(dataUrl);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.mimeType, "application/pdf");

    const eligible = evaluateBookingHandoverKycEligibility({
      bookingStatus: "confirmed",
      nextStatus: "active",
      bookingReturnDate: "2035-06-12",
      customerKycVerified: true,
      kycProfile: { customer_type: "indian", status: "approved", dl_expiry_date: "2036-12-31" },
    });
    assert.equal(eligible.allowed, true);
  });

  console.log(`\nALL ${passed}/7 DIGILOCKER PHASE B TESTS PASSED.`);
} finally {
  if (originalKey === undefined) {
    delete process.env.KYC_ENCRYPTION_KEY;
  } else {
    process.env.KYC_ENCRYPTION_KEY = originalKey;
  }
}
