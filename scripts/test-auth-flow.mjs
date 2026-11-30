/**
 * Drive Your Dreams (DYD) — Customer Authentication & DB Fail-Closed Regression Suite.
 *
 * Verifies:
 * 1. Vercel / Production fail-closed behavior when DATABASE_URL is missing or DB_SSL_CA_PATH is invalid
 *    (returns 503 instead of silent in-memory fallback / misleading 401 or fake 201).
 * 2. Full customer signup, duplicate-email 409 guard, session persistence (/api/auth/me),
 *    malformed-cookie safety, logout + revocation, invalid-credentials 401, and valid login.
 * 3. Unknown /api/* route returns JSON 404.
 *
 * Uses strictly ephemeral local servers and synthetic test data. Never touches Production.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function startServer(envOverrides) {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  // Strip DATABASE_URL / VERCEL / DB_SSL_CA_PATH from inherited env unless explicitly passed
  const cleanEnv = { ...process.env };
  delete cleanEnv.DATABASE_URL;
  delete cleanEnv.VERCEL;
  delete cleanEnv.DB_SSL_CA_PATH;
  delete cleanEnv.DB_SSL_CA_CERT;
  delete cleanEnv.DYD_NO_LISTEN;

  const child = spawn(process.execPath, ["server.js"], {
    cwd: process.cwd(),
    env: {
      ...cleanEnv,
      PORT: String(port),
      ...envOverrides,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });

  // Wait for server to accept HTTP connections
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited early with code ${child.exitCode}: ${stderr}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.status > 0) {
        return { baseUrl, child, getStderr: () => stderr };
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  child.kill();
  throw new Error(`Server did not start in time: ${stderr}`);
}

function stopServer(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) return resolve();
    child.once("exit", () => resolve());
    child.kill();
    setTimeout(() => resolve(), 2000);
  });
}

function extractSessionCookie(res) {
  const setCookie = res.headers.get("set-cookie") || "";
  const match = setCookie.match(/dyd_session=([^;]+)/);
  return match ? `dyd_session=${match[1]}` : "";
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// ============================================================================
// Suite A: Fail-closed when NODE_ENV=production & DATABASE_URL is missing
// ============================================================================
const prodMissingDb = await startServer({ NODE_ENV: "production", DATABASE_URL: "" });
try {
  await test("A1. Production without DATABASE_URL: GET /api/health returns 503 degraded (not_configured)", async () => {
    const res = await fetch(`${prodMissingDb.baseUrl}/api/health`);
    const body = await res.json();
    assert.equal(res.status, 503);
    assert.equal(body.status, "degraded");
    assert.equal(body.database, "not_configured");
  });

  await test("A2. Production without DATABASE_URL: POST /api/auth/login returns 503 (never misleading 401)", async () => {
    const res = await fetch(`${prodMissingDb.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "test@example.invalid", password: "Password123!" }),
    });
    const body = await res.json();
    assert.equal(res.status, 503);
    assert.match(body.error, /temporarily unavailable/i);
  });

  await test("A3. Production without DATABASE_URL: POST /api/auth/register returns 503 (never fake 201)", async () => {
    const res = await fetch(`${prodMissingDb.baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Test User",
        email: "newuser@example.invalid",
        phone: "9876543210",
        password: "Password123!",
      }),
    });
    assert.equal(res.status, 503);
  });

  await test("A4. Production without DATABASE_URL: GET /api/auth/me returns 503", async () => {
    const res = await fetch(`${prodMissingDb.baseUrl}/api/auth/me`);
    assert.equal(res.status, 503);
  });
} finally {
  await stopServer(prodMissingDb.child);
}

// ============================================================================
// Suite B: Fail-closed when DATABASE_URL is set but DB_SSL_CA_PATH is invalid
// ============================================================================
const brokenCaDb = await startServer({
  NODE_ENV: "development",
  DATABASE_URL: "postgresql://user:pass@db.example.invalid:6543/postgres",
  DB_SSL_CA_PATH: "/nonexistent/path/to/supabase-ca.crt",
});
try {
  await test("B1. Invalid DB_SSL_CA_PATH: GET /api/health returns 503 init_failed with sanitized diagnostic", async () => {
    const res = await fetch(`${brokenCaDb.baseUrl}/api/health`);
    const body = await res.json();
    assert.equal(res.status, 503);
    assert.equal(body.database, "init_failed");
    assert.equal(body.errorCode, "ENOENT");
    assert.equal(body.reason, "DB_SSL_CA_PATH is invalid or unreadable.");
    assert.ok(!JSON.stringify(body).includes("/nonexistent/"), "Must never leak filesystem path");
  });

  await test("B2. Invalid DB_SSL_CA_PATH: POST /api/auth/login returns 503 (never misleading 401)", async () => {
    const res = await fetch(`${brokenCaDb.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "test@example.invalid", password: "Password123!" }),
    });
    assert.equal(res.status, 503);
  });
} finally {
  await stopServer(brokenCaDb.child);
}

// ============================================================================
// Suite B3: Malformed DATABASE_URL returns sanitized INVALID_DATABASE_URL on Preview, omitted on Production
// ============================================================================
const malformedDb = await startServer({
  NODE_ENV: "production",
  VERCEL_ENV: "preview",
  DATABASE_URL: "https://secret_user:secret_pass@example.invalid/postgres",
});
try {
  await test("B3. Preview malformed DATABASE_URL: GET /api/health returns INVALID_DATABASE_URL without leaking secrets", async () => {
    const res = await fetch(`${malformedDb.baseUrl}/api/health`);
    const body = await res.json();
    assert.equal(res.status, 503);
    assert.equal(body.database, "init_failed");
    assert.equal(body.errorCode, "INVALID_DATABASE_URL");
    assert.equal(body.reason, "DATABASE_URL must start with postgres:// or postgresql://.");
    const serialized = JSON.stringify(body);
    assert.ok(!serialized.includes("secret_user"));
    assert.ok(!serialized.includes("secret_pass"));
    assert.ok(!serialized.includes("example.invalid"));
  });
} finally {
  await stopServer(malformedDb.child);
}

const prodMalformedDb = await startServer({
  NODE_ENV: "production",
  VERCEL_ENV: "production",
  DATABASE_URL: "https://secret_user:secret_pass@example.invalid/postgres",
});
try {
  await test("B4. Production malformed DATABASE_URL: GET /api/health omits errorCode and reason", async () => {
    const res = await fetch(`${prodMalformedDb.baseUrl}/api/health`);
    const body = await res.json();
    assert.equal(res.status, 503);
    assert.equal(body.database, "init_failed");
    assert.equal(body.errorCode, undefined);
    assert.equal(body.reason, undefined);
  });
} finally {
  await stopServer(prodMalformedDb.child);
}

// ============================================================================
// Suite C: Full customer auth lifecycle in local dev mode (no DB configured)
// ============================================================================
const devSrv = await startServer({ NODE_ENV: "development", DATABASE_URL: "" });
try {
  const testEmail = `dyd.test.${Date.now()}@example.invalid`;
  const testPassword = "ValidPassword!2026";
  let sessionCookie = "";

  await test("C1. Unknown /api/* route returns JSON 404", async () => {
    const res = await fetch(`${devSrv.baseUrl}/api/nonexistent-route`);
    const body = await res.json();
    assert.equal(res.status, 404);
    assert.equal(body.error, "API endpoint not found");
  });

  await test("C2. Local dev without DATABASE_URL: GET /api/health returns 200 in_memory_mode", async () => {
    const res = await fetch(`${devSrv.baseUrl}/api/health`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.database, "in_memory_mode");
  });

  await test("C3. POST /api/auth/register creates customer, sets HttpOnly cookie, strips password_hash", async () => {
    const res = await fetch(`${devSrv.baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Synthetic Tester",
        email: testEmail,
        phone: "9876543210",
        password: testPassword,
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.user.email, testEmail);
    assert.equal(body.user.password_hash, undefined);
    const rawSetCookie = res.headers.get("set-cookie") || "";
    assert.match(rawSetCookie, /HttpOnly/i);
    assert.match(rawSetCookie, /SameSite=Lax/i);
    sessionCookie = extractSessionCookie(res);
    assert.ok(sessionCookie.startsWith("dyd_session="));
  });

  await test("C4. Duplicate POST /api/auth/register returns 409 Conflict", async () => {
    const res = await fetch(`${devSrv.baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Synthetic Tester",
        email: testEmail,
        phone: "9876543210",
        password: testPassword,
      }),
    });
    assert.equal(res.status, 409);
  });

  await test("C5. GET /api/auth/me persists authenticated session (even alongside malformed cookies)", async () => {
    const res = await fetch(`${devSrv.baseUrl}/api/auth/me`, {
      headers: { Cookie: `malformed=%E0%A4%A; ${sessionCookie}` },
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.authenticated, true);
    assert.equal(body.user.email, testEmail);
  });

  await test("C6. POST /api/auth/logout revokes session and clears cookie", async () => {
    const res = await fetch(`${devSrv.baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: sessionCookie },
    });
    assert.equal(res.status, 200);
    const setCookie = res.headers.get("set-cookie") || "";
    assert.match(setCookie, /Max-Age=0/i);

    const after = await fetch(`${devSrv.baseUrl}/api/auth/me`, {
      headers: { Cookie: sessionCookie },
    });
    const afterBody = await after.json();
    assert.equal(after.status, 200);
    assert.equal(afterBody.authenticated, false);
    assert.equal(afterBody.user, null);
  });

  await test("C7. POST /api/auth/login with wrong password returns 401", async () => {
    const res = await fetch(`${devSrv.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: testEmail, password: "WrongPassword!999", rememberMe: false }),
    });
    const body = await res.json();
    assert.equal(res.status, 401);
    assert.equal(body.error, "Invalid email address or password.");
  });

  await test("C8. POST /api/auth/login with valid credentials returns 200 and new working session", async () => {
    const res = await fetch(`${devSrv.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: testEmail, password: testPassword, rememberMe: true }),
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.user.email, testEmail);
    const newCookie = extractSessionCookie(res);
    assert.ok(newCookie && newCookie !== sessionCookie);

    const me = await fetch(`${devSrv.baseUrl}/api/auth/me`, {
      headers: { Cookie: newCookie },
    });
    const meBody = await me.json();
    assert.equal(me.status, 200);
    assert.equal(meBody.authenticated, true);
    assert.equal(meBody.user.email, testEmail);
  });
} finally {
  await stopServer(devSrv.child);
}

console.log(`\nALL ${passed}/16 AUTH & DB FAIL-CLOSED TESTS PASSED.`);
