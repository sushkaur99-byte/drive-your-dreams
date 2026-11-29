/**
 * Drive Your Dreams (DYD) — Official DigiLocker KYC Integration Service (Phase B, Step 2)
 *
 * Credential-independent architecture:
 * - Fails closed whenever official DigiLocker credentials or approved endpoint specs are absent.
 * - Never invents DigiLocker URLs, scopes, OAuth parameters, or simulated verification success.
 * - Keeps OAuth callback execution disabled until official DigiLocker / API Setu specs are supplied.
 * - Never stores OAuth tokens or PKCE verifiers in plaintext; uses Phase A AES-256-GCM helpers.
 */
import crypto from "crypto";
import fs from "fs";
import { decryptSecretString, encryptSecretString } from "./kyc-storage.js";

const REQUIRED_CREDENTIAL_KEYS = [
  "DIGILOCKER_CLIENT_ID",
  "DIGILOCKER_CLIENT_SECRET",
  "DIGILOCKER_REDIRECT_URI",
];

const REQUIRED_ENDPOINT_KEYS = [
  "DIGILOCKER_AUTHORIZE_URL",
  "DIGILOCKER_TOKEN_URL",
  "DIGILOCKER_API_BASE_URL",
  "DIGILOCKER_SCOPES",
];

const REQUIRED_TRUST_KEYS = ["DIGILOCKER_TRUSTED_CERTS_PATH"];

// Explicit hard-stop gate: OAuth callback & live token exchange remain disabled until
// official DigiLocker / API Setu sandbox specification & signing certificates are supplied.
export const DIGILOCKER_OAUTH_CALLBACK_ENABLED = false;

const MIN_TTL_MINUTES = 1;
const MAX_TTL_MINUTES = 30; // Enforced in DB by chk_kyc_oauth_max_ttl

function isValidHttpUrl(raw, { allowLocalhostHttp = true } = {}) {
  const value = String(raw || "").trim();
  if (!value) return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "https:") return true;
    if (
      allowLocalhostHttp &&
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Safe, secret-free readiness inspector for DigiLocker KYC integration.
 * Fails closed whenever any credential, approved endpoint URL, or scope is missing or invalid.
 * NEVER returns secret values, client IDs, or URLs.
 */
export function getDigiLockerReadiness(env = process.env) {
  const isProd = String(env?.NODE_ENV || "").trim().toLowerCase() === "production";
  const allowLocalhostHttp = !isProd;

  const missingCredentialKeys = REQUIRED_CREDENTIAL_KEYS.filter(
    (k) => !String(env?.[k] || "").trim()
  );
  const missingEndpointKeys = REQUIRED_ENDPOINT_KEYS.filter(
    (k) => !String(env?.[k] || "").trim()
  );
  const missingTrustKeys = REQUIRED_TRUST_KEYS.filter(
    (k) => !String(env?.[k] || "").trim()
  );

  const invalidKeys = [];
  if (
    String(env?.DIGILOCKER_REDIRECT_URI || "").trim() &&
    !isValidHttpUrl(env.DIGILOCKER_REDIRECT_URI, { allowLocalhostHttp })
  ) {
    invalidKeys.push("DIGILOCKER_REDIRECT_URI");
  }
  for (const urlKey of ["DIGILOCKER_AUTHORIZE_URL", "DIGILOCKER_TOKEN_URL", "DIGILOCKER_API_BASE_URL"]) {
    if (String(env?.[urlKey] || "").trim() && !isValidHttpUrl(env[urlKey], { allowLocalhostHttp: false })) {
      invalidKeys.push(urlKey);
    }
  }

  const trustPath = String(env?.DIGILOCKER_TRUSTED_CERTS_PATH || "").trim();
  const trustStoreConfigured = Boolean(trustPath && fs.existsSync(trustPath));
  if (trustPath && !trustStoreConfigured) {
    invalidKeys.push("DIGILOCKER_TRUSTED_CERTS_PATH");
  }

  const credentialsConfigured =
    missingCredentialKeys.length === 0 && !invalidKeys.includes("DIGILOCKER_REDIRECT_URI");
  const endpointsConfigured =
    missingEndpointKeys.length === 0 &&
    !invalidKeys.some((k) => k !== "DIGILOCKER_REDIRECT_URI" && k !== "DIGILOCKER_TRUSTED_CERTS_PATH");

  const allConfigPresent =
    credentialsConfigured && endpointsConfigured && trustStoreConfigured && invalidKeys.length === 0;
  const callbackEnabled = Boolean(allConfigPresent && DIGILOCKER_OAUTH_CALLBACK_ENABLED);
  const configured = Boolean(allConfigPresent && callbackEnabled);

  const declaredEnv = String(env?.DIGILOCKER_ENV || "").trim().toLowerCase();
  const environment = !allConfigPresent
    ? "unconfigured"
    : declaredEnv === "production"
      ? "production"
      : "sandbox";

  const sandboxReady = Boolean(allConfigPresent && environment === "sandbox" && callbackEnabled);

  return {
    configured,
    credentialsConfigured,
    endpointsConfigured,
    trustStoreConfigured,
    callbackEnabled,
    sandboxReady,
    environment,
    status: configured ? "ready" : "unavailable",
    missingKeys: [...missingCredentialKeys, ...missingEndpointKeys, ...missingTrustKeys],
    invalidKeys,
    autoApprovalEnabled: false,
    message: configured
      ? "Official DigiLocker KYC verification is available."
      : "Official DigiLocker verification is not yet configured. Please continue with Manual KYC Upload below.",
  };
}

/**
 * Generates an RFC 7636 PKCE pair using SHA-256 (S256).
 * codeVerifier must be encrypted before persistence and never logged or sent to the browser.
 */
export function generatePkcePair() {
  const codeVerifier = crypto.randomBytes(32).toString("base64url"); // 43 URL-safe chars
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: "S256",
  };
}

