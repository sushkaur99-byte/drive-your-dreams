/**
 * Drive Your Dreams (DYD) — Private Vendor Compliance Document Storage (Phase 8, Step 1 / C1)
 *
 * Stores vendor RC, Insurance, and Permit/PUC documents privately with AES-256-GCM encryption
 * using the mandatory KYC_ENCRYPTION_KEY and the exact private key format enforced by Migration 008:
 *   ^vendor-docs/<vendor-uuid>/<doc-uuid>.enc$
 *
 * Security invariants:
 * - Never writes to public /uploads/ and never returns public URLs.
 * - Validates file contents via magic bytes (JPG, PNG, WEBP, PDF) and 5 MB max size.
 * - Rejects path traversal, arbitrary filenames, and invalid storage keys.
 * - Requires supabase_private in NODE_ENV=production; uses gitignored private_storage/ in dev.
 * - Never exposes filesystem paths or storage_key in client responses.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { parseAndValidateKycUpload } from "./kyc-storage.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const LOCAL_PRIVATE_ROOT = path.join(ROOT_DIR, "private_storage");

export const ALLOWED_VENDOR_DOC_TYPES = new Set(["rc", "insurance", "permit"]);

// Exact match to Migration 008 chk_vendor_doc_storage_key_format
export const VENDOR_DOC_STORAGE_KEY_REGEX =
  /^vendor-docs\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.enc$/;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Normalizes vendor document types to Migration 008's allowlist ('rc', 'insurance', 'permit').
 * Maps 'puc' -> 'permit' so PUC certificates store cleanly under the existing schema without migrations.
 */
export function normalizeVendorDocumentType(rawType) {
  const cleaned = String(rawType || "").trim().toLowerCase();
  if (cleaned === "puc") return "permit";
  return ALLOWED_VENDOR_DOC_TYPES.has(cleaned) ? cleaned : null;
}

function getEncryptionKey() {
  const configured = String(process.env.KYC_ENCRYPTION_KEY || "").trim();
  if (!configured) {
    throw new Error(
      "KYC_ENCRYPTION_KEY is not configured. Set a 64-character hexadecimal (32-byte) key in environment configuration."
    );
  }
  if (!/^[0-9a-f]{64}$/i.test(configured)) {
    throw new Error(
      "KYC_ENCRYPTION_KEY is invalid. It must be exactly 64 hexadecimal characters (32 bytes) for AES-256-GCM."
    );
  }
  return Buffer.from(configured, "hex");
}

function encryptBufferAes256Gcm(plaintextBuffer) {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextBuffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]);
}

