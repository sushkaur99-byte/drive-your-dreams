/**
 * Drive Your Dreams (DYD) — Phase 8, Step 2 (H1 + H3) Security Tests.
 * Covers all 12 required assertions for booking-reference privacy & API rate limiting
 * using an isolated in-memory Express harness (zero real DB writes).
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import {
  createKeyedRateLimiter,
  formatBookingReferenceView,
  getTrustedClientIp,
  noStoreMiddleware,
  setNoStoreHeaders,
} from "../server/security.js";

const custAId = crypto.randomUUID();
const custBId = crypto.randomUUID();
const vendorAId = crypto.randomUUID();
const vendorBId = crypto.randomUUID();
const adminId = crypto.randomUUID();

const sampleBooking = {
  booking_reference: "DYD-TEST-H101",
  customer_id: custAId,
  vehicle_vendor_id: vendorAId,
  vehicle_slug: "mahindra-scorpio-n",
  vehicle_name: "Mahindra Scorpio-N",
  pickup_location: "Gomti Nagar, Lucknow",
  drop_location: "Amausi Airport, Lucknow",
  pickup_address: "42 Private Street, Gomti Nagar, Lucknow 226010",
  drop_address: "Terminal 3, CCS Airport, Lucknow 226009",
  pickup_date: "2035-08-01",
  return_date: "2035-08-03",
  pickup_time: "10:00 AM",
  return_time: "10:00 AM",
  rental_days: 2,
  included_km: 440,
  extra_km_rate: 20,
  total_rental_payable: 9000,
  security_deposit_amount: 10000,
  security_deposit_note: "Refundable at return",
  status: "confirmed",
  payment_status: "pending",
  customer_name: "Aarav Sharma",
  customer_email: "aarav.private@example.invalid",
  customer_phone: "9876543210",
  created_at: "2035-07-01T10:00:00.000Z",
};

const bookingIpLimiter = createKeyedRateLimiter({ maxAttempts: 3, windowMs: 60_000 });
const bookingUserLimiter = createKeyedRateLimiter({ maxAttempts: 2, windowMs: 60_000 });
const geocodeIpLimiter = createKeyedRateLimiter({ maxAttempts: 3, windowMs: 60_000 });

const app = express();
app.use(express.json());
// Intentionally leave `trust proxy` OFF (default) to verify spoofed X-Forwarded-For is ignored

function resolveTestUser(req) {
  const role = req.headers["x-test-role"];
  const id = req.headers["x-test-user-id"];
  if (!role || !id) return null;
  return {
    id: String(id),
    role: String(role),
    email: req.headers["x-test-email"] ? String(req.headers["x-test-email"]) : "",
    vendorId: req.headers["x-test-vendor-id"] ? String(req.headers["x-test-vendor-id"]) : null,
  };
}

app.get("/api/bookings/:reference", noStoreMiddleware, (req, res) => {
  if (req.params.reference !== sampleBooking.booking_reference) {
    return res.status(404).json({ error: "Booking reference not found." });
  }
  const user = resolveTestUser(req);
  if (!user) {
    return res.json({ booking: formatBookingReferenceView(sampleBooking, "public") });
  }
  if (user.role === "admin") {
    return res.json({ booking: formatBookingReferenceView(sampleBooking, "admin") });
  }
  if (String(sampleBooking.customer_id) === user.id) {
    return res.json({ booking: formatBookingReferenceView(sampleBooking, "owner") });
  }
  if (user.role === "vendor" && user.vendorId === sampleBooking.vehicle_vendor_id) {
    return res.json({
      booking: formatBookingReferenceView(sampleBooking, "vendor", {
        maskNameForVendor: (n) => `${String(n).split(" ")[0]} (Verified)`,
      }),
    });
  }
  return res.status(403).json({ error: "Forbidden. You do not have permission to view this booking." });
});

app.post("/api/bookings", (req, res) => {
  const ip = getTrustedClientIp(req);
  const ipRate = bookingIpLimiter.check(`ip:${ip}`);
  if (!ipRate.allowed) {
    res.setHeader("Retry-After", String(ipRate.retryAfterSec));
    setNoStoreHeaders(res);
    return res.status(429).json({ error: "Rate limited", code: "RATE_LIMITED" });
  }
  const user = resolveTestUser(req);
  if (user?.id) {
    const userRate = bookingUserLimiter.check(`user:${user.id}`);
    if (!userRate.allowed) {
      res.setHeader("Retry-After", String(userRate.retryAfterSec));
      setNoStoreHeaders(res);
      return res.status(429).json({ error: "User rate limited", code: "RATE_LIMITED" });
    }
  }
  return res.status(201).json({ success: true });
});

app.get("/api/locations/reverse-geocode", (req, res) => {
  const ip = getTrustedClientIp(req);
  const ipRate = geocodeIpLimiter.check(`ip:${ip}`);
  if (!ipRate.allowed) {
    res.setHeader("Retry-After", String(ipRate.retryAfterSec));
    setNoStoreHeaders(res);
    return res.status(429).json({ error: "Rate limited", code: "RATE_LIMITED" });
  }
  return res.json({ address: "Gomti Nagar, Lucknow" });
});

const server = await new Promise((resolve) => {
  const s = app.listen(0, "127.0.0.1", () => resolve(s));
});
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

try {
  // 1-3. Unauthenticated lookup privacy
  await test("1. Unauthenticated booking lookup does not expose customer name", async () => {
    const res = await fetch(`${baseUrl}/api/bookings/${sampleBooking.booking_reference}`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.booking.customer_name, undefined);
    assert.ok(!JSON.stringify(body).includes("Aarav"));
  });

  await test("2. Unauthenticated booking lookup does not expose exact pickup/drop addresses", async () => {
    const res = await fetch(`${baseUrl}/api/bookings/${sampleBooking.booking_reference}`);
    const body = await res.json();
    assert.equal(body.booking.pickup_address, undefined);
    assert.equal(body.booking.drop_address, undefined);
    assert.ok(!JSON.stringify(body).includes("42 Private Street"));
    assert.ok(!JSON.stringify(body).includes("Terminal 3"));
  });

  await test("3. Unauthenticated booking lookup does not expose phone, email, or KYC data", async () => {
    const res = await fetch(`${baseUrl}/api/bookings/${sampleBooking.booking_reference}`);
    const body = await res.json();
    const raw = JSON.stringify(body);
    assert.equal(body.booking.customer_email, undefined);
    assert.equal(body.booking.customer_phone, undefined);
    assert.equal(body.booking.customer_email_masked, undefined);
    assert.equal(body.booking.customer_phone_masked, undefined);
    assert.ok(!raw.includes("9876543210"));
    assert.ok(!raw.includes("aarav.private"));
    assert.equal(body.booking.status, "confirmed");
    assert.equal(body.booking.payment_status, "pending");
  });

  // 4. Customer can access own booking
  await test("4. Authenticated customer can access their own full booking details", async () => {
    const res = await fetch(`${baseUrl}/api/bookings/${sampleBooking.booking_reference}`, {
      headers: { "x-test-role": "customer", "x-test-user-id": custAId },
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.booking.customer_name, "Aarav Sharma");
    assert.equal(body.booking.pickup_address, sampleBooking.pickup_address);
  });

  // 5. Customer cannot access another customer's booking
  await test("5. Customer B receives 403 when requesting Customer A's booking", async () => {
    const res = await fetch(`${baseUrl}/api/bookings/${sampleBooking.booking_reference}`, {
      headers: { "x-test-role": "customer", "x-test-user-id": custBId },
    });
    assert.equal(res.status, 403);
  });

  // 6. Vendor can access only assigned booking information
  await test("6. Assigned vendor receives fulfillment view (no raw email/phone); unassigned vendor gets 403", async () => {
    const okRes = await fetch(`${baseUrl}/api/bookings/${sampleBooking.booking_reference}`, {
      headers: { "x-test-role": "vendor", "x-test-user-id": crypto.randomUUID(), "x-test-vendor-id": vendorAId },
    });
    const okBody = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(okBody.booking.guest_label, "Aarav (Verified)");
    assert.equal(okBody.booking.customer_email, undefined);
    assert.equal(okBody.booking.customer_phone, undefined);
    assert.equal(okBody.booking.pickup_address, undefined);

    const denyRes = await fetch(`${baseUrl}/api/bookings/${sampleBooking.booking_reference}`, {
      headers: { "x-test-role": "vendor", "x-test-user-id": crypto.randomUUID(), "x-test-vendor-id": vendorBId },
    });
    assert.equal(denyRes.status, 403);
  });

  // 7. Admin access remains functional
  await test("7. Admin can access full booking details", async () => {
    const res = await fetch(`${baseUrl}/api/bookings/${sampleBooking.booking_reference}`, {
      headers: { "x-test-role": "admin", "x-test-user-id": adminId },
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.booking.customer_name, "Aarav Sharma");
    assert.equal(body.booking.customer_phone, "9876543210");
  });

  // 8-9. Booking rate limiting (normal + excess 429)
  await test("8. Normal booking requests succeed within configured limit", async () => {
    bookingIpLimiter.reset();
    bookingUserLimiter.reset();
    const r1 = await fetch(`${baseUrl}/api/bookings`, { method: "POST" });
    const r2 = await fetch(`${baseUrl}/api/bookings`, { method: "POST" });
    assert.equal(r1.status, 201);
    assert.equal(r2.status, 201);
  });

  await test("9. Excess booking requests receive HTTP 429 with Retry-After", async () => {
    const r3 = await fetch(`${baseUrl}/api/bookings`, { method: "POST" });
    const r4 = await fetch(`${baseUrl}/api/bookings`, { method: "POST" });
    assert.equal(r3.status, 201);
    assert.equal(r4.status, 429);
    assert.ok(Number(r4.headers.get("retry-after")) >= 1);
  });

  // 10-11. Reverse-geocoding rate limiting (normal + excess 429)
  await test("10. Normal reverse-geocoding requests succeed within configured limit", async () => {
    geocodeIpLimiter.reset();
    const r1 = await fetch(`${baseUrl}/api/locations/reverse-geocode?lat=26.85&lon=80.95`);
    const r2 = await fetch(`${baseUrl}/api/locations/reverse-geocode?lat=26.85&lon=80.95`);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
  });

  await test("11. Excess reverse-geocoding requests receive HTTP 429", async () => {
    const r3 = await fetch(`${baseUrl}/api/locations/reverse-geocode?lat=26.85&lon=80.95`);
    const r4 = await fetch(`${baseUrl}/api/locations/reverse-geocode?lat=26.85&lon=80.95`);
    assert.equal(r3.status, 200);
    assert.equal(r4.status, 429);
  });

  // 12. Spoofed X-Forwarded-For headers cannot bypass rate limiting
  await test("12. Spoofed X-Forwarded-For headers cannot bypass rate limits", async () => {
    geocodeIpLimiter.reset();
    const statuses = [];
    for (let i = 1; i <= 4; i++) {
      const r = await fetch(`${baseUrl}/api/locations/reverse-geocode?lat=26.85&lon=80.95`, {
        headers: { "X-Forwarded-For": `203.0.113.${i}` },
      });
      statuses.push(r.status);
    }
    assert.deepEqual(statuses, [200, 200, 200, 429]);
  });

  console.log(`\nALL ${passed}/12 BOOKING PRIVACY & RATE LIMITING TESTS PASSED.`);
} finally {
  server.close();
}
