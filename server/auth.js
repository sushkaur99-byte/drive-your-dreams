import crypto from "crypto";

export const SESSION_COOKIE_NAME = "dyd_session";
const SHORT_SESSION_MS = 24 * 60 * 60 * 1000; // 24 hours
const REMEMBER_SESSION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const RESET_CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes

/**
 * Hashes a password with Node's built-in scrypt and a per-user 16-byte random salt.
 * Format: scrypt$<saltHex>$<derivedKeyHex>
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash using timing-safe comparison.
 */
export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const storedBuf = Buffer.from(keyHex, "hex");
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function generateSessionToken() {
  return crypto.randomBytes(32).toString("hex");
}

export function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

export function generateResetCode() {
  // 6-digit numeric reset code generated via crypto.randomInt
  return String(crypto.randomInt(100000, 1000000));
}

export function getSessionDurationMs(rememberMe) {
  return rememberMe ? REMEMBER_SESSION_MS : SHORT_SESSION_MS;
}

export function getResetCodeExpiryDate() {
  return new Date(Date.now() + RESET_CODE_TTL_MS);
}

export function parseCookies(cookieHeader = "") {
  const map = {};
  if (!cookieHeader || typeof cookieHeader !== "string") return map;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        map[key] = decodeURIComponent(val);
      } catch {
        map[key] = val;
      }
    }
  }
  return map;
}

function shouldUseSecureCookie() {
  return process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
}

export function setSessionCookie(res, token, rememberMe = false) {
  const maxAgeSeconds = Math.floor(getSessionDurationMs(rememberMe) / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (shouldUseSecureCookie()) {
    parts.push("Secure");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearSessionCookie(res) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (shouldUseSecureCookie()) {
    parts.push("Secure");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function validatePasswordStrength(password) {
  const str = String(password || "");
  if (str.length < 8) {
    return { valid: false, error: "Password must be at least 8 characters long." };
  }
  if (str.length > 128) {
    return { valid: false, error: "Password must be 128 characters or fewer." };
  }
  return { valid: true };
}

/**
 * Strips password_hash and all private KYC document fields before sending user to client.
 */
export function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone || "",
    role: row.role || "customer",
    accountStatus: row.account_status || "active",
    kycVerified: Boolean(row.kyc_verified),
    city: row.city || "Lucknow",
    state: row.state || "Uttar Pradesh",
    createdAt: row.created_at || null,
  };
}