function decryptBufferAes256Gcm(payloadBuffer) {
  if (!payloadBuffer || payloadBuffer.length < 29) {
    throw new Error("Encrypted vendor document payload is corrupted.");
  }
  const key = getEncryptionKey();
  const iv = payloadBuffer.subarray(0, 12);
  const authTag = payloadBuffer.subarray(12, 28);
  const ciphertext = payloadBuffer.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function getSupabasePrivateConfig() {
  const url = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const bucket = String(process.env.VENDOR_DOCS_STORAGE_BUCKET || process.env.KYC_STORAGE_BUCKET || "dyd-private-kyc").trim();
  return {
    configured: Boolean(url && serviceKey && bucket),
    url,
    serviceKey,
    bucket,
  };
}

/**
 * Validates vendor compliance document data URL via magic-byte signature & 5 MB cap.
 */
export function parseAndValidateVendorDocument(dataUrl) {
  return parseAndValidateKycUpload(dataUrl);
}

/**
 * Validates that a storage key strictly conforms to the server-generated private UUID .enc pattern.
 * Rejects path traversal (..), leading slashes, uppercase, non-UUIDs, and public /uploads paths.
 */
export function isValidVendorDocStorageKey(storageKey) {
  return VENDOR_DOC_STORAGE_KEY_REGEX.test(String(storageKey || ""));
}

/**
 * Encrypts and persists a vendor compliance document into private storage.
 */
export async function storeEncryptedVendorDocument({ vendorId, plaintextBuffer }) {
  const cleanVendorId = String(vendorId || "").trim().toLowerCase();
  if (!UUID_REGEX.test(cleanVendorId)) {
    throw new Error("Invalid vendor identifier for private document storage.");
  }
  const docUuid = crypto.randomUUID().toLowerCase();
  const storageKey = `vendor-docs/${cleanVendorId}/${docUuid}.enc`;
  if (!isValidVendorDocStorageKey(storageKey)) {
    throw new Error("Generated vendor document storage key failed private format verification.");
  }

  const encryptedPayload = encryptBufferAes256Gcm(plaintextBuffer);
  const supa = getSupabasePrivateConfig();

  if (supa.configured) {
    const uploadUrl = `${supa.url}/storage/v1/object/${encodeURIComponent(supa.bucket)}/${storageKey}`;
    const res = await fetch(uploadUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${supa.serviceKey}`,
        apikey: supa.serviceKey,
        "Content-Type": "application/octet-stream",
        "x-upsert": "false",
      },
      body: encryptedPayload,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Supabase private vendor document upload failed (HTTP ${res.status}): ${errText.slice(0, 180)}`);
    }
    return {
      storageBackend: "supabase_private",
      storageKey,
      isEncrypted: true,
    };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("Supabase private storage (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY) is required in production.");
  }

  const destPath = path.resolve(LOCAL_PRIVATE_ROOT, storageKey);
  if (!destPath.startsWith(LOCAL_PRIVATE_ROOT + path.sep)) {
    throw new Error("Invalid local private storage destination.");
  }
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, encryptedPayload, { mode: 0o600 });

  return {
    storageBackend: "local_private",
    storageKey,
    isEncrypted: true,
  };
}

/**
 * Reads and decrypts a private vendor compliance document after strict key validation.
 */
export async function readDecryptedVendorDocument({ storageBackend, storageKey, isEncrypted }) {
  if (!isValidVendorDocStorageKey(storageKey)) {
    throw new Error("Invalid private vendor document storage key format.");
  }

  let rawBuffer;
  if (storageBackend === "supabase_private") {
    const supa = getSupabasePrivateConfig();
    if (!supa.configured) {
      throw new Error("Supabase private storage credentials are not configured.");
    }
    const downloadUrl = `${supa.url}/storage/v1/object/authenticated/${encodeURIComponent(supa.bucket)}/${storageKey}`;
    const res = await fetch(downloadUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${supa.serviceKey}`,
        apikey: supa.serviceKey,
      },
    });
    if (!res.ok) {
      throw new Error(`Unable to retrieve private vendor document (HTTP ${res.status}).`);
    }
    rawBuffer = Buffer.from(await res.arrayBuffer());
  } else if (storageBackend === "local_private") {
    const srcPath = path.resolve(LOCAL_PRIVATE_ROOT, storageKey);
    if (!srcPath.startsWith(LOCAL_PRIVATE_ROOT + path.sep) || !fs.existsSync(srcPath)) {
      throw new Error("Private vendor document file not found.");
    }
    rawBuffer = fs.readFileSync(srcPath);
  } else {
    throw new Error("Unsupported vendor document storage backend.");
  }

  return isEncrypted ? decryptBufferAes256Gcm(rawBuffer) : rawBuffer;
}

/**
 * Returns safe client metadata for a vendor compliance document.
 * NEVER includes storage_key, storage_backend, filesystem paths, or public URLs.
 */
export function sanitizeVendorDocForClient(row) {
  if (!row) return null;
  return {
    id: row.id,
    vehicle_id: row.vehicle_id,
    document_type: row.document_type,
    mime_type: row.mime_type,
    file_size_bytes: Number(row.file_size_bytes || 0),
    uploaded_at: row.uploaded_at,
    updated_at: row.updated_at || row.uploaded_at,
  };
}
