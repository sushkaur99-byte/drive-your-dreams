/**
 * Drive Your Dreams (DYD) — Verified Promotional Offers Engine
 *
 * Strict business rules:
 * - Never fabricates discounts, coupon codes, reward points, or promotional campaigns.
 * - Filters out expired, not-yet-started, inactive, or malformed offers server-side.
 * - Returns an empty array when no verified active offers exist.
 */

const VALID_DISCOUNT_TYPES = new Set(["percentage", "flat"]);

/**
 * Parses an ISO date/timestamp string into a valid Date, or null if invalid.
 */
function parseIsoTimestamp(raw) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Validates and normalizes a single promotional offer against the current timestamp.
 * Returns a sanitized client-safe offer object if active and valid, or null otherwise.
 */
export function evaluatePromotionalOffer(raw, now = new Date()) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.isActive !== true) return null;

  const id = String(raw.id || "").trim();
  const title = String(raw.title || "").trim();
  const description = String(raw.description || "").trim();
  const discountType = String(raw.discountType || "").trim().toLowerCase();
  const discountValue = Number(raw.discountValue);

  if (!id || !title || !description) return null;
  if (!VALID_DISCOUNT_TYPES.has(discountType)) return null;
  if (!Number.isFinite(discountValue) || discountValue <= 0) return null;
  if (discountType === "percentage" && discountValue > 100) return null;

  const validFromDate = parseIsoTimestamp(raw.validFrom);
  const validUntilDate = parseIsoTimestamp(raw.validUntil);
  if (!validFromDate || !validUntilDate) return null;
  if (validUntilDate.getTime() < validFromDate.getTime()) return null;

  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(nowMs)) return null;

  // Exclude not-yet-started and expired offers
  if (nowMs < validFromDate.getTime() || nowMs > validUntilDate.getTime()) {
    return null;
  }

  let minBookingAmount = null;
  if (raw.minBookingAmount !== null && raw.minBookingAmount !== undefined && raw.minBookingAmount !== "") {
    const parsedMin = Number(raw.minBookingAmount);
    if (!Number.isFinite(parsedMin) || parsedMin < 0) return null;
    minBookingAmount = parsedMin;
  }

  const eligibilityConditions = Array.isArray(raw.eligibilityConditions)
    ? raw.eligibilityConditions.map((item) => String(item || "").trim()).filter(Boolean)
    : [];

  const termsAndConditions = Array.isArray(raw.termsAndConditions)
    ? raw.termsAndConditions.map((item) => String(item || "").trim()).filter(Boolean)
    : [];

  return {
    id,
    title,
    description,
    discountType,
    discountValue,
    validFrom: validFromDate.toISOString(),
    validUntil: validUntilDate.toISOString(),
    minBookingAmount,
    eligibilityConditions,
    termsAndConditions,
  };
}

/**
 * Returns only verified, currently active promotional offers.
 * Defaults to an empty list — never invents promotional campaigns.
 */
export function getActivePromotionalOffers(rawOffers = [], { now = new Date() } = {}) {
  if (!Array.isArray(rawOffers) || rawOffers.length === 0) return [];
  const active = [];
  for (const item of rawOffers) {
    const evaluated = evaluatePromotionalOffer(item, now);
    if (evaluated) {
      active.push(evaluated);
    }
  }
  return active;
}
