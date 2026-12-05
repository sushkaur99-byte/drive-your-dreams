/**
 * Drive Your Dreams (DYD) — HTTP & OAuth Security Helpers (Phase B, Step 4A)
 *
 * Pure, testable helpers for:
 * - Sensitive request log path redaction (prevents OAuth code/state/token log leakage)
 * - Explicit CORS origin allowlist (never allows wildcard '*' with credentials)
 * - RFC 6749 no-store cache headers on OAuth endpoints
 * - Sliding-window rate limiting (per-user and per-IP)
 */

import fs from "fs";
import { SUPABASE_ROOT_CA_PEM } from "./supabase-ca.js";

const SENSITIVE_LOG_PREFIXES = ["/api/kyc", "/api/auth", "/api/admin/kyc"];
const SENSITIVE_QUERY_KEYS = new Set([
  "code",
  "state",
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "password",
  "secret",
  "code_verifier",
]);

/**
 * Returns a log-safe URL path for Express/Morgan logging.
 * For /api/kyc/*, /api/auth/*, and /api/admin/kyc/*, strips ALL query parameters completely.
 * For other routes, redacts any sensitive query parameter values.
 */
export function sanitizeRequestLogUrl(req) {
  const rawUrl = String(req?.originalUrl || req?.url || "/");
  const qIdx = rawUrl.indexOf("?");
  const pathOnly = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);
  const lowerPath = pathOnly.toLowerCase();

  if (SENSITIVE_LOG_PREFIXES.some((prefix) => lowerPath === prefix || lowerPath.startsWith(`${prefix}/`))) {
    return pathOnly;
  }

  if (qIdx === -1) return pathOnly;

  try {
    const parsed = new URL(rawUrl, "http://localhost");
    let modified = false;
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        parsed.searchParams.set(key, "[REDACTED]");
        modified = true;
      }
    }
    return modified ? `${parsed.pathname}${parsed.search}` : rawUrl;
  } catch {
    return pathOnly;
  }
}

/**
 * Builds the explicit set of trusted CORS origins.
 * - Rejects wildcard '*' (unsafe with credentials: true).
 * - In production, allows ONLY explicitly configured ALLOWED_ORIGINS / APP_ORIGIN.
 * - In development, also allows the exact local DYD development origins.
 */
export function buildAllowedCorsOrigins(env = process.env) {
  const allowed = new Set();
  const isProd = String(env?.NODE_ENV || "").trim().toLowerCase() === "production";

  const configuredRaw = [env?.ALLOWED_ORIGINS, env?.APP_ORIGIN].filter(Boolean).join(",");
  for (const entry of configuredRaw.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed || trimmed === "*") continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        allowed.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin entries
    }
  }

  if (!isProd) {
    const port = String(env?.PORT || "3000").trim();
    for (const localOrigin of [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:5173",
      "http://127.0.0.1:5173",
      `http://localhost:${port}`,
      `http://127.0.0.1:${port}`,
    ]) {
      try {
        allowed.add(new URL(localOrigin).origin);
      } catch {
        // Ignore invalid PORT
      }
    }
  }

  return allowed;
}

/**
 * Evaluates whether an incoming Origin header is permitted for credentialed CORS.
 * Returns true for same-origin/non-browser requests (no Origin header) or explicitly
 * allowlisted origins; returns false for unknown origins or '*'.
 */
export function isCorsOriginAllowed(origin, allowedOrigins) {
  if (!origin) return true;
  const trimmed = String(origin).trim();
  if (!trimmed || trimmed === "*") return false;
  return allowedOrigins.has(trimmed);
}

/**
 * Applies strict RFC 6749 no-store cache headers to OAuth and sensitive KYC responses.
 */
export function setNoStoreHeaders(res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
}

/**
 * Express middleware ensuring OAuth responses (including error responses) are never cached.
 */
export function noStoreMiddleware(_req, res, next) {
  setNoStoreHeaders(res);
  next();
}

/**
 * Builds a hardened PostgreSQL SSL configuration (Phase 8, Step 4 / H4).
 * - Production ALWAYS enforces rejectUnauthorized: true (never silently disables TLS verification).
 * - Non-production defaults to rejectUnauthorized: true for remote databases (e.g. Supabase).
 * - Supports explicit CA PEM via DB_SSL_CA_PATH or DB_SSL_CA_CERT.
 * - Allows plain TCP only for local localhost/127.0.0.1 in non-production when PGSSLMODE=disable.
 * - Never logs or returns DATABASE_URL or credentials.
 */
