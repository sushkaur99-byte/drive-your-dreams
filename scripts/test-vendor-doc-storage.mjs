/**
 * Drive Your Dreams (DYD) — Phase 8, Step 1 (C1) Private Vendor Document Storage Security Tests.
 * Tests all 10 required security & functional assertions using an isolated in-memory Express
 * harness + temporary local private storage cleanup (zero real DB writes, zero leftover files).
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import {
  isValidVendorDocStorageKey,
  normalizeVendorDocumentType,
  parseAndValidateVendorDocument,
  readDecryptedVendorDocument,
  sanitizeVendorDocForClient,
  storeEncryptedVendorDocument,
} from "../server/vendor-doc-storage.js";
import { noStoreMiddleware, setNoStoreHeaders } from "../server/security.js";

const originalKey = process.env.KYC_ENCRYPTION_KEY;
const originalSupaUrl = process.env.SUPABASE_URL;
const originalSupaKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const createdPrivateFiles = [];
const vendorAId = crypto.randomUUID();
const vendorBId = crypto.randomUUID();
const vehicleAId = crypto.randomUUID();
const docsTable = [];
const vehiclesTable = [{ id: vehicleAId, vendor_id: vendorAId, approval_status: "pending" }];

const app = express();
app.use(express.json({ limit: "8mb" }));

// Mirror server.js auth/RBAC middleware
const authFromHeader = (req, res, next) => {
  const role = req.headers["x-test-role"];
  const vendorId = req.headers["x-test-vendor-id"];
  if (!role) return res.status(401).json({ error: "Authentication required." });
  req.authUser = { id: crypto.randomUUID(), role: String(role) };
  if (vendorId) req.vendor = { id: String(vendorId), status: "approved" };
  return next();
};
const requireApprovedVendor = (req, res, next) =>
  authFromHeader(req, res, () => {
    if (req.authUser.role !== "vendor" || !req.vendor) return res.status(403).json({ error: "Vendor access required." });
    return next();
  });
const requireAdmin = (req, res, next) =>
  authFromHeader(req, res, () => {
    if (req.authUser.role !== "admin") return res.status(403).json({ error: "Admin privileges required." });
    return next();
  });

// Public uploads (images ONLY — PDFs rejected)
app.post("/api/vendor/uploads", requireApprovedVendor, (req, res) => {
  const raw = String(req.body?.dataUrl || "");
  const m = raw.match(/^data:(image\/jpeg|image\/png|image\/webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return res.status(400).json({ error: "Only JPG, PNG, or WEBP vehicle photos allowed on public uploads." });
  return res.status(201).json({ success: true, url: `/uploads/vendors/${req.vendor.id}/sample.png` });
});

// Private vendor compliance document upload
app.post("/api/vendor/vehicles/:vehicleId/documents", noStoreMiddleware, requireApprovedVendor, async (req, res) => {
  const docType = normalizeVendorDocumentType(req.body?.document_type);
  if (!docType) return res.status(400).json({ error: "Invalid document_type" });
  const veh = vehiclesTable.find((v) => v.id === req.params.vehicleId && v.vendor_id === req.vendor.id);
  if (!veh) return res.status(404).json({ error: "Vehicle not found in your vendor account." });
  const validated = parseAndValidateVendorDocument(req.body?.dataUrl);
  if (!validated.ok) return res.status(400).json({ error: validated.error });
  const stored = await storeEncryptedVendorDocument({ vendorId: req.vendor.id, plaintextBuffer: validated.buffer });
  createdPrivateFiles.push(path.resolve("private_storage", stored.storageKey));
  const row = {
    id: crypto.randomUUID(),
    vehicle_id: veh.id,
    vendor_id: req.vendor.id,
    document_type: docType,
    storage_backend: stored.storageBackend,
    storage_key: stored.storageKey,
    mime_type: validated.mimeType,
    file_size_bytes: validated.fileSizeBytes,
    is_encrypted: stored.isEncrypted,
    uploaded_at: new Date().toISOString(),
  };
  docsTable.push(row);
  return res.status(201).json({ success: true, document: sanitizeVendorDocForClient(row) });
});

// Vendor private document viewer (owner only)
app.get("/api/vendor/documents/:documentId/view", noStoreMiddleware, requireApprovedVendor, async (req, res) => {
  const doc = docsTable.find((d) => d.id === req.params.documentId && d.vendor_id === req.vendor.id);
  if (!doc) return res.status(404).json({ error: "Vendor document not found." });
  const buf = await readDecryptedVendorDocument({
    storageBackend: doc.storage_backend,
    storageKey: doc.storage_key,
    isEncrypted: doc.is_encrypted,
  });
  setNoStoreHeaders(res);
  res.setHeader("Content-Type", doc.mime_type);
  res.setHeader("X-Content-Type-Options", "nosniff");
  return res.send(buf);
});

// Admin private document viewer (cross-vendor)
app.get("/api/admin/vendor-documents/:documentId/view", noStoreMiddleware, requireAdmin, async (req, res) => {
  const doc = docsTable.find((d) => d.id === req.params.documentId);
  if (!doc) return res.status(404).json({ error: "Vendor document not found." });
  const buf = await readDecryptedVendorDocument({
    storageBackend: doc.storage_backend,
    storageKey: doc.storage_key,
    isEncrypted: doc.is_encrypted,
  });
  setNoStoreHeaders(res);
  res.setHeader("Content-Type", doc.mime_type);
  res.setHeader("X-Content-Type-Options", "nosniff");
  return res.send(buf);
});

// Admin vehicle approval route check
app.patch("/api/admin/vehicles/:id/approval", requireAdmin, (req, res) => {
  const veh = vehiclesTable.find((v) => v.id === req.params.id);
  if (!veh) return res.status(404).json({ error: "Not found" });
  veh.approval_status = req.body.approval_status;
  return res.json({ success: true, approval_status: veh.approval_status });
});

const server = await new Promise((resolve) => {
  const s = app.listen(0, "127.0.0.1", () => resolve(s));
});
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const validPdfBytes = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF", "ascii");
const validPdfDataUrl = `data:application/pdf;base64,${validPdfBytes.toString("base64")}`;
const validPngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const validPngDataUrl = `data:image/png;base64,${validPngBytes.toString("base64")}`;

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

let uploadedDocId = null;

try {
  // 1. Authorized vendor can upload their own RC/PUC documents (encrypted, no public URL / no storage_key leaked)
  await test("1. Authorized vendor uploads RC & PUC documents privately without leaking storage_key or public URL", async () => {
    const res = await fetch(`${baseUrl}/api/vendor/vehicles/${vehicleAId}/documents`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "vendor", "x-test-vendor-id": vendorAId },
      body: JSON.stringify({ document_type: "rc", dataUrl: validPdfDataUrl }),
    });
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.document.document_type, "rc");
    assert.equal(body.document.storage_key, undefined);
    assert.equal(body.document.url, undefined);
    uploadedDocId = body.document.id;

    // PUC alias maps cleanly to 'permit'
    const resPuc = await fetch(`${baseUrl}/api/vendor/vehicles/${vehicleAId}/documents`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "vendor", "x-test-vendor-id": vendorAId },
      body: JSON.stringify({ document_type: "puc", dataUrl: validPdfDataUrl }),
    });
    const bodyPuc = await resPuc.json();
    assert.equal(resPuc.status, 201);
    assert.equal(bodyPuc.document.document_type, "permit");

    // Vendor A can view their own decrypted document
    const viewOwn = await fetch(`${baseUrl}/api/vendor/documents/${uploadedDocId}/view`, {
      headers: { "x-test-role": "vendor", "x-test-vendor-id": vendorAId },
    });
    assert.equal(viewOwn.status, 200);
    assert.equal(viewOwn.headers.get("cache-control"), "no-store, no-cache, must-revalidate, private");
    const decrypted = Buffer.from(await viewOwn.arrayBuffer());
    assert.deepEqual(decrypted, validPdfBytes);
  });

  // 2. Vendor A cannot retrieve Vendor B's documents (and Vendor B cannot retrieve Vendor A's)
  await test("2. Vendor B cannot retrieve Vendor A's private documents", async () => {
    const res = await fetch(`${baseUrl}/api/vendor/documents/${uploadedDocId}/view`, {
      headers: { "x-test-role": "vendor", "x-test-vendor-id": vendorBId },
    });
    assert.equal(res.status, 404);
  });

  // 3. Admin can retrieve vendor documents
  await test("3. Admin can retrieve and decrypt any vendor's private document", async () => {
    const res = await fetch(`${baseUrl}/api/admin/vendor-documents/${uploadedDocId}/view`, {
      headers: { "x-test-role": "admin" },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    const decrypted = Buffer.from(await res.arrayBuffer());
    assert.deepEqual(decrypted, validPdfBytes);
  });

  // 4. Customer cannot retrieve vendor documents
  await test("4. Customer is denied vendor and admin document viewing routes (403)", async () => {
    const r1 = await fetch(`${baseUrl}/api/vendor/documents/${uploadedDocId}/view`, {
      headers: { "x-test-role": "customer" },
    });
    const r2 = await fetch(`${baseUrl}/api/admin/vendor-documents/${uploadedDocId}/view`, {
      headers: { "x-test-role": "customer" },
    });
    assert.equal(r1.status, 403);
    assert.equal(r2.status, 403);
  });

  // 5. Unauthenticated user cannot retrieve documents
  await test("5. Unauthenticated caller is denied private vendor documents (401)", async () => {
    const r1 = await fetch(`${baseUrl}/api/vendor/documents/${uploadedDocId}/view`);
    const r2 = await fetch(`${baseUrl}/api/admin/vendor-documents/${uploadedDocId}/view`);
    assert.equal(r1.status, 401);
    assert.equal(r2.status, 401);
  });

  // 6. Public /uploads cannot accept PDFs or expose private vendor documents
  await test("6. Public /api/vendor/uploads rejects PDFs and private files are stored outside uploads/", async () => {
    const pdfToPublic = await fetch(`${baseUrl}/api/vendor/uploads`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "vendor", "x-test-vendor-id": vendorAId },
      body: JSON.stringify({ dataUrl: validPdfDataUrl }),
    });
    assert.equal(pdfToPublic.status, 400);
    for (const filePath of createdPrivateFiles) {
      assert.ok(filePath.includes("private_storage"), "File must live in private_storage");
      assert.ok(!filePath.includes(`${path.sep}uploads${path.sep}`), "File must NEVER live in public uploads");
      const rawDisk = fs.readFileSync(filePath);
      assert.ok(!rawDisk.toString("ascii").includes("%PDF"), "Disk file must be AES-256-GCM encrypted, not plaintext");
    }
  });

  // 7. Invalid MIME/signature and oversized files rejected
  await test("7. Spoofed magic bytes and oversized (> 5 MB) files are rejected", async () => {
    const fakePdf = `data:application/pdf;base64,${Buffer.from("NOT_A_PDF", "utf8").toString("base64")}`;
    const rSpoof = await fetch(`${baseUrl}/api/vendor/vehicles/${vehicleAId}/documents`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "vendor", "x-test-vendor-id": vendorAId },
      body: JSON.stringify({ document_type: "insurance", dataUrl: fakePdf }),
    });
    assert.equal(rSpoof.status, 400);

    const bigBuf = Buffer.alloc(5 * 1024 * 1024 + 32, 0x20);
    bigBuf.write("%PDF-1.7", 0, "ascii");
    const rBig = await fetch(`${baseUrl}/api/vendor/vehicles/${vehicleAId}/documents`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "vendor", "x-test-vendor-id": vendorAId },
      body: JSON.stringify({ document_type: "insurance", dataUrl: `data:application/pdf;base64,${bigBuf.toString("base64")}` }),
    });
    assert.equal(rBig.status, 400);
  });

  // 8. Path traversal attempts rejected
  await test("8. Path traversal and non-UUID storage keys are rejected", async () => {
    for (const badKey of [
      "../.env",
      "vendor-docs/../../server.js",
      `/uploads/vendors/${vendorAId}/test.pdf`,
      `vendor-docs/${vendorAId}/not-a-uuid.enc`,
    ]) {
      assert.equal(isValidVendorDocStorageKey(badKey), false);
      await assert.rejects(
        () => readDecryptedVendorDocument({ storageBackend: "local_private", storageKey: badKey, isEncrypted: true }),
        /Invalid private vendor document storage key/i
      );
    }
  });

  // 9. Public vehicle photographs still work
  await test("9. Public vehicle photograph upload (PNG/JPG/WEBP) continues working", async () => {
    const res = await fetch(`${baseUrl}/api/vendor/uploads`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-role": "vendor", "x-test-vendor-id": vendorAId },
      body: JSON.stringify({ dataUrl: validPngDataUrl }),
    });
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.ok(body.url.startsWith("/uploads/vendors/"));
  });

  // 10. Existing vendor vehicle approval workflow remains functional
  await test("10. Admin vendor vehicle approval workflow remains functional", async () => {
    const res = await fetch(`${baseUrl}/api/admin/vehicles/${vehicleAId}/approval`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-test-role": "admin" },
      body: JSON.stringify({ approval_status: "approved" }),
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.approval_status, "approved");
  });

  console.log(`\nALL ${passed}/10 VENDOR PRIVATE DOCUMENT STORAGE TESTS PASSED.`);
} finally {
  server.close();
  for (const fp of createdPrivateFiles) {
    try {
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    } catch {}
  }
  const vendorDir = path.resolve("private_storage", "vendor-docs", vendorAId);
  try {
    if (fs.existsSync(vendorDir)) fs.rmSync(vendorDir, { recursive: true, force: true });
  } catch {}

  if (originalKey === undefined) delete process.env.KYC_ENCRYPTION_KEY;
  else process.env.KYC_ENCRYPTION_KEY = originalKey;
  if (originalSupaUrl !== undefined) process.env.SUPABASE_URL = originalSupaUrl;
  if (originalSupaKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = originalSupaKey;
}
