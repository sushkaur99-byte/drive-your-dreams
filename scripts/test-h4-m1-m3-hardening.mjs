/**
 * Drive Your Dreams (DYD) — Phase 8, Step 4 (H4 + M1 + M3) Security Hardening Tests.
 * Verifies PostgreSQL SSL defaults, Helmet CSP directives, and uuid package removal.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import helmet from "helmet";
import {
  buildHelmetCspDirectives,
  buildPostgresPoolConfig,
  buildPostgresSslConfig,
  validateDatabaseUrl,
} from "../server/security.js";

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// 1. H4: Production always enforces rejectUnauthorized: true even if DB_SSL_REJECT_UNAUTHORIZED=false
await test("1. H4: Production PostgreSQL SSL always enforces rejectUnauthorized: true", () => {
  const prodDefault = buildPostgresSslConfig({
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://u:p@db.example.invalid:5432/postgres",
  });
  assert.deepEqual(prodDefault, { rejectUnauthorized: true });

  const prodOverrideAttempt = buildPostgresSslConfig({
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://u:p@db.example.invalid:5432/postgres",
    DB_SSL_REJECT_UNAUTHORIZED: "false",
    PGSSLMODE: "disable",
  });
  assert.deepEqual(prodOverrideAttempt, { rejectUnauthorized: true });
});

// 2. H4: Development remote DB defaults to rejectUnauthorized: true; explicit CA supported
await test("2. H4: Development remote DB defaults to rejectUnauthorized: true and supports explicit CA PEM", () => {
  const devRemote = buildPostgresSslConfig({
    NODE_ENV: "development",
    DATABASE_URL: "postgresql://u:p@db.example.invalid:5432/postgres",
  });
  assert.deepEqual(devRemote, { rejectUnauthorized: true });

  const devLocalDisable = buildPostgresSslConfig({
    NODE_ENV: "development",
    DATABASE_URL: "postgresql://u:p@localhost:5432/postgres",
    PGSSLMODE: "disable",
  });
  assert.equal(devLocalDisable, false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dyd-ssl-ca-"));
  try {
    const caFile = path.join(tmpDir, "ca.pem");
    fs.writeFileSync(caFile, "-----BEGIN CERTIFICATE-----\nSYNTHETIC\n-----END CERTIFICATE-----\n", "utf8");
    const withCa = buildPostgresSslConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://u:p@db.example.invalid:5432/postgres",
      DB_SSL_CA_PATH: caFile,
    });
    assert.equal(withCa.rejectUnauthorized, true);
    assert.ok(withCa.ca.includes("BEGIN CERTIFICATE"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// 3. M1: Production CSP forbids unsafe-eval, script unsafe-inline, and broad wildcards
await test("3. M1: Helmet CSP directives forbid unsafe-eval, script unsafe-inline, and wildcards", async () => {
  const prodDirectives = buildHelmetCspDirectives({ NODE_ENV: "production" });
  assert.deepEqual(prodDirectives.scriptSrc, ["'self'"]);
  assert.deepEqual(prodDirectives.objectSrc, ["'none'"]);
  assert.deepEqual(prodDirectives.upgradeInsecureRequests, []);
  const serialized = JSON.stringify(prodDirectives);
  assert.ok(!serialized.includes("unsafe-eval"));
  assert.ok(!serialized.includes('\"*\"'));

  const devDirectives = buildHelmetCspDirectives({ NODE_ENV: "development" });
  assert.equal(devDirectives.upgradeInsecureRequests, null);

  // Verify Helmet actually emits the Content-Security-Policy header on HTTP responses
  const app = express();
  app.use(helmet({ contentSecurityPolicy: { directives: prodDirectives }, crossOriginEmbedderPolicy: false }));
  app.get("/probe", (_req, res) => res.json({ ok: true }));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/probe`);
    const csp = res.headers.get("content-security-policy") || "";
    assert.ok(csp.includes("default-src 'self'"), "CSP must include default-src 'self'");
    assert.ok(csp.includes("script-src 'self'"), "CSP must include script-src 'self'");
    assert.ok(csp.includes("object-src 'none'"), "CSP must include object-src 'none'");
    assert.ok(!csp.includes("unsafe-eval"), "CSP must never include unsafe-eval");
  } finally {
    server.close();
  }
});

// 4. M3: uuid package removed and replaced by crypto.randomUUID()
await test("4. M3: uuid dependency is removed and server.js uses native crypto.randomUUID()", () => {
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  assert.equal(pkg.dependencies?.uuid, undefined, "uuid must not remain in package.json dependencies");
  assert.equal(pkg.devDependencies?.uuid, undefined, "uuid must not remain in package.json devDependencies");

  const serverSrc = fs.readFileSync("server.js", "utf8");
  assert.ok(!serverSrc.includes('from "uuid"'), "server.js must not import uuid");
  assert.ok(!serverSrc.includes("uuidv4("), "server.js must not call uuidv4()");
  assert.ok(serverSrc.includes("crypto.randomUUID()"), "server.js must use crypto.randomUUID()");

  const generated = crypto.randomUUID();
  assert.match(generated, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
});

// 5. DATABASE_URL normalization + validation prevents pg-connection-string 'base' fallback
await test("5. DATABASE_URL validator normalizes common formatting mistakes and strips overriding SSL query params", () => {
  const canonicalPooler =
    "postgresql://postgres.projref:SuperSecret123@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres";
  const recoverableInputs = [
    `${canonicalPooler}?ssl=true&sslmode=require`,
    `  ${canonicalPooler}  \n`,
    `"${canonicalPooler}"`,
    `'${canonicalPooler}'`,
    `\u201C${canonicalPooler}\u201D`,
    `\u2018${canonicalPooler}\u2019`,
    `DATABASE_URL=${canonicalPooler}`,
    `  DATABASE_URL="${canonicalPooler}"  `,
    `\u200B${canonicalPooler}`,
  ];

  for (const input of recoverableInputs) {
    const ssl = buildPostgresSslConfig({ NODE_ENV: "production", DATABASE_URL: input });
    assert.equal(ssl.rejectUnauthorized, true);
    assert.ok(ssl.ca && ssl.ca.includes("BEGIN CERTIFICATE"), "Normalized Supabase pooler URL must attach bundled root CA");

    const poolCfg = buildPostgresPoolConfig({ NODE_ENV: "production", DATABASE_URL: input }, ssl);
    assert.ok(!poolCfg.connectionString.includes("ssl="), "ssl query param must be stripped");
    assert.ok(!poolCfg.connectionString.includes("sslmode="), "sslmode query param must be stripped");
    const parsed = new URL(poolCfg.connectionString);
    assert.equal(parsed.hostname, "aws-1-ap-southeast-1.pooler.supabase.com");
    assert.equal(parsed.port, "6543");
  }

  const validLocal = validateDatabaseUrl("postgres://postgres:localpass@localhost:5432/dyd");
  assert.equal(validLocal.parsed.hostname, "localhost");
  assert.equal(validLocal.parsed.port, "5432");
});

await test("6. DATABASE_URL validator rejects genuinely malformed URIs without leaking secrets", () => {
  const secretToken = "SuperSecretToken999";
  const secretUser = "secret_user_xyz";
  const malformedCases = [
    `"postgresql://${secretUser}:${secretToken}@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres`,
    `postgresql://${secretUser}:${secretToken}@aws-1-ap-southeast-1.pooler.supabase.com:6543/post gres`,
    `${secretUser}:${secretToken}@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres`,
    `https://${secretUser}:${secretToken}@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres`,
    `postgresql://${secretUser}:${secretToken}@base:5432/postgres`,
    `postgresql://${secretUser}:${secretToken}@singlelabel:5432/postgres`,
    `postgresql://${secretUser}:${secretToken}@aws-1-ap-southeast-1.pooler.supabase.com:notaport/postgres`,
    `postgresql://${secretUser}:${secretToken}@aws-1-ap-southeast-1.pooler.supabase.com:99999/postgres`,
    "   ",
    "",
  ];

  for (const bad of malformedCases) {
    assert.throws(
      () => buildPostgresPoolConfig({ NODE_ENV: "production", DATABASE_URL: bad }, { rejectUnauthorized: true }),
      (err) => {
        assert.equal(err.code, "INVALID_DATABASE_URL");
        assert.ok(!err.message.includes(secretToken), "Error must never leak password");
        assert.ok(!err.message.includes(secretUser), "Error must never leak username");
        assert.ok(!err.message.includes("pooler.supabase.com"), "Error must never leak connection URI");
        return true;
      }
    );
  }
});

console.log(`\nALL ${passed}/6 PHASE 8 STEP 4 (H4 + M1 + M3 + DB URL VALIDATION) TESTS PASSED.`);