export function buildPostgresSslConfig(env = process.env) {
  const dbUrl = normalizeRawDatabaseUrl(env?.DATABASE_URL);
  const isProd = String(env?.NODE_ENV || "").trim().toLowerCase() === "production";
  const sslMode = String(env?.PGSSLMODE || "").trim().toLowerCase();
  const isLocalHost = /@(localhost|127\.0\.0\.1|::1)(:|\/)/i.test(dbUrl);

  if (!isProd && isLocalHost && sslMode === "disable") {
    return false;
  }

  const useSsl = isProd || !isLocalHost || sslMode === "require" || sslMode === "verify-full" || sslMode === "verify-ca";
  if (!useSsl) {
    return false;
  }

  // Production always enforces strict certificate verification.
  // Non-production defaults to true; only an explicit dev opt-out (DB_SSL_REJECT_UNAUTHORIZED=false) weakens it.
  const rejectUnauthorized = isProd
    ? true
    : String(env?.DB_SSL_REJECT_UNAUTHORIZED || "true").trim().toLowerCase() !== "false";

  const sslConfig = { rejectUnauthorized };

  const caPath = String(env?.DB_SSL_CA_PATH || "").trim();
  const caInline = String(env?.DB_SSL_CA_CERT || "").trim();
  if (caPath) {
    const stat = fs.lstatSync(caPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0 || stat.size > 1024 * 1024) {
      throw new Error("DB_SSL_CA_PATH must point to a valid non-empty CA PEM file (<= 1 MB).");
    }
    sslConfig.ca = fs.readFileSync(caPath, "utf8");
  } else if (caInline) {
    sslConfig.ca = caInline.replace(/\\n/g, "\n");
  } else if (/\.supabase\.(co|com)(:|\/|$)/i.test(dbUrl)) {
    sslConfig.ca = SUPABASE_ROOT_CA_PEM;
  }

  return sslConfig;
}

/**
 * Builds Helmet Content-Security-Policy directives tailored to DYD's actual resources (Phase 8, Step 4 / M1).
 * - No 'unsafe-eval', no 'unsafe-inline' on scriptSrc, no broad '*' wildcards.
 * - 'unsafe-inline' is restricted strictly to styleSrc for React/Motion inline style attributes.
 * - upgradeInsecureRequests is enabled in production only (omitted on local HTTP dev).
 */