/**
 * Generates a high-entropy CSRF state token and its SHA-256 hex hash.
 * Only stateHash is persisted in kyc_oauth_states.
 */
export function generateOAuthState() {
  const state = crypto.randomBytes(32).toString("base64url");
  const stateHash = hashOAuthState(state);
  return { state, stateHash };
}

export function hashOAuthState(rawState) {
  const cleaned = String(rawState || "").trim();
  if (cleaned.length < 16 || cleaned.length > 256) {
    throw new Error("Invalid OAuth state parameter.");
  }
  return crypto.createHash("sha256").update(cleaned, "utf8").digest("hex");
}

/**
 * Verifies that an optional booking_reference exists and belongs to the authenticated customer.
 */
export async function verifyCustomerBookingOwnership(db, { customerId, customerEmail, bookingReference }) {
  const cleanRef = String(bookingReference || "").trim().toUpperCase();
  if (!cleanRef) {
    return { ok: true, bookingReference: null };
  }
  if (cleanRef.length > 20 || !/^[A-Z0-9-]+$/.test(cleanRef)) {
    return { ok: false, status: 400, code: "INVALID_BOOKING_REFERENCE", error: "Invalid booking reference format." };
  }
  if (!db) {
    return { ok: false, status: 503, code: "DATABASE_REQUIRED", error: "Database connection required." };
  }

  const res = await db.query(
    `SELECT id, booking_reference, customer_id, customer_email
     FROM bookings
     WHERE UPPER(booking_reference) = $1
     LIMIT 1`,
    [cleanRef]
  );
  if (res.rows.length === 0) {
    return { ok: false, status: 404, code: "BOOKING_NOT_FOUND", error: "Booking reference not found." };
  }

  const booking = res.rows[0];
  const matchesId = booking.customer_id && String(booking.customer_id) === String(customerId);
  const matchesEmail =
    !booking.customer_id &&
    customerEmail &&
    String(booking.customer_email || "").trim().toLowerCase() === String(customerEmail).trim().toLowerCase();

  if (!matchesId && !matchesEmail) {
    return {
      ok: false,
      status: 403,
      code: "BOOKING_OWNERSHIP_MISMATCH",
      error: "Forbidden. You can only link KYC verification to your own booking.",
    };
  }

  return { ok: true, bookingReference: booking.booking_reference };
}

/**
 * Creates a single-use, short-lived OAuth state + AES-256-GCM encrypted PKCE verifier row
 * bound strictly to the authenticated customer and optional verified booking reference.
 */
export async function createOAuthStateRecord(db, { customerId, bookingReference = null, ttlMinutes = 15 }) {
  if (!db) throw new Error("Database connection required.");
  if (!customerId) throw new Error("Authenticated customer ID is required.");

  const safeTtl = Math.min(MAX_TTL_MINUTES, Math.max(MIN_TTL_MINUTES, Math.floor(Number(ttlMinutes) || 15)));
  const { state, stateHash } = generateOAuthState();
  const { codeVerifier, codeChallenge, codeChallengeMethod } = generatePkcePair();
  const codeVerifierEncrypted = encryptSecretString(codeVerifier);
  const expiresAt = new Date(Date.now() + safeTtl * 60 * 1000);

  const inserted = await db.query(
    `INSERT INTO kyc_oauth_states (customer_id, state_hash, code_verifier_encrypted, booking_reference, expires_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, booking_reference, expires_at, created_at`,
    [customerId, stateHash, codeVerifierEncrypted, bookingReference || null, expiresAt.toISOString()]
  );

  return {
    id: inserted.rows[0].id,
    state,
    stateHash,
    codeChallenge,
    codeChallengeMethod,
    bookingReference: inserted.rows[0].booking_reference,
    expiresAt: inserted.rows[0].expires_at,
  };
}

