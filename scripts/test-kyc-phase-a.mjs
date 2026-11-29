/**
 * Focused Phase A Unit Tests for DigiLocker KYC Foundations.
 * Runs purely in-memory with zero database or SQL execution.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  decryptSecretString,
  encryptSecretString,
  evaluateBookingHandoverKycEligibility,
  getDigiLockerConfigStatus,
  normalizeIsoDate,
  validateRetrievedKycBuffer,
} from "../server/kyc-storage.js";

// Ensure a valid 64-hex test key is set in-memory for this test process only
const originalKey = process.env.KYC_ENCRYPTION_KEY;
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

try {
  // 1. KYC-approved handover allowed
  test("1. KYC-approved handover allowed (Indian DL valid past return_date)", () => {
    const res = evaluateBookingHandoverKycEligibility({
      bookingStatus: "confirmed",
      nextStatus: "active",
      bookingReturnDate: "2026-12-05",
      customerKycVerified: true,
      kycProfile: {
        customer_type: "indian",
        status: "approved",
        dl_expiry_date: "2035-08-14",
      },
    });
    assert.equal(res.allowed, true);
    assert.equal(res.checkApplied, true);
  });

  // 2. Unapproved KYC handover blocked
  test("2. Unapproved KYC handover blocked (returns KYC_REQUIRED_FOR_HANDOVER)", () => {
    const res1 = evaluateBookingHandoverKycEligibility({
      bookingStatus: "confirmed",
      nextStatus: "active",
      bookingReturnDate: "2026-12-05",
      customerKycVerified: false,
      kycProfile: { customer_type: "indian", status: "pending_review", dl_expiry_date: "2035-08-14" },
    });
    assert.equal(res1.allowed, false);
    assert.equal(res1.code, "KYC_REQUIRED_FOR_HANDOVER");

    const res2 = evaluateBookingHandoverKycEligibility({
      bookingStatus: "confirmed",
      nextStatus: "active",
      bookingReturnDate: "2026-12-05",
      customerKycVerified: true,
      kycProfile: { customer_type: "indian", status: "rejected", dl_expiry_date: "2035-08-14" },
    });
    assert.equal(res2.allowed, false);
    assert.equal(res2.code, "KYC_REQUIRED_FOR_HANDOVER");
  });

  // 3. Expired licence handover blocked
  test("3. Expired driving licence / passport handover blocked", () => {
    const resIndian = evaluateBookingHandoverKycEligibility({
      bookingStatus: "confirmed",
      nextStatus: "active",
      bookingReturnDate: "2026-12-05",
      customerKycVerified: true,
      kycProfile: { customer_type: "indian", status: "approved", dl_expiry_date: "2026-12-01" },
    });
    assert.equal(resIndian.allowed, false);
    assert.equal(resIndian.code, "KYC_REQUIRED_FOR_HANDOVER");
    assert.equal(resIndian.reasonCode, "dl_expired_or_missing");

    const resIntl = evaluateBookingHandoverKycEligibility({
      bookingStatus: "confirmed",
      nextStatus: "active",
      bookingReturnDate: "2026-12-05",
      customerKycVerified: true,
      kycProfile: {
        customer_type: "international",
        status: "approved",
        passport_expiry_date: "2026-12-04",
        idp_required: false,
      },
    });
    assert.equal(resIntl.allowed, false);
    assert.equal(resIntl.code, "KYC_REQUIRED_FOR_HANDOVER");
    assert.equal(resIntl.reasonCode, "passport_expired_or_missing");
  });

  // 4. Unrelated booking status transitions unaffected
  test("4. Unrelated booking status transitions unaffected", () => {
    for (const [from, to] of [
      ["pending", "confirmed"],
      ["confirmed", "cancelled"],
      ["active", "completed"],
      ["enquiry", "confirmed"],
    ]) {
      const res = evaluateBookingHandoverKycEligibility({
        bookingStatus: from,
        nextStatus: to,
        bookingReturnDate: "2026-12-05",
        customerKycVerified: false,
        kycProfile: null,
      });
      assert.equal(res.allowed, true);
      assert.equal(res.checkApplied, false);
    }
  });

  // 5. XML with DTD/XXE rejected
  test("5. XML with DTD/XXE rejected; clean XML accepted", () => {
    const xxe = Buffer.from(
      '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><KycRes>&xxe;</KycRes>',
      "utf8"
    );
    const badRes = validateRetrievedKycBuffer({ buffer: xxe, mimeType: "application/xml" });
    assert.equal(badRes.ok, false);

    const cleanXml = Buffer.from('<?xml version="1.0" encoding="UTF-8"?><Certificate><IssuedTo name="Test"/></Certificate>', "utf8");
    const okRes = validateRetrievedKycBuffer({ buffer: cleanXml, mimeType: "application/xml" });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.mimeType, "application/xml");
    assert.equal(okRes.sha256Checksum.length, 64);
  });

  // 6. Invalid PDF rejected
  test("6. Invalid PDF (wrong magic bytes & > 5 MB) rejected; valid PDF accepted", () => {
    const fakePdf = Buffer.from("NOT_A_PDF_FILE_CONTENT", "utf8");
    const badPdf = validateRetrievedKycBuffer({ buffer: fakePdf, mimeType: "application/pdf" });
    assert.equal(badPdf.ok, false);

    const oversized = Buffer.alloc(5 * 1024 * 1024 + 10, 0x25);
    oversized.write("%PDF-1.7", 0, "ascii");
    const tooBig = validateRetrievedKycBuffer({ buffer: oversized, mimeType: "application/pdf" });
    assert.equal(tooBig.ok, false);

    const validPdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF", "ascii");
    const okPdf = validateRetrievedKycBuffer({ buffer: validPdf, mimeType: "application/pdf" });
    assert.equal(okPdf.ok, true);
    assert.equal(okPdf.mimeType, "application/pdf");
  });

  // 7. PKCE verifier encrypt/decrypt round-trip
  test("7. PKCE verifier AES-256-GCM encrypt/decrypt round-trip & tamper rejection", () => {
    const verifier = crypto.randomBytes(32).toString("base64url");
    const encrypted = encryptSecretString(verifier);
    assert.ok(encrypted.startsWith("v1:"));
    assert.notEqual(encrypted, verifier);
    assert.equal(decryptSecretString(encrypted), verifier);

    // Tampered ciphertext must fail authentication tag check
    const tampered = encrypted.slice(0, -4) + "AAAA";
    assert.throws(() => decryptSecretString(tampered));
  });

  // 8. Missing DigiLocker credentials reports unavailable
  test("8. Missing DigiLocker credentials reports unavailable (fail closed)", () => {
    const status = getDigiLockerConfigStatus({});
    assert.equal(status.configured, false);
    assert.equal(status.status, "unavailable");
    assert.equal(status.missingKeys.length, 3);
  });

  // 9. Regression: JS Date objects (UTC calendar components) & ISO strings in handover gate
  test("9. Handover gate accepts JS Date objects (UTC) and ISO strings; rejects invalid/expired Date objects", () => {
    assert.equal(normalizeIsoDate(new Date(Date.UTC(2035, 5, 12))), "2035-06-12");
    assert.equal(normalizeIsoDate("2035-06-12"), "2035-06-12");
    assert.equal(normalizeIsoDate("2035-06-12T00:00:00.000Z"), "2035-06-12");
    assert.equal(normalizeIsoDate(new Date("invalid-date")), null);
    assert.equal(normalizeIsoDate("2035-02-30"), null);
    assert.equal(normalizeIsoDate(null), null);

    // Valid handover with JS Date objects (expiry === return_date boundary allowed)
    const okDateRes = evaluateBookingHandoverKycEligibility({
      bookingStatus: "confirmed",
      nextStatus: "active",
      bookingReturnDate: new Date(Date.UTC(2035, 5, 12)),
      customerKycVerified: true,
      kycProfile: {
        customer_type: "indian",
        status: "approved",
        dl_expiry_date: new Date(Date.UTC(2035, 5, 12)),
      },
    });
    assert.equal(okDateRes.allowed, true);
    assert.equal(okDateRes.checkApplied, true);

    // Expired licence with JS Date objects (1 day before return_date blocked)
    const expDateRes = evaluateBookingHandoverKycEligibility({
      bookingStatus: "confirmed",
      nextStatus: "active",
      bookingReturnDate: new Date(Date.UTC(2035, 5, 12)),
      customerKycVerified: true,
      kycProfile: {
        customer_type: "indian",
        status: "approved",
        dl_expiry_date: new Date(Date.UTC(2035, 5, 11)),
      },
    });
    assert.equal(expDateRes.allowed, false);
    assert.equal(expDateRes.code, "KYC_REQUIRED_FOR_HANDOVER");
    assert.equal(expDateRes.reasonCode, "dl_expired_or_missing");

    // Invalid return Date rejected
    const badDateRes = evaluateBookingHandoverKycEligibility({
      bookingStatus: "confirmed",
      nextStatus: "active",
      bookingReturnDate: new Date("not-a-date"),
      customerKycVerified: true,
      kycProfile: {
        customer_type: "indian",
        status: "approved",
        dl_expiry_date: new Date(Date.UTC(2036, 11, 31)),
      },
    });
    assert.equal(badDateRes.allowed, false);
    assert.equal(badDateRes.reasonCode, "invalid_return_date");
  });

  console.log(`\nALL ${passed}/9 PHASE A TESTS PASSED.`);
} finally {
  if (originalKey === undefined) {
    delete process.env.KYC_ENCRYPTION_KEY;
  } else {
    process.env.KYC_ENCRYPTION_KEY = originalKey;
  }
}