export function buildHelmetCspDirectives(env = process.env) {
  const isProd = String(env?.NODE_ENV || "").trim().toLowerCase() === "production";
  const imgSrc = [
    "'self'",
    "data:",
    "blob:",
    "https://tile.openstreetmap.org",
    "https://*.tile.openstreetmap.org",
  ];
  const rawSupaUrl = String(env?.SUPABASE_URL || "").trim();
  if (rawSupaUrl) {
    try {
      const supaOrigin = new URL(rawSupaUrl).origin;
      if (supaOrigin && !imgSrc.includes(supaOrigin)) {
        imgSrc.push(supaOrigin);
      }
    } catch {
      // Ignore malformed SUPABASE_URL in CSP builder
    }
  }
  const directives = {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
    imgSrc,
    connectSrc: ["'self'"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'self'"],
  };
  if (isProd) {
    directives.upgradeInsecureRequests = [];
  } else {
    directives.upgradeInsecureRequests = null;
  }
  return directives;
}

const MATCHING_QUOTE_PAIRS = [
  ['"', '"'],
  ["'", "'"],
  ["\u201C", "\u201D"],
  ["\u2018", "\u2019"],
];

function stripEdgeWhitespaceAndInvisibles(value) {
  return String(value ?? "").replace(/^[\s\u200B-\u200D\uFEFF]+|[\s\u200B-\u200D\uFEFF]+$/g, "");
}

function normalizeRawDatabaseUrl(rawValue) {
  if (typeof rawValue !== "string") return "";
  let cleaned = stripEdgeWhitespaceAndInvisibles(rawValue);
  if (/^DATABASE_URL\s*=/i.test(cleaned)) {
    cleaned = stripEdgeWhitespaceAndInvisibles(cleaned.replace(/^DATABASE_URL\s*=/i, ""));
  }
  for (const [open, close] of MATCHING_QUOTE_PAIRS) {
    if (cleaned.length >= 2 && cleaned.startsWith(open) && cleaned.endsWith(close)) {
      cleaned = stripEdgeWhitespaceAndInvisibles(cleaned.slice(open.length, cleaned.length - close.length));
      break;
    }
  }
  return cleaned;
}

/**
 * Normalizes common accidental DATABASE_URL formatting issues (surrounding whitespace,
 * leading DATABASE_URL= prefix, matching straight/smart quotes) and then strictly validates
 * the PostgreSQL protocol, hostname, and port before passing to pg.Pool.
 * Prevents pg-connection-string from silently falling back to hostname "base".
 * Never includes the raw connection string, username, or password in error messages.
 */
export function validateDatabaseUrl(rawValue) {
  const fail = (message) => {
    const err = new Error(message);
    err.code = "INVALID_DATABASE_URL";
    throw err;
  };

  if (typeof rawValue !== "string" || rawValue.length === 0) {
    fail("DATABASE_URL is missing or empty.");
  }

  const normalized = normalizeRawDatabaseUrl(rawValue);
  if (!normalized) {
    fail("DATABASE_URL is missing or empty.");
  }

  if (/[\s\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/.test(normalized)) {
    fail("DATABASE_URL must not contain internal whitespace or invisible control characters.");
  }

  if (/^["'\u201C\u201D\u2018\u2019]|["'\u201C\u201D\u2018\u2019]$/.test(normalized)) {
    fail("DATABASE_URL contains unmatched surrounding quotes.");
  }

  if (!/^postgres(?:ql)?:\/\//i.test(normalized)) {
    fail("DATABASE_URL must start with postgres:// or postgresql://.");
  }

  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    fail("DATABASE_URL is not a valid PostgreSQL connection URL (verify special characters in password are URL-encoded).");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    fail("DATABASE_URL must use the postgres:// or postgresql:// protocol.");
  }

  const hostname = String(parsed.hostname || "").trim().toLowerCase();
  const isLocalHost =
    hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
  const isFqdn = hostname.includes(".") && !hostname.startsWith(".") && !hostname.endsWith(".");

  if (!hostname || hostname === "base" || (!isLocalHost && !isFqdn)) {
    fail("DATABASE_URL must contain a valid PostgreSQL hostname.");
  }

  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      fail("DATABASE_URL must contain a valid PostgreSQL port.");
    }
  }

  return { connectionString: normalized, parsed };
}

/**
 * Builds serverless-safe pg.Pool options while preserving local development behavior.
 * Compatible with Supabase Transaction Pooler (PgBouncer port 6543) because DYD uses
 * zero named prepared statements and wraps transactions in BEGIN/COMMIT/ROLLBACK.
 */
export function buildPostgresPoolConfig(env = process.env, sslConfig = undefined) {
  const { parsed } = validateDatabaseUrl(env?.DATABASE_URL);
  // Prevent pg-connection-string's ?ssl=... / ?sslmode=... query params from overriding our hardened sslConfig object (including bundled/custom CA)
  if (sslConfig && typeof sslConfig === "object") {
    for (const param of ["ssl", "sslmode", "sslrootcert", "sslcert", "sslkey", "uselibpqcompat"]) {
      if (parsed.searchParams.has(param)) {
        parsed.searchParams.delete(param);
      }
    }
  }
  const connectionString = parsed.toString();
  const isVercel = Boolean(env?.VERCEL);
  const max = parsePositiveIntEnv(env?.DB_POOL_MAX, isVercel ? 3 : 10, {
    min: 1,
    max: isVercel ? 20 : 50,
  });

  const config = {
    connectionString,
    ssl: sslConfig,
    max,
    idleTimeoutMillis: isVercel ? 10000 : 30000,
    connectionTimeoutMillis: isVercel ? 5000 : 10000,
  };
  if (isVercel) {
    config.allowExitOnIdle = true;
  }
  return config;
}

/**
 * Resolves the client IP safely without trusting spoofed X-Forwarded-For headers
 * unless Express `trust proxy` is explicitly configured.
 */