/**
 * Atomically consumes a single-use OAuth state row bound to the authenticated customer.
 * Enforces:
 * - Exact SHA-256 state match
 * - Authenticated customer ownership (blocks login-CSRF / cross-customer callback)
 * - Single-use (used_at IS NULL — blocks replay attacks)
 * - Expiry (expires_at > NOW())
 * Decrypts PKCE code_verifier in memory only upon atomic consumption.
 *
 * Security: External error responses are intentionally uniform across unknown, expired,
 * replayed, and customer-mismatched states to prevent state-existence oracles.
 * Granular `internalReason` is returned strictly for server-side audit/diagnostics.
 */
const UNIFORM_STATE_ERROR_MESSAGE =
  "Invalid or expired OAuth authorization state. Please start DigiLocker verification again.";

export async function consumeOAuthStateRecord(db, { rawState, authenticatedCustomerId }) {
  if (!db) {
    return { ok: false, status: 503, code: "DATABASE_REQUIRED", error: "Database connection required." };
  }
  if (!authenticatedCustomerId) {
    return { ok: false, status: 401, code: "AUTH_REQUIRED", error: "Authentication required." };
  }

  let stateHash;
  try {
    stateHash = hashOAuthState(rawState);
  } catch {
    return {
      ok: false,
      status: 400,
      code: "INVALID_OR_EXPIRED_OAUTH_STATE",
      error: UNIFORM_STATE_ERROR_MESSAGE,
      internalReason: "invalid_state_format",
    };
  }

  const consumed = await db.query(
    `UPDATE kyc_oauth_states
     SET used_at = NOW()
     WHERE state_hash = $1
       AND customer_id = $2
       AND used_at IS NULL
       AND expires_at > NOW()
     RETURNING id, customer_id, code_verifier_encrypted, booking_reference, expires_at, used_at`,
    [stateHash, authenticatedCustomerId]
  );

  if (consumed.rows.length === 1) {
    const row = consumed.rows[0];
    const codeVerifier = decryptSecretString(row.code_verifier_encrypted);
    return {
      ok: true,
      stateId: row.id,
      customerId: row.customer_id,
      bookingReference: row.booking_reference || null,
      codeVerifier,
      expiresAt: row.expires_at,
      usedAt: row.used_at,
    };
  }

  // Server-side diagnostic classification only; external HTTP status/code/message stay uniform
  let internalReason = "unknown_state";
  const existing = await db.query(
    `SELECT customer_id, used_at, expires_at
     FROM kyc_oauth_states
     WHERE state_hash = $1
     LIMIT 1`,
    [stateHash]
  );
  if (existing.rows.length > 0) {
    const row = existing.rows[0];
    if (String(row.customer_id) !== String(authenticatedCustomerId)) {
      internalReason = "customer_mismatch";
    } else if (row.used_at) {
      internalReason = "state_replayed";
    } else if (new Date(row.expires_at).getTime() <= Date.now()) {
      internalReason = "state_expired";
    }
  }

  return {
    ok: false,
    status: 400,
    code: "INVALID_OR_EXPIRED_OAUTH_STATE",
    error: UNIFORM_STATE_ERROR_MESSAGE,
    internalReason,
  };
}

/**
 * Validates preconditions for OAuth callback requests.
 * Fails closed while official DigiLocker endpoint specifications & credentials are absent.
 */
export function validateCallbackPreconditions({ query = {}, authenticatedUser, readiness = getDigiLockerReadiness() }) {
  if (!readiness.configured || !readiness.callbackEnabled) {
    return {
      ok: false,
      status: 503,
      code: "DIGILOCKER_UNAVAILABLE",
      error: "Official DigiLocker OAuth callback is currently disabled pending official partner configuration.",
    };
  }
  if (!authenticatedUser?.id) {
    return {
      ok: false,
      status: 401,
      code: "AUTH_REQUIRED",
      error: "Please log in to your Drive Your Dreams account before completing DigiLocker verification.",
    };
  }
  if (query.error) {
    return {
      ok: false,
      status: 400,
      code: "DIGILOCKER_CONSENT_DENIED",
      error: "DigiLocker authorization was cancelled or denied.",
    };
  }
  const code = String(query.code || "").trim();
  const state = String(query.state || "").trim();
  if (!code || !state) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_CALLBACK_PARAMETERS",
      error: "Missing required OAuth callback parameters.",
    };
  }
  return { ok: true, code, state };
}
