import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const LOCAL_PRIVATE_ROOT = path.join(ROOT_DIR, "private_storage");

const MAX_KYC_FILE_BYTES = 5 * 1024 * 1024; // 5 MB (DB limit & server-to-server retrieval)
export const MAX_CLIENT_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB raw (~4.0 MB base64, safely under Vercel's 4.5 MB body cap)
const PRIVATE_KEY_REGEX =
  /^kyc\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.enc$/;

export const ALLOWED_KYC_DOCUMENT_TYPES = new Set([
  "indian_dl_front",
  "indian_dl_back",
  "aadhaar_front",
  "aadhaar_back",
  "pan_card",
  "passport_front",
  "passport_back",
  "foreign_dl",
  "idp_document",
]);

function getKycEncryptionKey() {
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

export function hashSensitiveIdentifier(rawValue) {
  const cleaned = String(rawValue || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (!cleaned) return null;
  const key = getKycEncryptionKey();
  return crypto.createHmac("sha256", key).update(cleaned).digest("hex");
}

export function extractLast4(rawValue) {
  const cleaned = String(rawValue || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (!cleaned) return null;
  return cleaned.slice(-4);
}

export function parseAndValidateKycUpload(dataUrl) {
  const raw = String(dataUrl || "");
  const match = raw.match(/^data:(image\/jpeg|image\/png|image\/webp|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return {
      ok: false,
      error: "Only JPG, PNG, WEBP images or PDF documents are permitted.",
    };
  }
  const mimeType = match[1];
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length === 0 || buffer.length > MAX_CLIENT_UPLOAD_BYTES) {
    return {
      ok: false,
      error: "Uploaded KYC document must be between 1 byte and 3 MB.",
    };
  }

  // Magic-byte verification
  const isJpg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isWebp =
    buffer.length >= 12 &&
    buffer.slice(0, 4).toString("ascii") === "RIFF" &&
    buffer.slice(8, 12).toString("ascii") === "WEBP";
  const isPdf = buffer.length >= 4 && buffer.slice(0, 4).toString("ascii") === "%PDF";

  const validMap = {
    "image/jpeg": isJpg,
    "image/png": isPng,
    "image/webp": isWebp,
    "application/pdf": isPdf,
  };
  if (!validMap[mimeType]) {
    return {
      ok: false,
      error: "File contents do not match the declared file type.",
    };
  }

  const sha256Checksum = crypto.createHash("sha256").update(buffer).digest("hex");
  return {
    ok: true,
    buffer,
    mimeType,
    fileSizeBytes: buffer.length,
    sha256Checksum,
  };
}

function encryptBufferAes256Gcm(plaintextBuffer) {
  const key = getKycEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextBuffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Format: [12-byte IV][16-byte AuthTag][Ciphertext]
  return Buffer.concat([iv, authTag, encrypted]);
}

function decryptBufferAes256Gcm(payloadBuffer) {
  if (!payloadBuffer || payloadBuffer.length < 29) {
    throw new Error("Encrypted KYC payload is corrupted.");
  }
  const key = getKycEncryptionKey();
  const iv = payloadBuffer.subarray(0, 12);
  const authTag = payloadBuffer.subarray(12, 28);
  const ciphertext = payloadBuffer.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function getSupabaseStorageConfig() {
  const url = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const bucket = String(process.env.KYC_STORAGE_BUCKET || "dyd-private-kyc").trim();
  return {
    configured: Boolean(url && serviceKey && bucket),
    url,
    serviceKey,
    bucket,
  };
}

export async function storeEncryptedKycDocument({ customerId, plaintextBuffer }) {
  const cleanCustomerId = String(customerId || "").trim().toLowerCase();
  const docUuid = crypto.randomUUID().toLowerCase();
  const storageKey = `kyc/${cleanCustomerId}/${docUuid}.enc`;
  if (!PRIVATE_KEY_REGEX.test(storageKey)) {
    throw new Error("Generated storage key failed private format verification.");
  }

  const encryptedPayload = encryptBufferAes256Gcm(plaintextBuffer);
  const supa = getSupabaseStorageConfig();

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
      throw new Error(`Supabase private storage upload failed (HTTP ${res.status}): ${errText.slice(0, 180)}`);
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

export async function readDecryptedKycDocument({ storageBackend, storageKey, isEncrypted }) {
  if (!PRIVATE_KEY_REGEX.test(String(storageKey || ""))) {
    throw new Error("Invalid KYC storage key format.");
  }

  let rawBuffer;
  if (storageBackend === "supabase_private") {
    const supa = getSupabaseStorageConfig();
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
      throw new Error(`Unable to retrieve private KYC document (HTTP ${res.status}).`);
    }
    rawBuffer = Buffer.from(await res.arrayBuffer());
  } else if (storageBackend === "local_private") {
    const srcPath = path.resolve(LOCAL_PRIVATE_ROOT, storageKey);
    if (!srcPath.startsWith(LOCAL_PRIVATE_ROOT + path.sep) || !fs.existsSync(srcPath)) {
      throw new Error("Private KYC document file not found.");
    }
    rawBuffer = fs.readFileSync(srcPath);
  } else {
    throw new Error("Unsupported KYC storage backend.");
  }

  return isEncrypted ? decryptBufferAes256Gcm(rawBuffer) : rawBuffer;
}

/**
 * Encrypts a short secret string (e.g. OAuth 2.0 PKCE code_verifier) with AES-256-GCM
 * using the mandatory KYC_ENCRYPTION_KEY. Returns a versioned base64url string.
 */
export function encryptSecretString(plaintext) {
  const str = String(plaintext ?? "");
  if (!str) {
    throw new Error("Cannot encrypt empty secret string.");
  }
  const payload = encryptBufferAes256Gcm(Buffer.from(str, "utf8"));
  return `v1:${payload.toString("base64url")}`;
}

/**
 * Decrypts a versioned AES-256-GCM secret string produced by encryptSecretString.
 */
export function decryptSecretString(encoded) {
  const raw = String(encoded ?? "");
  if (!raw.startsWith("v1:")) {
    throw new Error("Unsupported encrypted secret format.");
  }
  const payload = Buffer.from(raw.slice(3), "base64url");
  return decryptBufferAes256Gcm(payload).toString("utf8");
}

/**
 * Strict server-side validator for DigiLocker-retrieved XML and PDF buffers.
 * Rejects DTD declarations, ENTITY definitions (XXE prevention), oversized payloads (> 5 MB),
 * and non-matching PDF magic bytes.
 */
export function validateRetrievedKycBuffer({ buffer, mimeType }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { ok: false, error: "Retrieved document buffer is empty." };
  }
  if (buffer.length > MAX_KYC_FILE_BYTES) {
    return { ok: false, error: "Retrieved document exceeds the 5 MB limit." };
  }

  const normalizedMime = String(mimeType || "").trim().toLowerCase();
  if (normalizedMime === "application/pdf") {
    const isPdf = buffer.length >= 4 && buffer.subarray(0, 4).toString("ascii") === "%PDF";
    if (!isPdf) {
      return { ok: false, error: "Retrieved PDF failed magic-byte validation." };
    }
    return {
      ok: true,
      mimeType: "application/pdf",
      fileSizeBytes: buffer.length,
      sha256Checksum: crypto.createHash("sha256").update(buffer).digest("hex"),
    };
  }

  if (normalizedMime === "application/xml" || normalizedMime === "text/xml") {
    const xmlText = buffer.toString("utf8").trim();
    if (!xmlText.startsWith("<")) {
      return { ok: false, error: "Retrieved XML document is malformed." };
    }
    // Strictly reject DTD / external entity declarations (XXE defense)
    if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xmlText)) {
      return { ok: false, error: "XML documents containing DTD or external entity declarations are rejected." };
    }
    if (!/<[A-Za-z_][\w:.-]*(\s|>|\/)/.test(xmlText)) {
      return { ok: false, error: "Retrieved XML document lacks a valid root element." };
    }
    return {
      ok: true,
      mimeType: "application/xml",
      fileSizeBytes: buffer.length,
      sha256Checksum: crypto.createHash("sha256").update(buffer).digest("hex"),
    };
  }

  return { ok: false, error: "Unsupported retrieved document MIME type. Allowed: application/xml, application/pdf." };
}

/**
 * Safe fail-closed readiness check for official DigiLocker partner credentials.
 * Never exposes secret values and never invents endpoints or scopes.
 */
export function getDigiLockerConfigStatus(env = process.env) {
  const requiredKeys = ["DIGILOCKER_CLIENT_ID", "DIGILOCKER_CLIENT_SECRET", "DIGILOCKER_REDIRECT_URI"];
  const missingKeys = requiredKeys.filter((k) => !String(env?.[k] || "").trim());
  const configured = missingKeys.length === 0;
  return {
    configured,
    status: configured ? "configured" : "unavailable",
    missingKeys,
    message: configured
      ? "Official DigiLocker partner credentials are present."
      : "Official DigiLocker verification is currently unavailable. Please use manual KYC upload.",
  };
}

/**
 * Safely normalizes a PostgreSQL DATE value, JS Date object, or ISO YYYY-MM-DD string
 * into a validated YYYY-MM-DD string using UTC calendar components for Date objects
 * to avoid local-timezone off-by-one errors. Returns null for missing or invalid dates.
 */
export function normalizeIsoDate(value) {
  if (value === null || value === undefined) return null;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const year = value.getUTCFullYear();
    const month = String(value.getUTCMonth() + 1).padStart(2, "0");
    const day = String(value.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      Number.isNaN(check.getTime()) ||
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() + 1 !== month ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return `${match[1]}-${match[2]}-${match[3]}`;
  }

  return null;
}

/**
 * Pure, deterministic Booking Handover KYC Gate evaluator.
 * Enforced ONLY on confirmed -> active transitions; unrelated transitions are unaffected.
 */
export function evaluateBookingHandoverKycEligibility({
  bookingStatus,
  nextStatus,
  bookingReturnDate,
  customerKycVerified,
  kycProfile,
}) {
  if (!(bookingStatus === "confirmed" && nextStatus === "active")) {
    return { allowed: true, checkApplied: false };
  }

  if (!customerKycVerified) {
    return {
      allowed: false,
      code: "KYC_REQUIRED_FOR_HANDOVER",
      reasonCode: "customer_not_verified",
      error: "Vehicle handover blocked: customer KYC is not verified. Approve customer KYC before marking booking active.",
    };
  }

  if (!kycProfile || kycProfile.status !== "approved") {
    return {
      allowed: false,
      code: "KYC_REQUIRED_FOR_HANDOVER",
      reasonCode: "kyc_profile_not_approved",
      error: "Vehicle handover blocked: an approved KYC profile is required before marking booking active.",
    };
  }

  const returnDateIso = normalizeIsoDate(bookingReturnDate);
  if (!returnDateIso) {
    return {
      allowed: false,
      code: "KYC_REQUIRED_FOR_HANDOVER",
      reasonCode: "invalid_return_date",
      error: "Vehicle handover blocked: unable to verify document validity against booking return date.",
    };
  }

  if (kycProfile.customer_type === "international") {
    const passportExp = normalizeIsoDate(kycProfile.passport_expiry_date);
    if (!passportExp || passportExp < returnDateIso) {
      return {
        allowed: false,
        code: "KYC_REQUIRED_FOR_HANDOVER",
        reasonCode: "passport_expired_or_missing",
        error: "Vehicle handover blocked: customer passport expiry date is missing or expires before the booking return date.",
      };
    }
    const idpExp = normalizeIsoDate(kycProfile.idp_expiry_date);
    const dlExp = normalizeIsoDate(kycProfile.dl_expiry_date);
    if (kycProfile.idp_required) {
      if (!idpExp || idpExp < returnDateIso) {
        return {
          allowed: false,
          code: "KYC_REQUIRED_FOR_HANDOVER",
          reasonCode: "idp_expired_or_missing",
          error: "Vehicle handover blocked: International Driving Permit is missing or expires before the booking return date.",
        };
      }
    } else if ((dlExp && dlExp < returnDateIso) || (idpExp && idpExp < returnDateIso)) {
      return {
        allowed: false,
        code: "KYC_REQUIRED_FOR_HANDOVER",
        reasonCode: "licence_expired",
        error: "Vehicle handover blocked: customer driving licence/IDP expires before the booking return date.",
      };
    }
  } else {
    const dlExp = normalizeIsoDate(kycProfile.dl_expiry_date);
    if (!dlExp || dlExp < returnDateIso) {
      return {
        allowed: false,
        code: "KYC_REQUIRED_FOR_HANDOVER",
        reasonCode: "dl_expired_or_missing",
        error: "Vehicle handover blocked: customer driving licence expiry date is missing or expires before the booking return date.",
      };
    }
  }

  return { allowed: true, checkApplied: true };
}