export function getTrustedClientIp(req) {
  const trustProxy = Boolean(req?.app?.get?.("trust proxy"));
  if (trustProxy && req?.ip) {
    return String(req.ip).trim() || "unknown";
  }
  return String(req?.socket?.remoteAddress || req?.connection?.remoteAddress || "unknown").trim() || "unknown";
}

/**
 * Parses a positive integer rate-limit configuration value with safe fallback.
 */
export function parsePositiveIntEnv(raw, fallback, { min = 1, max = 10000 } = {}) {
  const parsed = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

/**
 * Role-scoped serializer for GET /api/bookings/:reference (Phase 8, Step 2 / H1).
 * - Unauthenticated: minimal public booking status ONLY (zero name, address, email, phone, or KYC).
 * - Owner Customer / Admin: full booking details (excluding any KYC fields).
 * - Assigned Approved Vendor: fulfillment details with masked guest label (zero email/phone/KYC).
 */
export function formatBookingReferenceView(booking, accessLevel, { maskNameForVendor } = {}) {
  if (!booking) return null;

  if (accessLevel === "public") {
    return {
      booking_reference: booking.booking_reference,
      vehicle_name: booking.vehicle_name,
      pickup_date: booking.pickup_date,
      return_date: booking.return_date,
      status: booking.status,
      payment_status: booking.payment_status,
      created_at: booking.created_at,
    };
  }

  if (accessLevel === "vendor") {
    const guestLabel =
      typeof maskNameForVendor === "function" ? maskNameForVendor(booking.customer_name) : "Verified Guest";
    return {
      booking_reference: booking.booking_reference,
      vehicle_slug: booking.vehicle_slug,
      vehicle_name: booking.vehicle_name,
      guest_label: guestLabel,
      pickup_location: booking.pickup_location,
      drop_location: booking.drop_location,
      pickup_date: booking.pickup_date,
      return_date: booking.return_date,
      pickup_time: booking.pickup_time,
      return_time: booking.return_time,
      rental_days: booking.rental_days,
      included_km: booking.included_km,
      total_rental_payable: Number(booking.total_rental_payable ?? booking.estimated_rental),
      status: booking.status,
      payment_status: booking.payment_status,
      created_at: booking.created_at,
    };
  }

  // "owner" (authenticated booking customer) or "admin"
  return {
    booking_reference: booking.booking_reference,
    vehicle_slug: booking.vehicle_slug,
    vehicle_name: booking.vehicle_name,
    pickup_location: booking.pickup_location,
    drop_location: booking.drop_location,
    pickup_address: booking.pickup_address || null,
    drop_address: booking.drop_address || null,
    pickup_date: booking.pickup_date,
    return_date: booking.return_date,
    pickup_time: booking.pickup_time,
    return_time: booking.return_time,
    rental_days: booking.rental_days,
    included_km: booking.included_km,
    extra_km_rate: Number(booking.extra_km_rate),
    total_rental_payable: Number(booking.total_rental_payable ?? booking.estimated_rental),
    security_deposit_amount:
      booking.security_deposit_amount != null ? Number(booking.security_deposit_amount) : null,
    security_deposit_note: booking.security_deposit_note || "To be discussed manually",
    pricing_breakdown: booking.pricing_breakdown || null,
    status: booking.status,
    payment_status: booking.payment_status,
    customer_name: booking.customer_name,
    customer_email: booking.customer_email || null,
    customer_phone: booking.customer_phone || null,
    created_at: booking.created_at,
  };
}

/**
 * Creates an in-memory fixed-window rate limiter keyed by an explicit caller-supplied key
 * (such as server-verified req.authUser.id or req.ip — never client-supplied user IDs).
 */
export function createKeyedRateLimiter({ maxAttempts = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const buckets = new Map();

  function check(key, now = Date.now()) {
    const cleanKey = String(key || "unknown");
    const entry = buckets.get(cleanKey);
    if (!entry || now > entry.resetAt) {
      buckets.set(cleanKey, { count: 1, resetAt: now + windowMs });
      return { allowed: true, remaining: Math.max(0, maxAttempts - 1), retryAfterSec: 0 };
    }
    if (entry.count >= maxAttempts) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
      };
    }
    entry.count += 1;
    return { allowed: true, remaining: Math.max(0, maxAttempts - entry.count), retryAfterSec: 0 };
  }

  function reset() {
    buckets.clear();
  }

  return { check, reset };
}
