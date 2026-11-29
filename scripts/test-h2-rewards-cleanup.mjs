/**
 * Drive Your Dreams (DYD) — Phase 8, Step 3 (H2) Verification Tests.
 * Confirms fabricated rewards points and unbacked promo codes are removed
 * while real backend booking pricing remains completely unchanged.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { calculateBookingPricing, parseBookingWindow } from "../server/pricing.js";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const dashboardsSrc = fs.readFileSync("src/dashboards.tsx", "utf8");
const dataSrc = fs.readFileSync("src/data.ts", "utf8");
const pagesSrc = fs.readFileSync("src/pages.tsx", "utf8");

test("1. Fake 1,250 rewards points balance is no longer displayed in Customer Dashboard", () => {
  assert.ok(!dashboardsSrc.includes("1,250"), "1,250 must not appear in dashboards.tsx");
  assert.ok(!dashboardsSrc.includes("value={1250}"), "1250 counter must not appear in dashboards.tsx");
  assert.ok(dashboardsSrc.includes("Rewards programme coming soon."), "Truthful coming-soon copy must be present");
});

test("2. Unbacked fake promo codes (NAWABI15, AIRPORT10, WEEKEND20, WEDDINGLKO) are removed", () => {
  for (const code of ["NAWABI15", "AIRPORT10", "WEEKEND20", "WEDDINGLKO"]) {
    assert.ok(!dashboardsSrc.includes(code), `${code} must not appear in dashboards.tsx`);
    assert.ok(!dataSrc.includes(code), `${code} must not appear in data.ts`);
    assert.ok(!pagesSrc.includes(code), `${code} must not appear in pages.tsx`);
  }
});

test("3. Real backend booking pricing calculation remains unchanged and accurate", () => {
  const win = parseBookingWindow({
    pickupDate: "2035-08-01",
    pickupTime: "10:00 AM",
    returnDate: "2035-08-03",
    returnTime: "10:00 AM",
  });
  assert.equal(win.valid, true);
  assert.equal(win.rentalDays, 2);

  const pricing = calculateBookingPricing({
    vehicle: {
      daily_price: 4500,
      km_per_day: 220,
      extra_km_rate: 20,
      security_deposit: 10000,
    },
    window: win,
    pickupLocation: "Gomti Nagar, Lucknow",
    dropLocation: "Gomti Nagar, Lucknow",
    config: {
      currency: "INR",
      tax_label: "GST",
      tax_rate_percent: 0,
      airport_pickup_fee: 0,
      outstation_drop_fee: 0,
    },
  });
  assert.equal(pricing.baseRental, 9000);
  assert.equal(pricing.totalRentalPayable, 9000);
  assert.equal(pricing.includedKmTotal, 440);
  assert.equal(pricing.extraKmRate, 20);
  assert.equal(pricing.refundableSecurityDeposit.amount, 10000);
});

console.log(`\nALL ${passed}/3 PHASE 8 STEP 3 (H2) TESTS PASSED.`);
