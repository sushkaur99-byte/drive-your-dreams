/**
 * Drive Your Dreams (DYD) — Promotional Offers Engine & API Verification Tests.
 *
 * Verifies:
 * 1. Zero fake offers are returned by default.
 * 2. Valid active percentage & flat offers pass evaluation with full metadata.
 * 3. Expired, not-yet-started, inactive, and malformed offers are strictly excluded.
 * 4. GET /api/offers returns HTTP 200 with truthful empty active offers array.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import { evaluatePromotionalOffer, getActivePromotionalOffers } from "../server/offers.js";

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const FIXED_NOW = new Date("2026-12-01T12:00:00.000Z");

await test("1. Default promotional offers list is empty (never invents campaigns)", () => {
  const result = getActivePromotionalOffers([], { now: FIXED_NOW });
  assert.deepEqual(result, []);
});

await test("2. Valid active percentage and flat offers are accepted with complete metadata", () => {
  const active = getActivePromotionalOffers(
    [
      {
        id: "winter-2026",
        title: "Winter Lucknow Privilege",
        description: "Verified seasonal discount on multi-day chauffeur bookings.",
        discountType: "percentage",
        discountValue: 10,
        validFrom: "2026-11-15T00:00:00.000Z",
        validUntil: "2026-12-31T23:59:59.000Z",
        minBookingAmount: 15000,
        eligibilityConditions: ["Minimum 2-day booking", "Valid for Lucknow pickups"],
        termsAndConditions: ["Cannot be combined with corporate contracts."],
        isActive: true,
      },
      {
        id: "flat-airport",
        title: "Airport Transfer Credit",
        description: "Flat savings on Amausi Airport luxury transfers.",
        discountType: "flat",
        discountValue: 1000,
        validFrom: "2026-12-01T00:00:00.000Z",
        validUntil: "2026-12-15T23:59:59.000Z",
        minBookingAmount: null,
        eligibilityConditions: ["Applies to airport pickup/drop"],
        termsAndConditions: ["Subject to vehicle availability."],
        isActive: true,
      },
    ],
    { now: FIXED_NOW }
  );

  assert.equal(active.length, 2);
  assert.equal(active[0].discountType, "percentage");
  assert.equal(active[0].discountValue, 10);
  assert.equal(active[0].minBookingAmount, 15000);
  assert.equal(active[1].discountType, "flat");
  assert.equal(active[1].minBookingAmount, null);
});

await test("3. Expired, future, inactive, and invalid offers are strictly rejected", () => {
  const candidates = [
    // Expired
    {
      id: "expired-1",
      title: "Expired Promo",
      description: "Ended yesterday.",
      discountType: "percentage",
      discountValue: 15,
      validFrom: "2026-11-01T00:00:00.000Z",
      validUntil: "2026-11-30T23:59:59.000Z",
      isActive: true,
    },
    // Future (not yet started)
    {
      id: "future-1",
      title: "Future Promo",
      description: "Starts next week.",
      discountType: "flat",
      discountValue: 500,
      validFrom: "2026-12-10T00:00:00.000Z",
      validUntil: "2026-12-31T23:59:59.000Z",
      isActive: true,
    },
    // Inactive
    {
      id: "inactive-1",
      title: "Paused Promo",
      description: "Manually disabled.",
      discountType: "flat",
      discountValue: 500,
      validFrom: "2026-11-01T00:00:00.000Z",
      validUntil: "2026-12-31T23:59:59.000Z",
      isActive: false,
    },
    // Invalid percentage > 100
    {
      id: "bad-pct",
      title: "Invalid Percentage",
      description: "Over 100%",
      discountType: "percentage",
      discountValue: 150,
      validFrom: "2026-11-01T00:00:00.000Z",
      validUntil: "2026-12-31T23:59:59.000Z",
      isActive: true,
    },
  ];

  for (const c of candidates) {
    assert.equal(evaluatePromotionalOffer(c, FIXED_NOW), null);
  }
  assert.deepEqual(getActivePromotionalOffers(candidates, { now: FIXED_NOW }), []);
});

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

await test("4. GET /api/offers returns HTTP 200 with truthful empty offers array", async () => {
  const port = await getFreePort();
  const cleanEnv = { ...process.env, PORT: String(port), NODE_ENV: "development" };
  delete cleanEnv.DATABASE_URL;
  delete cleanEnv.VERCEL;
  delete cleanEnv.DYD_NO_LISTEN;

  const child = spawn(process.execPath, ["server.js"], {
    cwd: process.cwd(),
    env: cleanEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    const baseUrl = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 10000;
    let ready = false;
    while (Date.now() < deadline) {
      try {
        const probe = await fetch(`${baseUrl}/api/health`);
        if (probe.status > 0) {
          ready = true;
          break;
        }
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(ready, true, "Local test server failed to start");

    const res = await fetch(`${baseUrl}/api/offers`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(body.offers, []);
    assert.equal(body.rewardsProgrammeStatus, "coming_soon");
    assert.ok(typeof body.evaluatedAt === "string" && !Number.isNaN(new Date(body.evaluatedAt).getTime()));
  } finally {
    child.kill();
  }
});

console.log(`\nALL ${passed}/4 PROMOTIONAL OFFERS TESTS PASSED.`);
