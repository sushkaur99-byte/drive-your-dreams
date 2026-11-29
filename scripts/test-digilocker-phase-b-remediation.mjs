/**
 * DigiLocker Phase B, Step 4A — Security Remediation Verification Suite.
 * Tests all 10 required security controls using an isolated in-memory Express harness
 * and synthetic values only (zero real DB writes, zero real secrets/tokens).
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import morgan from "morgan";
import {
  buildAllowedCorsOrigins,
  createKeyedRateLimiter,
  isCorsOriginAllowed,
  noStoreMiddleware,
  sanitizeRequestLogUrl,
  setNoStoreHeaders,
} from "../server/security.js";
import {
  consumeOAuthStateRecord,
  createOAuthStateRecord,
  getDigiLockerReadiness,
  validateCallbackPreconditions,
  verifyCustomerBookingOwnership,
} from "../server/digilocker.js";
import {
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

const capturedLogs = [];
const allowedDevOrigins = buildAllowedCorsOrigins({ NODE_ENV: "development", PORT: "3000" });
const startLimiter = createKeyedRateLimiter({ maxAttempts: 3, windowMs: 60_000 });
const callbackLimiter = createKeyedRateLimiter({ maxAttempts: 3, windowMs: 60_000 });

let dbQueryCount = 0;
const spyDb = {
  async query() {
    dbQueryCount += 1;
    return { rows: [] };
  },
};

const app = express();
app.use(express.json());
app.use(
  cors({
    origin(origin, cb) {
      return cb(null, isCorsOriginAllowed(origin, allowedDevOrigins));
    },
    credentials: true,
  })
);
morgan.token("safe-url", (req) => sanitizeRequestLogUrl(req));
app.use(
  morgan(":method :safe-url :status", {
    stream: {
      write(line) {
        capturedLogs.push(line.trim());
      },
    },
  })
);

// Mirror server.js DigiLocker start & callback security ordering
const fakeAuth = (req, res, next) => {
  const uid = req.headers["x-test-session-user"];
  if (!uid) return res.status(401).json({ error: "Auth required." });
  req.authUser = { id: String(uid), email: "synthetic@dyd-kyc-test.invalid" };
  return next();
};

app.post("/api/kyc/digilocker/start", noStoreMiddleware, fakeAuth, async (req, res) => {
  setNoStoreHeaders(res);
  const rate = startLimiter.check(`user:${req.authUser.id}`);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSec));
    return res.status(429).json({ error: "Rate limited", code: "RATE_LIMITED" });
  }
  const readiness = getDigiLockerReadiness({});
  if (!readiness.configured || !readiness.callbackEnabled) {
    return res.status(503).json({ error: readiness.message, code: "DIGILOCKER_UNAVAILABLE" });
  }
  await verifyCustomerBookingOwnership(spyDb, {
    customerId: req.authUser.id,
    customerEmail: req.authUser.email,
    bookingReference: req.body?.booking_reference,
  });
  return res.status(503).json({ code: "DIGILOCKER_UNAVAILABLE" });
});

app.get(
  "/api/kyc/digilocker/callback",
  noStoreMiddleware,
  (req, res, next) => {
    const rate = callbackLimiter.check(`ip:${req.ip || "127.0.0.1"}`);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      return res.status(429).json({ error: "Rate limited", code: "RATE_LIMITED" });
    }
    return next();
  },
  fakeAuth,
  (req, res) => {
    setNoStoreHeaders(res);
    const check = validateCallbackPreconditions({
      query: req.query || {},
      authenticatedUser: req.authUser,
      readiness: getDigiLockerReadiness({}),
    });
    return res.status(check.ok ? 503 : check.status).json({ error: check.error, code: check.code });
  }
);

app.get("/api/auth/me", (_req, res) => res.json({ authenticated: false }));

const server = await new Promise((resolve) => {
  const s = app.listen(0, "127.0.0.1", () => resolve(s));
});
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

try {
  // 1. Sensitive OAuth query values never appear in HTTP request logs
  await test("1. Sensitive OAuth code/state query values are redacted from Morgan logs", async () => {
    capturedLogs.length = 0;
    const synthCode = "SYNTH_AUTH_CODE_DO_NOT_LOG_987654";
    const synthState = "SYNTH_CSRF_STATE_DO_NOT_LOG_123456";
    const synthToken = "SYNTH_AUTH_TOKEN_DO_NOT_LOG_555555";

    await fetch(`${baseUrl}/api/kyc/digilocker/callback?code=${synthCode}&state=${synthState}`);
    await fetch(`${baseUrl}/api/auth/me?token=${synthToken}`);

    const allLogs = capturedLogs.join("\n");
    assert.ok(allLogs.includes("/api/kyc/digilocker/callback"), "Callback path should be logged");
    assert.ok(!allLogs.includes(synthCode), "Authorization code must NEVER appear in logs");
    assert.ok(!allLogs.includes(synthState), "OAuth state must NEVER appear in logs");
    assert.ok(!allLogs.includes(synthToken), "Auth query token must NEVER appear in logs");
    assert.ok(!allLogs.includes("?"), "Query string must be stripped on /api/kyc/* and /api/auth/*");
  });

  // 2. Approved CORS origin accepted
  await test("2. Approved local CORS origin is accepted with credentials", async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Origin: "http://localhost:3000" },
    });
    assert.equal(res.headers.get("access-control-allow-origin"), "http://localhost:3000");
    assert.equal(res.headers.get("access-control-allow-credentials"), "true");
  });

  // 3. Unknown CORS origin rejected
  await test("3. Unknown CORS origin is rejected (no Access-Control-Allow-Origin header)", async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Origin: "https://evil-attacker.invalid" },
    });
    assert.equal(res.headers.get("access-control-allow-origin"), null);
  });

  // 4. Wildcard origin never allowed with credentials (even if misconfigured in env)
  await test("4. Wildcard '*' origin is rejected even if supplied in ALLOWED_ORIGINS", () => {
    const prodOrigins = buildAllowedCorsOrigins({
      NODE_ENV: "production",
      ALLOWED_ORIGINS: "*, https://trusted.example.invalid",
    });
    assert.equal(prodOrigins.has("*"), false);
    assert.equal(isCorsOriginAllowed("*", prodOrigins), false);
    assert.equal(isCorsOriginAllowed("https://trusted.example.invalid", prodOrigins), true);
    assert.equal(isCorsOriginAllowed("http://localhost:3000", prodOrigins), false);
  });

  // 5. Cache-Control & Pragma headers on OAuth start/callback error responses
  await test("5. Cache-Control: no-store and Pragma: no-cache set on OAuth start & callback (including 401/503)", async () => {
    const unauthStart = await fetch(`${baseUrl}/api/kyc/digilocker/start`, { method: "POST" });
    assert.equal(unauthStart.status, 401);
    assert.equal(unauthStart.headers.get("cache-control"), "no-store, no-cache, must-revalidate, private");
    assert.equal(unauthStart.headers.get("pragma"), "no-cache");

    const unauthCb = await fetch(`${baseUrl}/api/kyc/digilocker/callback`);
    assert.equal(unauthCb.status, 401);
    assert.equal(unauthCb.headers.get("cache-control"), "no-store, no-cache, must-revalidate, private");
    assert.equal(unauthCb.headers.get("pragma"), "no-cache");

    const disabledStart = await fetch(`${baseUrl}/api/kyc/digilocker/start`, {
      method: "POST",
      headers: { "x-test-session-user": crypto.randomUUID(), "Content-Type": "application/json" },
      body: JSON.stringify({ booking_reference: "DYD-TEST-01" }),
    });
    assert.equal(disabledStart.status, 503);
    assert.equal(disabledStart.headers.get("cache-control"), "no-store, no-cache, must-revalidate, private");
    assert.equal(disabledStart.headers.get("pragma"), "no-cache");
  });

  // 6. Rate limiting for repeated OAuth start requests (per authenticated user)
  await test("6. Per-user rate limiting enforced on POST /api/kyc/digilocker/start", async () => {
    startLimiter.reset();
    const userId = crypto.randomUUID();
    const statuses = [];
    for (let i = 0; i < 4; i++) {
      const r = await fetch(`${baseUrl}/api/kyc/digilocker/start`, {
        method: "POST",
        headers: { "x-test-session-user": userId },
      });
      statuses.push(r.status);
    }
    assert.deepEqual(statuses, [503, 503, 503, 429]);
  });

  // 7. Rate limiting for callback requests (per IP)
  await test("7. IP-based rate limiting enforced on GET /api/kyc/digilocker/callback", async () => {
    callbackLimiter.reset();
    const statuses = [];
    for (let i = 0; i < 4; i++) {
      const r = await fetch(`${baseUrl}/api/kyc/digilocker/callback`, {
        headers: { "x-test-session-user": crypto.randomUUID() },
      });
      statuses.push(r.status);
    }
    assert.deepEqual(statuses, [503, 503, 503, 429]);
  });

  // 8. Disabled readiness returns 503 BEFORE any booking DB lookup
  await test("8. Disabled DigiLocker readiness returns 503 before any booking DB query", async () => {
    startLimiter.reset();
    dbQueryCount = 0;
    const res = await fetch(`${baseUrl}/api/kyc/digilocker/start`, {
      method: "POST",
      headers: { "x-test-session-user": crypto.randomUUID(), "Content-Type": "application/json" },
      body: JSON.stringify({ booking_reference: "DYD-PROBE-999" }),
    });
    assert.equal(res.status, 503);
    assert.equal(dbQueryCount, 0, "No DB query should execute when DigiLocker is disabled");
  });

  // 9. Uniform external OAuth state error responses (no state-existence oracle)
  await test("9. consumeOAuthStateRecord returns identical external error for unknown, expired, replayed, and mismatched states", async () => {
    const rows = [];
    const mockDb = {
      async query(sql, params) {
        const s = sql.replace(/\s+/g, " ").trim();
        if (s.startsWith("INSERT INTO kyc_oauth_states")) {
          const row = {
            id: crypto.randomUUID(),
            customer_id: params[0],
            state_hash: params[1],
            code_verifier_encrypted: params[2],
            booking_reference: params[3],
            expires_at: params[4],
            used_at: null,
            created_at: new Date().toISOString(),
          };
          rows.push(row);
          return { rows: [row] };
        }
        if (s.startsWith("UPDATE kyc_oauth_states SET used_at = NOW()")) {
          const match = rows.find(
            (r) => r.state_hash === params[0] && r.customer_id === params[1] && !r.used_at && new Date(r.expires_at).getTime() > Date.now()
          );
          if (!match) return { rows: [] };
          match.used_at = new Date().toISOString();
          return { rows: [{ ...match }] };
        }
        if (s.startsWith("SELECT customer_id, used_at, expires_at")) {
          const match = rows.find((r) => r.state_hash === params[0]);
          return { rows: match ? [{ ...match }] : [] };
        }
        return { rows: [] };
      },
    };

    const custA = crypto.randomUUID();
    const custB = crypto.randomUUID();
    const st1 = await createOAuthStateRecord(mockDb, { customerId: custA });
    await consumeOAuthStateRecord(mockDb, { rawState: st1.state, authenticatedCustomerId: custA }); // consume once

    const st2 = await createOAuthStateRecord(mockDb, { customerId: custA });
    rows[1].expires_at = new Date(Date.now() - 10_000).toISOString(); // expire

    const st3 = await createOAuthStateRecord(mockDb, { customerId: custA }); // valid for A, tested by B

    const cases = [
      await consumeOAuthStateRecord(mockDb, { rawState: "unknown_state_token_1234567890", authenticatedCustomerId: custA }),
      await consumeOAuthStateRecord(mockDb, { rawState: st1.state, authenticatedCustomerId: custA }), // replayed
      await consumeOAuthStateRecord(mockDb, { rawState: st2.state, authenticatedCustomerId: custA }), // expired
      await consumeOAuthStateRecord(mockDb, { rawState: st3.state, authenticatedCustomerId: custB }), // mismatched
    ];

    for (const c of cases) {
      assert.equal(c.ok, false);
      assert.equal(c.status, 400);
      assert.equal(c.code, "INVALID_OR_EXPIRED_OAUTH_STATE");
      assert.equal(c.error, cases[0].error);
    }
    assert.deepEqual(
      cases.map((c) => c.internalReason),
      ["unknown_state", "state_replayed", "state_expired", "customer_mismatch"]
    );
  });

  // 10. Existing Phase A manual KYC functionality remains unchanged
  await test("10. Phase A manual KYC upload validation and handover gate remain unchanged", () => {
    const validPdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF", "ascii");
    const parsed = parseAndValidateKycUpload(`data:application/pdf;base64,${validPdf.toString("base64")}`);
    assert.equal(parsed.ok, true);

    const allowed = evaluateBookingHandoverKycEligibility({
      bookingStatus: "confirmed",
      nextStatus: "active",
      bookingReturnDate: new Date(Date.UTC(2035, 5, 12)),
      customerKycVerified: true,
      kycProfile: { customer_type: "indian", status: "approved", dl_expiry_date: new Date(Date.UTC(2036, 11, 31)) },
    });
    assert.equal(allowed.allowed, true);
  });

  console.log(`\nALL ${passed}/10 PHASE B STEP 4A REMEDIATION TESTS PASSED.`);
} finally {
  server.close();
  if (originalKey === undefined) {
    delete process.env.KYC_ENCRYPTION_KEY;
  } else {
    process.env.KYC_ENCRYPTION_KEY = originalKey;
  }
}
