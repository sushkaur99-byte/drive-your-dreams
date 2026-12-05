import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { Pool } from "pg";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  ACTIVE_BOOKING_STATUSES,
  calculateBookingPricing,
  generateBookingReference,
  getDefaultPricingConfig,
  intervalsOverlap,
  parseBookingWindow,
  validateBookingLocations,
  validateCustomerDetails,
} from "./server/pricing.js";
import {
  LOCATION_RETENTION_DAYS,
  MIN_PING_INTERVAL_MS,
  computeTrackingSignalStatus,
  initiateHandoverSessionForBooking,
  isBookingOwnedByCustomer,
  pruneExpiredLocationData,
  startTrackingSessionForBooking,
  stopTrackingSessionForBooking,
  validateLocationPayload,
} from "./server/tracking.js";
import {
  SESSION_COOKIE_NAME,
  clearSessionCookie,
  generateResetCode,
  generateSessionToken,
  getResetCodeExpiryDate,
  getSessionDurationMs,
  hashPassword,
  hashToken,
  parseCookies,
  sanitizeUser,
  setSessionCookie,
  validatePasswordStrength,
  verifyPassword,
} from "./server/auth.js";
import { getEmailConfig } from "./server/integrations/email.js";
import { getWhatsAppConfig } from "./server/integrations/whatsapp.js";
import {
  dispatchNotificationSafely,
  notifyBookingCancelled,
  notifyBookingCreated,
  notifyPasswordReset,
  notifyVehicleApprovalDecision,
  notifyVendorApplication,
  notifyVendorPayoutSettled,
  notifyVendorStatusDecision,
  notifyWelcomeRegistration,
} from "./server/integrations/notifications.js";
import {
  ALLOWED_KYC_DOCUMENT_TYPES,
  evaluateBookingHandoverKycEligibility,
  extractLast4,
  hashSensitiveIdentifier,
  parseAndValidateKycUpload,
  readDecryptedKycDocument,
  storeEncryptedKycDocument,
} from "./server/kyc-storage.js";
import { getActivePromotionalOffers } from "./server/offers.js";
import {
  buildAllowedCorsOrigins,
  buildHelmetCspDirectives,
  buildPostgresPoolConfig,
  buildPostgresSslConfig,
  createKeyedRateLimiter,
  formatBookingReferenceView,
  getTrustedClientIp,
  isCorsOriginAllowed,
  noStoreMiddleware,
  parsePositiveIntEnv,
  sanitizeRequestLogUrl,
  setNoStoreHeaders,
} from "./server/security.js";
import {
  normalizeVendorDocumentType,
  parseAndValidateVendorDocument,
  readDecryptedVendorDocument,
  sanitizeVendorDocForClient,
  storeEncryptedVendorDocument,
} from "./server/vendor-doc-storage.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const IS_VERCEL = Boolean(process.env.VERCEL);
if (IS_VERCEL || process.env.TRUST_PROXY === "1" || process.env.TRUST_PROXY === "true") {
  // Trust the single immediate edge proxy hop (Vercel) without trusting arbitrary spoofed hops
  app.set("trust proxy", 1);
}
const ALLOWED_CORS_ORIGINS = buildAllowedCorsOrigins(process.env);

// Configurable rate limits for booking creation, booking lookup, and reverse-geocoding (Phase 8, Step 2 / H3)
const BOOKING_RATE_WINDOW_MS = parsePositiveIntEnv(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000, { min: 1000, max: 86400000 });
const bookingCreateIpLimiter = createKeyedRateLimiter({
  maxAttempts: parsePositiveIntEnv(process.env.RATE_LIMIT_BOOKINGS_IP_MAX, 15, { min: 1, max: 500 }),
  windowMs: BOOKING_RATE_WINDOW_MS,
});
const bookingCreateUserLimiter = createKeyedRateLimiter({
  maxAttempts: parsePositiveIntEnv(process.env.RATE_LIMIT_BOOKINGS_USER_MAX, 10, { min: 1, max: 500 }),
  windowMs: BOOKING_RATE_WINDOW_MS,
});
const bookingLookupIpLimiter = createKeyedRateLimiter({
  maxAttempts: parsePositiveIntEnv(process.env.RATE_LIMIT_BOOKING_LOOKUP_IP_MAX, 30, { min: 1, max: 1000 }),
  windowMs: BOOKING_RATE_WINDOW_MS,
});
const reverseGeocodeIpLimiter = createKeyedRateLimiter({
  maxAttempts: parsePositiveIntEnv(process.env.RATE_LIMIT_GEOCODE_IP_MAX, 40, { min: 1, max: 1000 }),
  windowMs: BOOKING_RATE_WINDOW_MS,
});

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: buildHelmetCspDirectives(process.env),
    },
    crossOriginEmbedderPolicy: false,
  })
);
app.use(
  cors({
    origin(origin, callback) {
      if (isCorsOriginAllowed(origin, ALLOWED_CORS_ORIGINS)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  })
);
morgan.token("safe-url", (req) => sanitizeRequestLogUrl(req));
app.use(morgan(":method :safe-url :status :response-time ms - :res[content-length]"));

app.use(express.json({ limit: "4.5mb" }));

// 1. Serve the React + Vite production build from dist (never cache index.html so rebuilds appear immediately)
app.use(
  express.static(path.join(__dirname, "dist"), {
    setHeaders(res, filePath) {
      if (filePath.endsWith(".html")) {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      }
    },
  })
);

// 2. Also serve public directory as static asset fallback
app.use(express.static(path.join(__dirname, "public")));

// 2b. Serve uploaded vendor vehicle images & documents with nosniff header
const UPLOADS_DIR = path.join(__dirname, "uploads");
app.use(
  "/uploads",
  express.static(UPLOADS_DIR, {
    setHeaders(res) {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "public, max-age=86400");
    },
  })
);

function classifyDbInitError(err) {
  if (err?.code === "INVALID_DATABASE_URL" && typeof err?.message === "string" && err.message) {
    return { code: "INVALID_DATABASE_URL", reason: err.message };
  }
  const msg = String(err?.message || "");
  if (err?.code === "ENOENT" || msg.includes("DB_SSL_CA_PATH")) {
    return {
      code: err?.code === "ENOENT" ? "ENOENT" : "INVALID_SSL_CA_PATH",
      reason: "DB_SSL_CA_PATH is invalid or unreadable.",
    };
  }
  return { code: "POOL_INIT_FAILED", reason: "Database pool initialization failed." };
}

// Supabase / PostgreSQL Pool
let pool = null;
let dbInitError = null;
if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim() !== "") {
  try {
    const sslConfig = buildPostgresSslConfig(process.env);
    if (sslConfig && sslConfig.rejectUnauthorized === false) {
      console.warn("[DB] Warning: DB_SSL_REJECT_UNAUTHORIZED=false is set in non-production mode.");
    }
    pool = new Pool(buildPostgresPoolConfig(process.env, sslConfig));
    pool.on("connect", () => console.log("[DB] Connected to PostgreSQL / Supabase"));
    pool.on("error", (err) => console.error("[DB] Unexpected error on idle client", err.message));
  } catch (e) {
    dbInitError = classifyDbInitError(e);
    console.error("[DB] Pool initialization failed:", dbInitError.code, dbInitError.reason);
    pool = null;
  }
}

function isPersistentDatabaseRequired() {
  return (
    IS_VERCEL ||
    String(process.env.NODE_ENV || "").trim().toLowerCase() === "production" ||
    Boolean(dbInitError)
  );
}

function ensureAuthDatabaseAvailable(res) {
  if (pool || !isPersistentDatabaseRequired()) {
    return true;
  }
  const reason = dbInitError ? "db_init_failed" : "db_not_configured";
  console.error(`[AUTH] Persistent database unavailable (${reason}). Refusing silent in-memory fallback.`);
  res.status(503).json({
    error: "Authentication service is temporarily unavailable. Please try again shortly.",
  });
  return false;
}

// Per-vehicle async lock for concurrency-safe booking in in-memory mode
const vehicleLocks = new Map();
// Recent booking idempotency keys (prevents duplicate submissions on double-click / retry)
const recentIdempotencyKeys = new Map();
const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;

function pruneIdempotencyKeys() {
  const now = Date.now();
  for (const [key, entry] of recentIdempotencyKeys.entries()) {
    if (now - entry.createdAt > IDEMPOTENCY_TTL_MS) {
      recentIdempotencyKeys.delete(key);
    }
  }
}

function isDatabaseConnectivityError(err) {
  if (!err) return false;
  const code = String(err.code || "");
  return (
    code === "DB_UNAVAILABLE" ||
    code === "ECONNREFUSED" ||
    code === "ECONNRESET" ||
    code === "ENOTFOUND" ||
    code === "ETIMEDOUT" ||
    code === "EPIPE" ||
    code === "EAI_AGAIN" ||
    code === "SELF_SIGNED_CERT_IN_CHAIN" ||
    code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "CERT_HAS_EXPIRED" ||
    code === "ERR_TLS_CERT_ALTNAME_INVALID" ||
    code === "28P01" ||
    code === "28000" ||
    code === "53300" ||
    code === "57P01" ||
    code === "57P02" ||
    code === "57P03" ||
    code.startsWith("08")
  );
}
async function withVehicleLock(key, fn) {
  const previous = vehicleLocks.get(key) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => next);
  vehicleLocks.set(key, chained);
  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (vehicleLocks.get(key) === chained) {
      vehicleLocks.delete(key);
    }
  }
}

// Synchronized 13-vehicle fleet fallback (used only when DATABASE_URL is not configured)
const fallbackVehicles = [
  {
    id: "v-01",
    slug: "mahindra-scorpio-n",
    name: "Mahindra Scorpio N",
    variant: "Scorpio N",
    year: 2024,
    category: "SUV & Family",
    body_type: "SUV",
    fuel: "Diesel",
    transmission: "Manual",
    seats: 7,
    daily_price: 5500,
    km_per_day: 220,
    extra_km_rate: 20,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "2.2L mHawk Diesel (175 HP)",
    mileage: "14.0 km/l",
    is_available: true,
    is_featured: true,
    image_primary: "/images/vehicles/mahindra-scorpio-n/primary.jpg",
  },
  {
    id: "v-02",
    slug: "hyundai-creta",
    name: "Hyundai Creta",
    variant: "SX",
    year: 2025,
    category: "SUV & Family",
    body_type: "SUV",
    fuel: "Diesel",
    transmission: "Manual",
    seats: 5,
    daily_price: 5000,
    km_per_day: 220,
    extra_km_rate: 20,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "1.5L CRDi Diesel (116 HP)",
    mileage: "18.0 km/l",
    is_available: true,
    is_featured: true,
    image_primary: "/images/vehicles/hyundai-creta/primary.jpg",
  },
  {
    id: "v-03",
    slug: "hyundai-verna",
    name: "Hyundai Verna",
    variant: "SX (Petrol)",
    year: 2025,
    category: "SUV & Family",
    body_type: "Sedan",
    fuel: "Petrol",
    transmission: "Manual",
    seats: 5,
    daily_price: 4500,
    km_per_day: 220,
    extra_km_rate: 20,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "1.5L Turbo GDi (160 HP)",
    mileage: "17.0 km/l",
    is_available: true,
    is_featured: false,
    image_primary: "/images/vehicles/hyundai-verna/primary.jpg",
  },
  {
    id: "v-04",
    slug: "mahindra-xuv700",
    name: "Mahindra XUV700",
    variant: "XUV700",
    year: 2024,
    category: "SUV & Family",
    body_type: "SUV",
    fuel: "Diesel",
    transmission: "Manual",
    seats: 7,
    daily_price: 7500,
    km_per_day: 220,
    extra_km_rate: 20,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "2.2L mHawk CRDe (185 HP)",
    mileage: "13.5 km/l",
    is_available: true,
    is_featured: true,
    image_primary: "/images/vehicles/mahindra-xuv700/primary.jpg",
  },
  {
    id: "v-05",
    slug: "honda-city",
    name: "Honda City",
    variant: "VX",
    year: 2025,
    category: "SUV & Family",
    body_type: "Sedan",
    fuel: "Petrol",
    transmission: "Manual",
    seats: 5,
    daily_price: 3500,
    km_per_day: 220,
    extra_km_rate: 15,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "1.5L i-VTEC DOHC (121 HP)",
    mileage: "17.8 km/l",
    is_available: true,
    is_featured: false,
    image_primary: "/images/vehicles/honda-city/primary.jpg",
  },
  {
    id: "v-06",
    slug: "mahindra-scorpio-classic",
    name: "Mahindra Scorpio Classic",
    variant: "S11",
    year: 2021,
    category: "SUV & Family",
    body_type: "SUV",
    fuel: "Diesel",
    transmission: "Manual",
    seats: 7,
    daily_price: 7500,
    km_per_day: 220,
    extra_km_rate: 20,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "2.2L mHawk Diesel (132 HP)",
    mileage: "14.5 km/l",
    is_available: true,
    is_featured: false,
    image_primary: "/images/vehicles/mahindra-scorpio-classic/primary.jpg",
  },
  {
    id: "v-07",
    slug: "kia-sonet",
    name: "Kia Sonet",
    variant: "HTK+",
    year: 2025,
    category: "SUV & Family",
    body_type: "Hatchback",
    fuel: "Petrol",
    transmission: "Manual",
    seats: 5,
    daily_price: 3500,
    km_per_day: 220,
    extra_km_rate: 15,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "1.2L Smartstream (83 HP)",
    mileage: "18.4 km/l",
    is_available: true,
    is_featured: false,
    image_primary: "/images/vehicles/kia-sonet/primary.jpg",
  },
  {
    id: "v-08",
    slug: "maruti-suzuki-ciaz",
    name: "Maruti Suzuki Ciaz",
    variant: "Alpha",
    year: 2019,
    category: "SUV & Family",
    body_type: "Sedan",
    fuel: "Petrol",
    transmission: "Manual",
    seats: 5,
    daily_price: 4000,
    km_per_day: 220,
    extra_km_rate: 15,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "1.5L K15 Smart Hybrid (105 HP)",
    mileage: "20.6 km/l",
    is_available: true,
    is_featured: false,
    image_primary: "/images/vehicles/maruti-suzuki-ciaz/primary.jpg",
  },
  {
    id: "v-09",
    slug: "kia-carens",
    name: "Kia Carens",
    variant: "Prestige",
    year: 2026,
    category: "SUV & Family",
    body_type: "MUV",
    fuel: "Diesel",
    transmission: "Manual",
    seats: 7,
    daily_price: 7000,
    km_per_day: 220,
    extra_km_rate: 15,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "1.5L CRDi VGT (115 HP)",
    mileage: "16.8 km/l",
    is_available: true,
    is_featured: false,
    image_primary: "/images/vehicles/kia-carens/primary.jpg",
  },
  {
    id: "v-10",
    slug: "hyundai-venue",
    name: "Hyundai Venue",
    variant: "S (Petrol)",
    year: 2024,
    category: "SUV & Family",
    body_type: "SUV",
    fuel: "Petrol",
    transmission: "Manual",
    seats: 5,
    daily_price: 3500,
    km_per_day: 220,
    extra_km_rate: 15,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "1.2L Kappa Petrol (83 HP)",
    mileage: "17.5 km/l",
    is_available: true,
    is_featured: false,
    image_primary: "/images/vehicles/hyundai-venue/primary.jpg",
  },
  {
    id: "v-11",
    slug: "audi-a6-matrix",
    name: "Audi A6 Matrix",
    variant: "A6 Matrix",
    year: 2019,
    category: "Luxury",
    body_type: "Luxury",
    fuel: "Diesel",
    transmission: "Automatic",
    seats: 5,
    daily_price: 29999,
    km_per_day: 200,
    extra_km_rate: 50,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "2.0L TDI Ultra (190 HP)",
    mileage: "16.5 km/l",
    is_available: true,
    is_featured: true,
    image_primary: "/images/vehicles/audi-a6-matrix/primary.jpg",
  },
  {
    id: "v-12",
    slug: "bmw-520d",
    name: "BMW 520d",
    variant: "F10",
    year: 2017,
    category: "Luxury",
    body_type: "Luxury",
    fuel: "Diesel",
    transmission: "Automatic",
    seats: 5,
    daily_price: 25999,
    km_per_day: 200,
    extra_km_rate: 40,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "2.0L TwinPower Turbo (190 HP)",
    mileage: "18.2 km/l",
    is_available: true,
    is_featured: true,
    image_primary: "/images/vehicles/bmw-520d/primary.jpg",
  },
  {
    id: "v-13",
    slug: "mahindra-thar-roxx",
    name: "Mahindra Thar ROXX",
    variant: "AX7 L (4x4)",
    year: 2026,
    category: "SUV & Family",
    body_type: "SUV",
    fuel: "Diesel",
    transmission: "Manual",
    seats: 5,
    daily_price: 6500,
    km_per_day: 220,
    extra_km_rate: 25,
    security_deposit: null,
    deposit_note: "To be discussed manually",
    engine: "2.2L mHawk 4x4 Diesel (175 HP)",
    mileage: "13.8 km/l",
    is_available: true,
    is_featured: true,
    image_primary: "/images/vehicles/mahindra-thar-roxx/primary.jpg",
  },
];

// Real runtime stores (never pre-populated with fake bookings or dummy customers)
const fallbackBookings = [];
const fallbackCustomers = [];
const fallbackSessions = new Map();
const fallbackResetTokens = [];

const fallbackTestimonials = [
  {
    id: "sample-1",
    customer_name: "Sample Guest — Wedding",
    initials: "WG",
    quote:
      "Sample preview quote: Highlight a guest's experience with bridal sedan presentation, chauffeur etiquette, and punctual airport handover in Lucknow.",
    service_category: "Wedding & Chauffeur Service",
    location: "Gomti Nagar, Lucknow",
    rating: 5,
    verified_booking: false,
    is_sample: true,
    is_published: true,
    created_at: new Date().toISOString(),
  },
  {
    id: "sample-2",
    customer_name: "Sample Guest — Corporate",
    initials: "CG",
    quote:
      "Sample preview quote: Share genuine business traveller feedback covering vehicle comfort, quiet cabins, and seamless schedule coordination.",
    service_category: "Corporate Chauffeur Drive",
    location: "Hazratganj, Lucknow",
    rating: 5,
    verified_booking: false,
    is_sample: true,
    is_published: true,
    created_at: new Date(Date.now() - 1000).toISOString(),
  },
  {
    id: "sample-3",
    customer_name: "Sample Guest — Outstation",
    initials: "OG",
    quote:
      "Sample preview quote: Feature authentic family journey reviews noting transparent kilometre allowances, spotless interiors, and road support.",
    service_category: "Self-Drive Outstation",
    location: "Lucknow · Ayodhya Route",
    rating: 5,
    verified_booking: false,
    is_sample: true,
    is_published: true,
    created_at: new Date(Date.now() - 2000).toISOString(),
  },
];

function computeInitials(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DY";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function maskEmail(email = "") {
  const [local, domain] = String(email).split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

function maskPhone(phone = "") {
  const digits = String(phone).replace(/\D/g, "");
  if (digits.length < 4) return "****";
  return `******${digits.slice(-4)}`;
}

// ============================================================================
// Database & Availability Helpers
// ============================================================================

async function getPricingConfig(client = null) {
  const runner = client || pool;
  if (runner) {
    try {
      const result = await runner.query("SELECT * FROM pricing_config WHERE id = 'default' LIMIT 1");
      if (result.rows && result.rows.length > 0) {
        return result.rows[0];
      }
    } catch (err) {
      console.warn("[PricingConfig] Using default config:", err.message);
    }
  }
  return getDefaultPricingConfig();
}

async function getAllVehiclesFromStore() {
  if (pool) {
    const result = await pool.query("SELECT * FROM vehicles ORDER BY daily_price ASC");
    return { vehicles: result.rows || [], source: "database" };
  }
  return { vehicles: [...fallbackVehicles], source: "memory" };
}

async function findVehicleBySlug(slug, client = null, { forUpdate = false } = {}) {
  const runner = client || pool;
  if (runner) {
    const lockClause = forUpdate && client ? " FOR UPDATE" : "";
    const result = await runner.query(`SELECT * FROM vehicles WHERE slug = $1${lockClause}`, [slug]);
    return { vehicle: result.rows?.[0] || null, source: "database" };
  }
  const found = fallbackVehicles.find((v) => v.slug === slug) || null;
  return { vehicle: found, source: "memory" };
}

async function findOverlappingBookingsForVehicle(vehicle, window, config, client = null) {
  const bufferHours = Number(config.buffer_hours_between_bookings) || 0;
  const runner = client || pool;

  if (runner && vehicle.id && !String(vehicle.id).startsWith("v-")) {
    const query = `
      SELECT id, booking_reference, pickup_at, return_at, pickup_date, return_date, pickup_time, return_time, status
      FROM bookings
      WHERE (vehicle_id = $1 OR vehicle_slug = $2)
        AND status = ANY($3::text[])
        AND (
          (pickup_at IS NOT NULL AND return_at IS NOT NULL
            AND (pickup_at - ($6 * INTERVAL '1 hour')) < $5::timestamptz
            AND (return_at + ($6 * INTERVAL '1 hour')) > $4::timestamptz)
          OR
          (pickup_at IS NULL AND pickup_date <= $5::date AND return_date >= $4::date)
        )
    `;
    const result = await runner.query(query, [
      vehicle.id,
      vehicle.slug,
      ACTIVE_BOOKING_STATUSES,
      window.pickupAt,
      window.returnAt,
      bufferHours,
    ]);
    return result.rows || [];
  }

  // In-memory store check
  return fallbackBookings.filter((b) => {
    const sameVehicle = b.vehicle_slug === vehicle.slug || b.vehicle_id === vehicle.id;
    if (!sameVehicle) return false;
    if (!ACTIVE_BOOKING_STATUSES.includes(b.status)) return false;
    const bStart = b.pickup_at || `${b.pickup_date}T00:00:00+05:30`;
    const bEnd = b.return_at || `${b.return_date}T23:59:59+05:30`;
    return intervalsOverlap(bStart, bEnd, window.pickupAt, window.returnAt, bufferHours);
  });
}

async function getOverlappingVehicleKeys(window, config) {
  const bufferHours = Number(config.buffer_hours_between_bookings) || 0;
  const blockedIds = new Set();
  const blockedSlugs = new Set();

  if (pool) {
    const result = await pool.query(
      `
      SELECT vehicle_id, vehicle_slug
      FROM bookings
      WHERE status = ANY($1::text[])
        AND (
          (pickup_at IS NOT NULL AND return_at IS NOT NULL
            AND (pickup_at - ($4 * INTERVAL '1 hour')) < $3::timestamptz
            AND (return_at + ($4 * INTERVAL '1 hour')) > $2::timestamptz)
          OR
          (pickup_at IS NULL AND pickup_date <= $3::date AND return_date >= $2::date)
        )
      `,
      [ACTIVE_BOOKING_STATUSES, window.pickupAt, window.returnAt, bufferHours]
    );
    for (const row of result.rows) {
      if (row.vehicle_id) blockedIds.add(String(row.vehicle_id));
      if (row.vehicle_slug) blockedSlugs.add(String(row.vehicle_slug));
    }
    return { blockedIds, blockedSlugs };
  }

  for (const b of fallbackBookings) {
    if (!ACTIVE_BOOKING_STATUSES.includes(b.status)) continue;
    const bStart = b.pickup_at || `${b.pickup_date}T00:00:00+05:30`;
    const bEnd = b.return_at || `${b.return_date}T23:59:59+05:30`;
    if (intervalsOverlap(bStart, bEnd, window.pickupAt, window.returnAt, bufferHours)) {
      if (b.vehicle_id) blockedIds.add(String(b.vehicle_id));
      if (b.vehicle_slug) blockedSlugs.add(String(b.vehicle_slug));
    }
  }
  return { blockedIds, blockedSlugs };
}

function buildWhatsAppUrl({ booking, pricing }) {
  const whatsappNumber = process.env.WHATSAPP_NUMBER || "916390000439";
  const formatInr = (val) => `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(val)}`;
  const depositLine =
    pricing.refundableSecurityDeposit.amount !== null
      ? `${formatInr(pricing.refundableSecurityDeposit.amount)} (Refundable)`
      : `${pricing.refundableSecurityDeposit.note} (Refundable)`;

  const lines = [
    `Hello DRIVE YOUR DREAMS,`,
    ``,
    `I have submitted a booking request:`,
    ``,
    `Booking Reference: ${booking.booking_reference}`,
    `Customer: ${booking.customer_name}`,
    `Phone: ${booking.customer_phone}`,
    `Vehicle: ${booking.vehicle_name}`,
    `Pickup: ${booking.pickup_location}`,
    ...(booking.pickup_address ? [`Pickup Address: ${booking.pickup_address}`] : []),
    `Drop: ${booking.drop_location}`,
    ...(booking.drop_address ? [`Drop Address: ${booking.drop_address}`] : []),
    `Pickup: ${booking.pickup_date} at ${booking.pickup_time}`,
    `Return: ${booking.return_date} at ${booking.return_time}`,
    `Duration: ${pricing.rentalDays} day(s) (${pricing.totalHours} hrs)`,
    `Included Kilometres: ${pricing.includedKmTotal} km (${pricing.includedKmPerDay} km/day)`,
    `Extra KM Rate: ${formatInr(pricing.extraKmRate)}/km`,
    `Base Rental Charges: ${formatInr(pricing.baseRental)}`,
  ];

  if (pricing.additionalChargesTotal > 0) {
    lines.push(`Additional Charges: ${formatInr(pricing.additionalChargesTotal)}`);
  }
  if (pricing.taxAmount > 0) {
    lines.push(`${pricing.taxLabel} (${pricing.taxRatePercent}%): ${formatInr(pricing.taxAmount)}`);
  }

  lines.push(
    `Final Total Including GST: ${formatInr(pricing.totalRentalPayable)}`,
    `Refundable Security Deposit (Separate): ${depositLine}`,
    ``,
    `Please confirm handover details.`,
    `Thank you.`
  );

  return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(lines.join("\n"))}`;
}

// ============================================================================
// API Routes
// ============================================================================

// Health Check (never exposes raw internal database error details)
app.get("/api/health", async (req, res) => {
  if (pool) {
    try {
      await pool.query("SELECT 1");
      return res.json({ status: "ok", database: "connected" });
    } catch (err) {
      console.error("[GET /api/health] DB check failed:", err?.code || "ERR", err?.message);
      return res.status(503).json({ status: "degraded", database: "unavailable" });
    }
  }
  if (isPersistentDatabaseRequired()) {
    const payload = {
      status: "degraded",
      database: dbInitError ? "init_failed" : "not_configured",
    };
    if (dbInitError && process.env.VERCEL_ENV !== "production") {
      payload.errorCode = dbInitError.code;
      payload.reason = dbInitError.reason;
    }
    return res.status(503).json(payload);
  }
  res.json({ status: "ok", database: "in_memory_mode" });
});

// ============================================================================
// Authentication & Session Endpoints (Email + Password Only, HTTP-Only Cookies)
// ============================================================================

const authRateBuckets = new Map();
function checkAuthRateLimit(req, bucketName, maxAttempts = 15, windowMs = 15 * 60 * 1000) {
  const ip = String(req.ip || req.socket?.remoteAddress || "unknown");
  const key = `${bucketName}:${ip}`;
  const now = Date.now();
  const entry = authRateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    authRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true };
  }
  if (entry.count >= maxAttempts) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  entry.count += 1;
  return { allowed: true };
}

async function findCustomerByEmail(email) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) return null;
  if (pool) {
    const result = await pool.query(
      `SELECT id, full_name, email, phone, password_hash, role, account_status, kyc_verified, city, state, created_at
       FROM customers WHERE LOWER(email) = $1 LIMIT 1`,
      [normalized]
    );
    return result.rows[0] || null;
  }
  return fallbackCustomers.find((c) => String(c.email).toLowerCase() === normalized) || null;
}

async function createAuthSession(customerId, rememberMe = false) {
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + getSessionDurationMs(rememberMe));

  if (pool) {
    await pool.query(
      `INSERT INTO auth_sessions (customer_id, token_hash, remember_me, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [customerId, tokenHash, Boolean(rememberMe), expiresAt.toISOString()]
    );
    return { rawToken, expiresAt };
  }

  fallbackSessions.set(tokenHash, {
    customer_id: customerId,
    remember_me: Boolean(rememberMe),
    expires_at: expiresAt.toISOString(),
    revoked_at: null,
  });
  return { rawToken, expiresAt };
}

async function resolveAuthenticatedUser(req) {
  if (!pool && isPersistentDatabaseRequired()) {
    const err = new Error("Persistent database unavailable");
    err.code = "DB_UNAVAILABLE";
    throw err;
  }
  const cookies = parseCookies(req.headers.cookie || "");
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);

  if (pool) {
    const result = await pool.query(
      `SELECT c.id, c.full_name, c.email, c.phone, c.role, c.account_status, c.kyc_verified, c.city, c.state, c.created_at
       FROM auth_sessions s
       JOIN customers c ON c.id = s.customer_id
       WHERE s.token_hash = $1
         AND s.revoked_at IS NULL
         AND s.expires_at > NOW()
         AND COALESCE(c.account_status, 'active') = 'active'
       LIMIT 1`,
      [tokenHash]
    );
    return result.rows[0] ? sanitizeUser(result.rows[0]) : null;
  }

  const session = fallbackSessions.get(tokenHash);
  if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
    return null;
  }
  const customer = fallbackCustomers.find((c) => c.id === session.customer_id);
  if (!customer || customer.account_status === "suspended") return null;
  return sanitizeUser(customer);
}

/**
 * Authoritative server-side Admin RBAC guard.
 * Always resolves session from HttpOnly cookie against PostgreSQL.
 */
async function requireAdmin(req, res, next) {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: "Admin authentication required. Please log in." });
    }
    if (user.role !== "admin") {
      return res.status(403).json({ error: "Forbidden. Administrator privileges are required." });
    }
    req.adminUser = user;
    next();
  } catch (err) {
    console.error("[requireAdmin]", err.message);
    res.status(503).json({ error: "Authentication service is temporarily unavailable." });
  }
}

function isVehiclePubliclyVisible(vehicle) {
  if (!vehicle) return false;
  const approved = (vehicle.approval_status ?? "approved") === "approved";
  const published = vehicle.is_published !== false;
  return approved && published;
}

function toSafePublicNumber(value) {
  if (value === undefined || value === null || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

/**
 * Positive 25-field public catalog allowlist matching Migration 008 column grants.
 * Never exposes vendor_id, ownership_type, approval_status, is_published,
 * approval_notes, registration_number, *_document_url, submitted_at, or resubmission_count.
 */
function serializePublicVehicle(v) {
  if (!v) return null;
  return {
    id: v.id ?? null,
    slug: v.slug ?? null,
    name: v.name ?? null,
    variant: v.variant ?? null,
    year: toSafePublicNumber(v.year),
    category: v.category ?? null,
    body_type: v.body_type ?? null,
    fuel: v.fuel ?? null,
    transmission: v.transmission ?? null,
    seats: toSafePublicNumber(v.seats),
    daily_price: toSafePublicNumber(v.daily_price),
    km_per_day: toSafePublicNumber(v.km_per_day),
    extra_km_rate: toSafePublicNumber(v.extra_km_rate),
    security_deposit: toSafePublicNumber(v.security_deposit),
    deposit_note: v.deposit_note ?? null,
    engine: v.engine ?? null,
    mileage: v.mileage ?? null,
    image_primary: v.image_primary ?? null,
    image_rear: v.image_rear ?? null,
    image_side: v.image_side ?? null,
    image_interior: v.image_interior ?? null,
    is_available: v.is_available !== false,
    is_featured: Boolean(v.is_featured),
    created_at: v.created_at ?? null,
    updated_at: v.updated_at ?? null,
  };
}

/**
 * Requires an active authenticated user session (any role).
 */
async function requireAuth(req, res, next) {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: "Authentication required. Please log in." });
    }
    req.authUser = user;
    next();
  } catch (err) {
    console.error("[requireAuth]", err.message);
    res.status(503).json({ error: "Authentication service is temporarily unavailable." });
  }
}

/**
 * Requires an active non-admin authenticated user session for Customer Portal features.
 * Admin accounts are strictly separated from customer-only portal endpoints.
 */
async function requireCustomerPortalAccess(req, res, next) {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: "Authentication required. Please log in." });
    }
    if (user.role === "admin") {
      return res.status(403).json({
        error: "Administrator accounts cannot access Customer Portal features. Please use the Admin Portal.",
      });
    }
    req.authUser = user;
    next();
  } catch (err) {
    console.error("[requireCustomerPortalAccess]", err.message);
    res.status(503).json({ error: "Authentication service is temporarily unavailable." });
  }
}

async function findVendorByCustomerId(customerId) {
  if (!customerId || !pool) return null;
  const result = await pool.query(
    `SELECT * FROM vendors WHERE customer_id = $1 LIMIT 1`,
    [customerId]
  );
  return result.rows[0] || null;
}

/**
 * Requires an authenticated user who has an associated vendor record.
 */
async function requireVendorRecord(req, res, next) {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: "Vendor authentication required. Please log in." });
    }
    const vendor = await findVendorByCustomerId(user.id);
    if (!vendor) {
      return res.status(403).json({ error: "No vendor partner profile found for this account." });
    }
    req.authUser = user;
    req.vendor = vendor;
    next();
  } catch (err) {
    console.error("[requireVendorRecord]", err.message);
    res.status(503).json({ error: "Vendor service is temporarily unavailable." });
  }
}

/**
 * Requires an authenticated vendor whose partner application has been approved by Admin.
 */
async function requireApprovedVendor(req, res, next) {
  return requireVendorRecord(req, res, () => {
    if (req.vendor.status !== "approved") {
      return res.status(403).json({
        error:
          req.vendor.status === "pending"
            ? "Your vendor application is pending admin approval."
            : req.vendor.status === "suspended"
              ? "Your vendor account is currently suspended. Contact Drive Your Dreams support."
              : "Your vendor application is not approved for fleet submissions.",
      });
    }
    next();
  });
}

function maskCustomerNameForVendor(fullName) {
  const parts = String(fullName || "Guest").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Guest";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

function validateSafeUrlOrUpload(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const val = String(raw).trim();
  if (val.startsWith("/uploads/") || val.startsWith("/images/") || /^https?:\/\//i.test(val)) {
    return val.slice(0, 500);
  }
  return null;
}

// POST /api/auth/register
app.post("/api/auth/register", async (req, res) => {
  try {
    if (!ensureAuthDatabaseAvailable(res)) return;
    const rate = checkAuthRateLimit(req, "register", 15);
    if (!rate.allowed) {
      return res.status(429).json({ error: "Too many registration attempts. Please try again later." });
    }
    const { fullName, email, phone, password } = req.body || {};

    const contactCheck = validateCustomerDetails({
      customerName: fullName,
      customerEmail: email,
      customerPhone: phone,
    });
    if (!contactCheck.valid) {
      return res.status(400).json({ error: contactCheck.error });
    }

    const pwdCheck = validatePasswordStrength(password);
    if (!pwdCheck.valid) {
      return res.status(400).json({ error: pwdCheck.error });
    }

    const existing = await findCustomerByEmail(contactCheck.email);
    if (existing && existing.password_hash) {
      return res.status(409).json({
        error: "An account with this email address already exists. Please log in instead.",
      });
    }

    const passwordHash = hashPassword(password);
    let savedUser = null;

    if (pool) {
      try {
        if (existing) {
          // Customer previously created a booking without an account; attach password securely
          const result = await pool.query(
            `UPDATE customers
             SET full_name = $2, phone = $3, password_hash = $4, updated_at = NOW()
             WHERE id = $1
             RETURNING id, full_name, email, phone, role, account_status, kyc_verified, city, state, created_at`,
            [existing.id, contactCheck.name, contactCheck.phone, passwordHash]
          );
          savedUser = result.rows[0];
        } else {
          const result = await pool.query(
            `INSERT INTO customers (full_name, email, phone, password_hash, role)
             VALUES ($1, $2, $3, $4, 'customer')
             RETURNING id, full_name, email, phone, role, account_status, kyc_verified, city, state, created_at`,
            [contactCheck.name, contactCheck.email, contactCheck.phone, passwordHash]
          );
          savedUser = result.rows[0];
        }
      } catch (err) {
        if (err.code === "23505") {
          return res.status(409).json({
            error: "An account with this email address already exists. Please log in instead.",
          });
        }
        throw err;
      }
    } else {
      if (existing) {
        existing.full_name = contactCheck.name;
        existing.phone = contactCheck.phone;
        existing.password_hash = passwordHash;
        existing.role = existing.role || "customer";
        savedUser = existing;
      } else {
        savedUser = {
          id: "c-" + crypto.randomUUID().slice(0, 8),
          full_name: contactCheck.name,
          email: contactCheck.email,
          phone: contactCheck.phone,
          password_hash: passwordHash,
          role: "customer",
          account_status: "active",
          city: "Lucknow",
          state: "Uttar Pradesh",
          kyc_verified: false,
          created_at: new Date().toISOString(),
        };
        fallbackCustomers.unshift(savedUser);
      }
    }

    const { rawToken } = await createAuthSession(savedUser.id, false);
    setSessionCookie(res, rawToken, false);

    await dispatchNotificationSafely(() =>
      notifyWelcomeRegistration(pool, {
        email: savedUser.email,
        name: savedUser.full_name,
        customerId: savedUser.id,
      })
    );

    res.status(201).json({
      success: true,
      user: sanitizeUser(savedUser),
      message: "Account created successfully. Welcome to Drive Your Dreams.",
    });
  } catch (err) {
    console.error("[POST /api/auth/register]", err?.code || "ERR", err?.message);
    if (isDatabaseConnectivityError(err)) {
      return res.status(503).json({ error: "Account registration is temporarily unavailable. Please try again shortly." });
    }
    res.status(500).json({ error: "Unable to create account right now. Please try again." });
  }
});

// POST /api/auth/login
app.post("/api/auth/login", async (req, res) => {
  try {
    if (!ensureAuthDatabaseAvailable(res)) return;
    const rate = checkAuthRateLimit(req, "login", 20);
    if (!rate.allowed) {
      return res.status(429).json({ error: "Too many login attempts. Please wait a few minutes and try again." });
    }
    const { email, password, rememberMe = false } = req.body || {};
    const cleanEmail = String(email || "").trim().toLowerCase();
    const rawPassword = String(password || "");

    if (!cleanEmail || !rawPassword) {
      return res.status(400).json({ error: "Please enter both your email address and password." });
    }

    const customer = await findCustomerByEmail(cleanEmail);
    if (!customer || !customer.password_hash || !verifyPassword(rawPassword, customer.password_hash)) {
      return res.status(401).json({ error: "Invalid email address or password." });
    }
    if (customer.account_status === "suspended") {
      return res.status(403).json({ error: "This account has been suspended. Please contact Drive Your Dreams support." });
    }

    const { rawToken } = await createAuthSession(customer.id, Boolean(rememberMe));
    setSessionCookie(res, rawToken, Boolean(rememberMe));

    res.json({
      success: true,
      user: sanitizeUser(customer),
      message: "Signed in successfully.",
    });
  } catch (err) {
    console.error("[POST /api/auth/login]", err?.code || "ERR", err?.message);
    if (isDatabaseConnectivityError(err)) {
      return res.status(503).json({ error: "Authentication service is temporarily unavailable. Please try again shortly." });
    }
    res.status(500).json({ error: "Unable to sign in right now. Please try again." });
  }
});

// GET /api/auth/me
app.get("/api/auth/me", async (req, res) => {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      return res.json({ authenticated: false, user: null });
    }
    res.json({ authenticated: true, user });
  } catch (err) {
    console.error("[GET /api/auth/me]", err.message);
    res.status(503).json({ authenticated: false, user: null, error: "Authentication service temporarily unavailable." });
  }
});

// POST /api/auth/logout
app.post("/api/auth/logout", async (req, res) => {
  const cookies = parseCookies(req.headers.cookie || "");
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (rawToken) {
    const tokenHash = hashToken(rawToken);
    if (pool) {
      try {
        await pool.query("UPDATE auth_sessions SET revoked_at = NOW() WHERE token_hash = $1", [tokenHash]);
      } catch (err) {
        console.warn("[POST /api/auth/logout] DB revoke skipped:", err.message);
      }
    }
    const existing = fallbackSessions.get(tokenHash);
    if (existing) {
      existing.revoked_at = new Date().toISOString();
    }
  }
  clearSessionCookie(res);
  res.json({ success: true, message: "Signed out successfully." });
});

// POST /api/auth/forgot-password
app.post("/api/auth/forgot-password", async (req, res) => {
  try {
    if (!ensureAuthDatabaseAvailable(res)) return;
    const rate = checkAuthRateLimit(req, "forgot", 10);
    if (!rate.allowed) {
      return res.status(429).json({ error: "Too many password reset requests. Please try again later." });
    }
    const cleanEmail = String(req.body?.email || "").trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }

    const customer = await findCustomerByEmail(cleanEmail);
    let devResetCode;

    if (customer) {
      const code = generateResetCode();
      const codeHash = hashToken(code);
      const expiresAt = getResetCodeExpiryDate();

      if (pool) {
        await pool.query(
          `INSERT INTO password_reset_tokens (customer_id, email, code_hash, expires_at)
           VALUES ($1, $2, $3, $4)`,
          [customer.id, cleanEmail, codeHash, expiresAt.toISOString()]
        );
      } else {
        fallbackResetTokens.push({
          customer_id: customer.id,
          email: cleanEmail,
          code_hash: codeHash,
          expires_at: expiresAt.toISOString(),
          used_at: null,
        });
      }

      if (process.env.NODE_ENV !== "production") {
        devResetCode = code;
        console.log(`[DYD Auth] Password reset code for ${cleanEmail}: ${code} (expires in 15m)`);
      }

      await dispatchNotificationSafely(() =>
        notifyPasswordReset(pool, {
          email: cleanEmail,
          name: customer.full_name,
          code,
        })
      );
    }

    res.json({
      success: true,
      message: "If an account exists for that email address, a 6-digit password reset code has been generated.",
      ...(devResetCode ? { devResetCode } : {}),
    });
  } catch (err) {
    console.error("[POST /api/auth/forgot-password]", err?.code || "ERR", err?.message);
    if (isDatabaseConnectivityError(err)) {
      return res.status(503).json({ error: "Password reset service is temporarily unavailable. Please try again shortly." });
    }
    res.status(500).json({ error: "Unable to process password reset request." });
  }
});

// POST /api/auth/reset-password
app.post("/api/auth/reset-password", async (req, res) => {
  try {
    if (!ensureAuthDatabaseAvailable(res)) return;
    const rate = checkAuthRateLimit(req, "reset", 10);
    if (!rate.allowed) {
      return res.status(429).json({ error: "Too many reset attempts. Please request a new code later." });
    }
    const cleanEmail = String(req.body?.email || "").trim().toLowerCase();
    const code = String(req.body?.code || "").trim();
    const newPassword = String(req.body?.newPassword || "");

    if (!cleanEmail || !code) {
      return res.status(400).json({ error: "Email address and reset code are required." });
    }
    const pwdCheck = validatePasswordStrength(newPassword);
    if (!pwdCheck.valid) {
      return res.status(400).json({ error: pwdCheck.error });
    }

    const codeHash = hashToken(code);
    const newPasswordHash = hashPassword(newPassword);

    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const tokenRes = await client.query(
          `SELECT id, customer_id FROM password_reset_tokens
           WHERE LOWER(email) = $1
             AND code_hash = $2
             AND used_at IS NULL
             AND expires_at > NOW()
           ORDER BY created_at DESC LIMIT 1`,
          [cleanEmail, codeHash]
        );
        if (tokenRes.rows.length === 0) {
          await client.query("ROLLBACK");
          return res.status(400).json({ error: "Invalid or expired reset code. Please request a new code." });
        }

        const { id: tokenId, customer_id: customerId } = tokenRes.rows[0];
        await client.query("UPDATE customers SET password_hash = $2, updated_at = NOW() WHERE id = $1", [
          customerId,
          newPasswordHash,
        ]);
        await client.query("UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1", [tokenId]);
        await client.query("UPDATE auth_sessions SET revoked_at = NOW() WHERE customer_id = $1 AND revoked_at IS NULL", [
          customerId,
        ]);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } else {
      const tokenEntry = [...fallbackResetTokens]
        .reverse()
        .find(
          (t) =>
            t.email === cleanEmail &&
            t.code_hash === codeHash &&
            !t.used_at &&
            new Date(t.expires_at).getTime() > Date.now()
        );
      if (!tokenEntry) {
        return res.status(400).json({ error: "Invalid or expired reset code. Please request a new code." });
      }
      const customer = fallbackCustomers.find((c) => c.id === tokenEntry.customer_id);
      if (!customer) {
        return res.status(404).json({ error: "Account not found." });
      }
      customer.password_hash = newPasswordHash;
      tokenEntry.used_at = new Date().toISOString();
      for (const [, sess] of fallbackSessions.entries()) {
        if (sess.customer_id === customer.id && !sess.revoked_at) {
          sess.revoked_at = new Date().toISOString();
        }
      }
    }

    clearSessionCookie(res);
    res.json({ success: true, message: "Password updated successfully. You can now log in with your new password." });
  } catch (err) {
    console.error("[POST /api/auth/reset-password]", err?.code || "ERR", err?.message);
    if (isDatabaseConnectivityError(err)) {
      return res.status(503).json({ error: "Password reset service is temporarily unavailable. Please try again shortly." });
    }
    res.status(500).json({ error: "Unable to reset password right now." });
  }
});

// GET /api/auth/my-bookings (Protected — returns ONLY authenticated customer's actual bookings)
app.get("/api/auth/my-bookings", requireCustomerPortalAccess, async (req, res) => {
  try {
    const user = req.authUser;

    if (pool) {
      const result = await pool.query(
        `SELECT id, booking_reference, vehicle_slug, vehicle_name,
                pickup_location, drop_location, pickup_address, drop_address,
                pickup_date, return_date, pickup_time, return_time,
                rental_days, included_km, extra_km_rate,
                base_rental, additional_charges, tax_rate_percent, tax_amount,
                total_rental_payable, estimated_rental, security_deposit_amount,
                security_deposit_note, whatsapp_message, status, payment_status,
                total_paid, total_refunded,
                GREATEST(0, total_paid - total_refunded)::numeric AS net_paid,
                CASE WHEN status = 'cancelled' THEN 0 ELSE GREATEST(0, COALESCE(total_rental_payable, estimated_rental) - total_paid + total_refunded) END::numeric AS balance_due,
                created_at
         FROM bookings
         WHERE customer_id = $1 OR LOWER(customer_email) = $2
         ORDER BY created_at DESC`,
        [user.id, user.email.toLowerCase()]
      );
      return res.json({ bookings: result.rows });
    }

    const mine = fallbackBookings
      .filter(
        (b) => b.customer_id === user.id || String(b.customer_email || "").toLowerCase() === user.email.toLowerCase()
      )
      .map((b) => {
        const payable = Number(b.total_rental_payable ?? b.estimated_rental ?? 0);
        const totalPaid = Number(b.total_paid ?? 0);
        const totalRefunded = Number(b.total_refunded ?? 0);
        const netPaid = Math.max(0, Math.round((totalPaid - totalRefunded) * 100) / 100);
        const balanceDue =
          b.status === "cancelled"
            ? 0
            : Math.max(0, Math.round((payable - totalPaid + totalRefunded) * 100) / 100);
        return {
          ...b,
          total_paid: totalPaid,
          total_refunded: totalRefunded,
          net_paid: netPaid,
          balance_due: balanceDue,
        };
      });
    res.json({ bookings: mine });
  } catch (err) {
    console.error("[GET /api/auth/my-bookings]", err.message);
    res.status(503).json({ error: "Unable to load your bookings right now. Please try again shortly." });
  }
});

// PATCH /api/auth/profile (Protected — customer updates ONLY their own contact profile)
app.patch("/api/auth/profile", requireCustomerPortalAccess, async (req, res) => {
  try {
    const user = req.authUser;

    const fullName = String(req.body?.fullName ?? user.fullName ?? "").trim();
    const phone = String(req.body?.phone ?? user.phone ?? "").trim();
    const city = String(req.body?.city ?? user.city ?? "Lucknow").trim().slice(0, 50);
    const state = String(req.body?.state ?? user.state ?? "Uttar Pradesh").trim().slice(0, 50);

    const contactCheck = validateCustomerDetails({
      customerName: fullName,
      customerEmail: user.email,
      customerPhone: phone,
    });
    if (!contactCheck.valid) {
      return res.status(400).json({ error: contactCheck.error });
    }

    if (pool) {
      const result = await pool.query(
        `UPDATE customers
         SET full_name = $2, phone = $3, city = $4, state = $5, updated_at = NOW()
         WHERE id = $1
         RETURNING id, full_name, email, phone, role, kyc_verified, city, state, created_at`,
        [user.id, contactCheck.name, contactCheck.phone, city || "Lucknow", state || "Uttar Pradesh"]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ error: "Customer account not found." });
      }
      return res.json({
        success: true,
        user: sanitizeUser(result.rows[0]),
        message: "Profile updated successfully.",
      });
    }

    const existing = fallbackCustomers.find((c) => c.id === user.id);
    if (!existing) {
      return res.status(404).json({ error: "Customer account not found." });
    }
    existing.full_name = contactCheck.name;
    existing.phone = contactCheck.phone;
    existing.city = city || "Lucknow";
    existing.state = state || "Uttar Pradesh";
    res.json({ success: true, user: sanitizeUser(existing), message: "Profile updated successfully." });
  } catch (err) {
    console.error("[PATCH /api/auth/profile]", err.message);
    res.status(503).json({ error: "Unable to update profile right now. Please try again." });
  }
});

// POST /api/auth/my-bookings/:reference/cancel (Protected — customer cancels ONLY their own eligible booking)
app.post("/api/auth/my-bookings/:reference/cancel", requireCustomerPortalAccess, async (req, res) => {
  try {
    const user = req.authUser;

    const ref = String(req.params.reference || "").trim().toUpperCase();
    if (!ref) {
      return res.status(400).json({ error: "Booking reference is required." });
    }

    if (pool) {
      const existing = await pool.query(
        `SELECT id, booking_reference, status
         FROM bookings
         WHERE UPPER(booking_reference) = $1
           AND (customer_id = $2 OR LOWER(customer_email) = $3)
         LIMIT 1`,
        [ref, user.id, user.email.toLowerCase()]
      );
      if (existing.rows.length === 0) {
        return res.status(404).json({ error: "Booking not found in your account." });
      }
      const current = existing.rows[0];
      if (!["enquiry", "pending", "confirmed"].includes(current.status)) {
        return res.status(400).json({ error: `Bookings with status "${current.status}" cannot be cancelled online.` });
      }
      const updated = await pool.query(
        `UPDATE bookings SET status = 'cancelled', updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [current.id]
      );
      if (updated.rows[0]) {
        await dispatchNotificationSafely(() =>
          notifyBookingCancelled(pool, { booking: updated.rows[0], reason: "Cancelled by customer" })
        );
      }
      return res.json({
        success: true,
        booking: updated.rows[0],
        message: "Booking cancelled and dates released.",
      });
    }

    const found = fallbackBookings.find(
      (b) =>
        String(b.booking_reference).toUpperCase() === ref &&
        (b.customer_id === user.id || String(b.customer_email || "").toLowerCase() === user.email.toLowerCase())
    );
    if (!found) {
      return res.status(404).json({ error: "Booking not found in your account." });
    }
    if (!["enquiry", "pending", "confirmed"].includes(found.status)) {
      return res.status(400).json({ error: `Bookings with status "${found.status}" cannot be cancelled online.` });
    }
    found.status = "cancelled";
    res.json({ success: true, booking: found, message: "Booking cancelled and dates released." });
  } catch (err) {
    console.error("[POST /api/auth/my-bookings/:reference/cancel]", err.message);
    res.status(503).json({ error: "Unable to cancel booking right now. Please try again." });
  }
});

// GET /api/locations/reverse-geocode (Free OpenStreetMap Nominatim proxy — IP rate-limited, no API key required)
app.get("/api/locations/reverse-geocode", async (req, res) => {
  const clientIp = getTrustedClientIp(req);
  const ipRate = reverseGeocodeIpLimiter.check(`ip:${clientIp}`);
  if (!ipRate.allowed) {
    res.setHeader("Retry-After", String(ipRate.retryAfterSec));
    setNoStoreHeaders(res);
    return res.status(429).json({
      error: "Too many location lookup requests. Please wait a moment or enter your address manually.",
      code: "RATE_LIMITED",
    });
  }

  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon ?? req.query.lng);

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return res.status(400).json({ error: "Valid latitude and longitude coordinates are required." });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);

  try {
    const nominatimUrl =
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2` +
      `&lat=${encodeURIComponent(lat.toFixed(6))}` +
      `&lon=${encodeURIComponent(lon.toFixed(6))}` +
      `&addressdetails=1&zoom=18`;

    const response = await fetch(nominatimUrl, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "Accept-Language": "en",
        "User-Agent": "DriveYourDreams-Lucknow/1.0 (concierge@driveyourdreams.in)",
      },
    });

    if (!response.ok) {
      return res.status(502).json({
        error: "Unable to resolve a street address for your location right now. Please enter your address manually.",
      });
    }

    const data = await response.json();
    const addr = data?.address || {};
    const primaryParts = [
      [addr.house_number, addr.building || addr.amenity || addr.hotel || addr.tourism].filter(Boolean).join(" ").trim(),
      addr.road || addr.pedestrian || addr.residential,
      addr.neighbourhood || addr.suburb || addr.quarter || addr.city_district,
      addr.city || addr.town || addr.village || addr.state_district,
      addr.state,
      addr.postcode,
    ].filter((part) => Boolean(part && String(part).trim()));

    const deduped = [];
    for (const part of primaryParts) {
      const clean = String(part).trim();
      if (!deduped.some((existing) => existing.toLowerCase() === clean.toLowerCase())) {
        deduped.push(clean);
      }
    }

    const formattedAddress = deduped.length >= 2 ? deduped.join(", ") : String(data?.display_name || "").trim();
    if (!formattedAddress) {
      return res.status(404).json({
        error: "Could not find a readable street address at your coordinates. Please enter your address manually.",
      });
    }

    res.json({
      address: formattedAddress,
      latitude: Math.round(lat * 1e6) / 1e6,
      longitude: Math.round(lon * 1e6) / 1e6,
    });
  } catch (err) {
    console.warn("[GET /api/locations/reverse-geocode]", err?.name || err?.message);
    res.status(504).json({
      error: "Location lookup timed out. Please enter your doorstep address manually.",
    });
  } finally {
    clearTimeout(timer);
  }
});

// GET /api/pricing/config (Public read-only pricing policy)
app.get("/api/pricing/config", async (req, res) => {
  const config = await getPricingConfig();
  res.json({ config });
});

// POST /api/pricing/quote (Authoritative server-side price & availability calculation)
app.post("/api/pricing/quote", async (req, res) => {
  try {
    const {
      vehicleSlug,
      pickupLocation = "",
      dropLocation = "",
      pickupDate,
      pickupTime = "10:00 AM",
      returnDate,
      returnTime = "10:00 AM",
    } = req.body || {};

    if (!vehicleSlug) {
      return res.status(400).json({ error: "Vehicle selection is required." });
    }

    const config = await getPricingConfig();
    const window = parseBookingWindow({ pickupDate, pickupTime, returnDate, returnTime }, config);
    if (!window.valid) {
      return res.status(400).json({ error: window.error });
    }

    const { vehicle } = await findVehicleBySlug(String(vehicleSlug));
    if (!vehicle || !isVehiclePubliclyVisible(vehicle)) {
      return res.status(404).json({ error: "Selected vehicle was not found." });
    }

    const pricing = calculateBookingPricing({
      vehicle,
      window,
      pickupLocation,
      dropLocation,
      config,
    });

    let available = Boolean(vehicle.is_available);
    let unavailabilityReason = available ? null : "This vehicle is currently marked unavailable in fleet inventory.";

    if (available) {
      const conflicts = await findOverlappingBookingsForVehicle(vehicle, window, config);
      if (conflicts.length > 0) {
        available = false;
        unavailabilityReason =
          "This vehicle is already reserved for part or all of the selected dates. Please choose different dates or another vehicle.";
      }
    }

    res.json({
      available,
      unavailabilityReason,
      window,
      pricing,
      vehicle: {
        id: vehicle.id,
        slug: vehicle.slug,
        name: vehicle.name,
        variant: vehicle.variant,
        daily_price: Number(vehicle.daily_price),
        km_per_day: Number(vehicle.km_per_day),
        extra_km_rate: Number(vehicle.extra_km_rate),
        deposit_note: vehicle.deposit_note,
        is_available: Boolean(vehicle.is_available),
      },
    });
  } catch (err) {
    console.error("[POST /api/pricing/quote]", err.message);
    if (isDatabaseConnectivityError(err)) {
      return res.status(503).json({ error: "Booking service is temporarily unavailable. Please try again shortly." });
    }
    res.status(500).json({ error: "Unable to calculate pricing quote right now." });
  }
});

// GET /api/vehicles (Supports date-range availability search)
app.get("/api/vehicles", async (req, res) => {
  try {
    const { featured, category, body_type, from, to, pickupTime, returnTime, onlyAvailable } = req.query;
    if (!from && !to) {
      res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
    }
    const { vehicles: allVehicles } = await getAllVehiclesFromStore();

    let window = null;
    let blockedIds = new Set();
    let blockedSlugs = new Set();

    if (from && to) {
      const config = await getPricingConfig();
      const parsed = parseBookingWindow(
        {
          pickupDate: String(from),
          pickupTime: pickupTime ? String(pickupTime) : "10:00 AM",
          returnDate: String(to),
          returnTime: returnTime ? String(returnTime) : "10:00 AM",
        },
        config
      );

      if (!parsed.valid) {
        return res.status(400).json({ error: parsed.error });
      }
      window = parsed;
      const blocked = await getOverlappingVehicleKeys(window, config);
      blockedIds = blocked.blockedIds;
      blockedSlugs = blocked.blockedSlugs;
    }

    let resultList = allVehicles
      .filter((v) => isVehiclePubliclyVisible(v))
      .map((v) => {
        const baseAvailable = v.is_available !== false;
      const hasConflict = window ? blockedIds.has(String(v.id)) || blockedSlugs.has(String(v.slug)) : false;
      const availableForDates = baseAvailable && !hasConflict;
      return {
        ...serializePublicVehicle(v),
        available_for_dates: availableForDates,
        unavailable_reason: !baseAvailable
          ? "Currently unavailable in fleet"
          : hasConflict
            ? "Already booked for selected dates"
            : null,
      };
    });

    if (featured === "true") {
      resultList = resultList.filter((v) => v.is_featured);
    }
    if (category && category !== "All") {
      resultList = resultList.filter((v) => v.category === category);
    }
    if (body_type && body_type !== "All" && body_type !== "All Cars") {
      resultList = resultList.filter((v) => v.body_type?.toLowerCase() === String(body_type).toLowerCase());
    }
    if (onlyAvailable === "true") {
      resultList = resultList.filter((v) => v.available_for_dates);
    }

    res.json({
      vehicles: resultList,
      window,
      availabilityChecked: Boolean(window),
    });
  } catch (err) {
    console.error("[GET /api/vehicles]", err.message);
    if (isDatabaseConnectivityError(err) || pool) {
      return res.status(503).json({ error: "Vehicle availability service is temporarily unavailable. Please try again shortly." });
    }
    res.status(500).json({ error: "Failed to load vehicles." });
  }
});

// GET /api/vehicles/:slug/availability
app.get("/api/vehicles/:slug/availability", async (req, res) => {
  try {
    const { slug } = req.params;
    const { from, to, pickupTime = "10:00 AM", returnTime = "10:00 AM" } = req.query;

    const config = await getPricingConfig();
    const window = parseBookingWindow(
      {
        pickupDate: String(from || ""),
        pickupTime: String(pickupTime),
        returnDate: String(to || ""),
        returnTime: String(returnTime),
      },
      config
    );
    if (!window.valid) {
      return res.status(400).json({ error: window.error });
    }

    const { vehicle } = await findVehicleBySlug(slug);
    if (!vehicle || !isVehiclePubliclyVisible(vehicle)) {
      return res.status(404).json({ error: "Vehicle not found." });
    }

    if (vehicle.is_available === false) {
      return res.json({
        available: false,
        reason: "This vehicle is currently unavailable in fleet inventory.",
        window,
      });
    }

    const conflicts = await findOverlappingBookingsForVehicle(vehicle, window, config);
    const available = conflicts.length === 0;
    res.json({
      available,
      reason: available ? null : "This vehicle is already booked for the selected dates.",
      window,
    });
  } catch (err) {
    console.error("[GET /api/vehicles/:slug/availability]", err.message);
    if (isDatabaseConnectivityError(err) || pool) {
      return res.status(503).json({ error: "Vehicle availability service is temporarily unavailable. Please try again shortly." });
    }
    res.status(500).json({ error: "Failed to verify vehicle availability." });
  }
});

// GET /api/vehicles/:slug
app.get("/api/vehicles/:slug", async (req, res) => {
  try {
    const { vehicle } = await findVehicleBySlug(req.params.slug);
    if (!vehicle || !isVehiclePubliclyVisible(vehicle)) {
      return res.status(404).json({ error: "Vehicle not found" });
    }
    res.json({ vehicle: serializePublicVehicle(vehicle) });
  } catch (err) {
    console.error("[GET /api/vehicles/:slug]", err.message);
    res.status(503).json({ error: "Vehicle service is temporarily unavailable. Please try again shortly." });
  }
});

// GET /api/admin/vehicles (Admin-only full fleet list including unpublished & pending vendor cars)
app.get("/api/admin/vehicles", requireAdmin, async (req, res) => {
  try {
    if (pool) {
      const result = await pool.query(
        `SELECT v.*, vn.business_name AS vendor_business_name, vn.owner_name AS vendor_owner_name
         FROM vehicles v
         LEFT JOIN vendors vn ON vn.id = v.vendor_id
         ORDER BY v.created_at DESC, v.daily_price ASC`
      );
      return res.json({ vehicles: result.rows });
    }
    res.json({ vehicles: fallbackVehicles });
  } catch (err) {
    console.error("[GET /api/admin/vehicles]", err.message);
    res.status(503).json({ error: "Unable to load admin fleet inventory." });
  }
});

// POST /api/vehicles (Admin-only Fleet Management: Add vehicle)
app.post("/api/vehicles", requireAdmin, async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({ error: "Vehicle name is required (2–100 characters)." });
    }
    const dailyPrice = Number(req.body?.daily_price);
    if (!Number.isFinite(dailyPrice) || dailyPrice <= 0) {
      return res.status(400).json({ error: "Daily price must be a positive number." });
    }
    const seats = Number(req.body?.seats) || 5;
    if (![4, 5, 6, 7].includes(seats)) {
      return res.status(400).json({ error: "Seats must be 4, 5, 6, or 7." });
    }

    const baseSlug = String(req.body?.slug || name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const slug = baseSlug || `vehicle-${crypto.randomUUID().slice(0, 6)}`;

    const newVehicle = {
      id: "v-" + crypto.randomUUID().slice(0, 6),
      slug,
      name,
      variant: String(req.body?.variant || "Standard").trim(),
      year: Number(req.body?.year) || new Date().getFullYear(),
      category: String(req.body?.category || "SUV & Family").trim(),
      body_type: String(req.body?.body_type || "SUV").trim(),
      fuel: String(req.body?.fuel || "Diesel").trim(),
      transmission: String(req.body?.transmission || "Automatic").trim(),
      seats,
      daily_price: dailyPrice,
      km_per_day: Math.max(50, Number(req.body?.km_per_day) || 220),
      extra_km_rate: Math.max(0, Number(req.body?.extra_km_rate) || 20),
      security_deposit:
        req.body?.security_deposit !== undefined && req.body?.security_deposit !== null && req.body?.security_deposit !== ""
          ? Number(req.body.security_deposit)
          : null,
      deposit_note: String(req.body?.deposit_note || "To be discussed manually").trim(),
      engine: String(req.body?.engine || "2.0L Engine").trim(),
      mileage: String(req.body?.mileage || "15 km/l").trim(),
      is_available: req.body?.is_available !== false,
      is_published: req.body?.is_published !== false,
      is_featured: Boolean(req.body?.is_featured),
      ownership_type: "company",
      approval_status: "approved",
      image_primary: String(req.body?.image_primary || "/images/vehicles/mahindra-scorpio-n/primary.jpg").trim(),
      image_rear: req.body?.image_rear ? String(req.body.image_rear).trim() : null,
      image_side: req.body?.image_side ? String(req.body.image_side).trim() : null,
      image_interior: req.body?.image_interior ? String(req.body.image_interior).trim() : null,
    };

    if (pool) {
      try {
        const result = await pool.query(
          `INSERT INTO vehicles (
            slug, name, variant, year, category, body_type, fuel, transmission, seats,
            daily_price, km_per_day, extra_km_rate, security_deposit, deposit_note,
            engine, mileage, image_primary, image_rear, image_side, image_interior,
            is_available, is_featured, is_published, ownership_type, approval_status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,'company','approved')
          RETURNING *`,
          [
            newVehicle.slug, newVehicle.name, newVehicle.variant, newVehicle.year,
            newVehicle.category, newVehicle.body_type, newVehicle.fuel, newVehicle.transmission,
            newVehicle.seats, newVehicle.daily_price, newVehicle.km_per_day, newVehicle.extra_km_rate,
            newVehicle.security_deposit, newVehicle.deposit_note, newVehicle.engine, newVehicle.mileage,
            newVehicle.image_primary, newVehicle.image_rear, newVehicle.image_side, newVehicle.image_interior,
            newVehicle.is_available, newVehicle.is_featured, newVehicle.is_published,
          ]
        );
        return res.status(201).json({ success: true, vehicle: result.rows[0] });
      } catch (err) {
        if (err.code === "23505") {
          return res.status(409).json({ error: "A vehicle with this slug already exists." });
        }
        console.error("[POST /api/vehicles]", err.message);
        return res.status(503).json({ error: "Unable to save vehicle right now." });
      }
    }

    fallbackVehicles.unshift(newVehicle);
    res.status(201).json({ success: true, vehicle: newVehicle });
  } catch (err) {
    console.error("[POST /api/vehicles]", err.message);
    res.status(500).json({ error: "Failed to add vehicle." });
  }
});

// PUT /api/vehicles/:slug (Admin-only Fleet Management: Full edit, pricing, publish & availability)
app.put("/api/vehicles/:slug", requireAdmin, async (req, res) => {
  try {
    const slug = req.params.slug;
    const b = req.body || {};

    if (b.daily_price !== undefined && (!Number.isFinite(Number(b.daily_price)) || Number(b.daily_price) <= 0)) {
      return res.status(400).json({ error: "Daily price must be a positive number." });
    }
    if (b.seats !== undefined && ![4, 5, 6, 7].includes(Number(b.seats))) {
      return res.status(400).json({ error: "Seats must be 4, 5, 6, or 7." });
    }

    if (pool) {
      const result = await pool.query(
        `UPDATE vehicles SET
          name = COALESCE($2, name),
          variant = COALESCE($3, variant),
          year = COALESCE($4, year),
          category = COALESCE($5, category),
          body_type = COALESCE($6, body_type),
          fuel = COALESCE($7, fuel),
          transmission = COALESCE($8, transmission),
          seats = COALESCE($9, seats),
          daily_price = COALESCE($10, daily_price),
          km_per_day = COALESCE($11, km_per_day),
          extra_km_rate = COALESCE($12, extra_km_rate),
          is_available = COALESCE($13, is_available),
          is_published = COALESCE($14, is_published),
          is_featured = COALESCE($15, is_featured),
          security_deposit = CASE WHEN $16::boolean THEN $17::numeric ELSE security_deposit END,
          deposit_note = COALESCE($18, deposit_note),
          engine = COALESCE($19, engine),
          mileage = COALESCE($20, mileage),
          image_primary = COALESCE($21, image_primary),
          updated_at = NOW()
        WHERE slug = $1 RETURNING *`,
        [
          slug,
          b.name !== undefined ? String(b.name).trim() : null,
          b.variant !== undefined ? String(b.variant).trim() : null,
          b.year !== undefined ? Number(b.year) : null,
          b.category !== undefined ? String(b.category).trim() : null,
          b.body_type !== undefined ? String(b.body_type).trim() : null,
          b.fuel !== undefined ? String(b.fuel).trim() : null,
          b.transmission !== undefined ? String(b.transmission).trim() : null,
          b.seats !== undefined ? Number(b.seats) : null,
          b.daily_price !== undefined ? Number(b.daily_price) : null,
          b.km_per_day !== undefined ? Number(b.km_per_day) : null,
          b.extra_km_rate !== undefined ? Number(b.extra_km_rate) : null,
          b.is_available !== undefined ? Boolean(b.is_available) : null,
          b.is_published !== undefined ? Boolean(b.is_published) : null,
          b.is_featured !== undefined ? Boolean(b.is_featured) : null,
          b.security_deposit !== undefined,
          b.security_deposit === null || b.security_deposit === "" ? null : Number(b.security_deposit),
          b.deposit_note !== undefined ? String(b.deposit_note).trim() : null,
          b.engine !== undefined ? String(b.engine).trim() : null,
          b.mileage !== undefined ? String(b.mileage).trim() : null,
          b.image_primary !== undefined ? String(b.image_primary).trim() : null,
        ]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ error: "Vehicle not found." });
      }
      return res.json({ success: true, vehicle: result.rows[0] });
    }

    const index = fallbackVehicles.findIndex((v) => v.slug === slug);
    if (index === -1) {
      return res.status(404).json({ error: "Vehicle not found." });
    }
    fallbackVehicles[index] = {
      ...fallbackVehicles[index],
      ...b,
      daily_price: b.daily_price !== undefined ? Number(b.daily_price) : fallbackVehicles[index].daily_price,
      is_available: b.is_available !== undefined ? Boolean(b.is_available) : fallbackVehicles[index].is_available,
      is_published: b.is_published !== undefined ? Boolean(b.is_published) : fallbackVehicles[index].is_published,
    };
    res.json({ success: true, vehicle: fallbackVehicles[index] });
  } catch (err) {
    console.error("[PUT /api/vehicles/:slug]", err.message);
    res.status(503).json({ error: "Unable to update vehicle right now." });
  }
});

// PATCH /api/admin/vehicles/:slug/approval (Admin-only approve/reject vendor-submitted vehicles)
app.patch("/api/admin/vehicles/:slug/approval", requireAdmin, async (req, res) => {
  try {
    const { slug } = req.params;
    const approvalStatus = String(req.body?.approval_status || "").trim();
    const notes = req.body?.approval_notes !== undefined ? String(req.body.approval_notes).trim().slice(0, 500) : null;
    if (!["approved", "rejected", "pending"].includes(approvalStatus)) {
      return res.status(400).json({ error: "approval_status must be 'approved', 'rejected', or 'pending'." });
    }
    const nextPublished =
      approvalStatus === "approved"
        ? req.body?.is_published !== undefined
          ? Boolean(req.body.is_published)
          : true
        : false;

    if (pool) {
      const result = await pool.query(
        `UPDATE vehicles
         SET approval_status = $2,
             is_published = $3,
             approval_notes = COALESCE($4, approval_notes),
             updated_at = NOW()
         WHERE slug = $1
         RETURNING *`,
        [slug, approvalStatus, nextPublished, notes]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ error: "Vehicle not found." });
      }
      const updatedCar = result.rows[0];
      if (updatedCar.vendor_id) {
        await dispatchNotificationSafely(async () => {
          const vnRes = await pool.query("SELECT * FROM vendors WHERE id = $1 LIMIT 1", [updatedCar.vendor_id]);
          if (vnRes.rows[0]) {
            return notifyVehicleApprovalDecision(pool, { vendor: vnRes.rows[0], vehicle: updatedCar });
          }
        });
      }
      return res.json({ success: true, vehicle: updatedCar });
    }

    const v = fallbackVehicles.find((item) => item.slug === slug);
    if (!v) return res.status(404).json({ error: "Vehicle not found." });
    v.approval_status = approvalStatus;
    v.is_published = nextPublished;
    res.json({ success: true, vehicle: v });
  } catch (err) {
    console.error("[PATCH /api/admin/vehicles/:slug/approval]", err.message);
    res.status(503).json({ error: "Unable to update vehicle approval status." });
  }
});

// DELETE /api/vehicles/:slug (Admin-only safe soft-unpublish & deactivate; preserves booking history)
app.delete("/api/vehicles/:slug", requireAdmin, async (req, res) => {
  try {
    const slug = req.params.slug;
    if (pool) {
      const result = await pool.query(
        `UPDATE vehicles
         SET is_available = FALSE, is_published = FALSE, updated_at = NOW()
         WHERE slug = $1
         RETURNING id, slug, name, is_available, is_published`,
        [slug]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ error: "Vehicle not found." });
      }
      return res.json({ success: true, vehicle: result.rows[0], message: "Vehicle unpublished and deactivated." });
    }
    const index = fallbackVehicles.findIndex((v) => v.slug === slug);
    if (index === -1) return res.status(404).json({ error: "Vehicle not found." });
    fallbackVehicles[index].is_available = false;
    fallbackVehicles[index].is_published = false;
    res.json({ success: true, message: "Vehicle unpublished and deactivated." });
  } catch (err) {
    console.error("[DELETE /api/vehicles/:slug]", err.message);
    res.status(503).json({ error: "Unable to deactivate vehicle." });
  }
});

// ============================================================================
// POST /api/bookings — Authoritative, Concurrency-Safe Booking Creation
// ============================================================================
app.post("/api/bookings", async (req, res) => {
  try {
    const clientIp = getTrustedClientIp(req);
    const ipRate = bookingCreateIpLimiter.check(`ip:${clientIp}`);
    if (!ipRate.allowed) {
      res.setHeader("Retry-After", String(ipRate.retryAfterSec));
      setNoStoreHeaders(res);
      return res.status(429).json({
        error: "Too many booking requests from this network. Please wait a few minutes and try again.",
        code: "RATE_LIMITED",
      });
    }

    const sessionUserForRate = await resolveAuthenticatedUser(req).catch(() => null);
    if (sessionUserForRate?.id) {
      const userRate = bookingCreateUserLimiter.check(`user:${sessionUserForRate.id}`);
      if (!userRate.allowed) {
        res.setHeader("Retry-After", String(userRate.retryAfterSec));
        setNoStoreHeaders(res);
        return res.status(429).json({
          error: "Too many booking attempts on your account. Please wait a few minutes before submitting another booking.",
          code: "RATE_LIMITED",
        });
      }
    }

    const {
      customerName,
      customerEmail,
      customerPhone,
      vehicleSlug,
      vehicleId, // Backwards compatibility if older client sends slug in vehicleId
      pickupLocation,
      dropLocation,
      pickupAddress,
      dropAddress,
      pickupLatitude,
      pickupLongitude,
      dropLatitude,
      dropLongitude,
      pickupDate,
      returnDate,
      pickupTime = "10:00 AM",
      returnTime = "10:00 AM",
    } = req.body || {};

    // 1. Validate customer details
    const customerCheck = validateCustomerDetails({ customerName, customerEmail, customerPhone });
    if (!customerCheck.valid) {
      return res.status(400).json({ error: customerCheck.error });
    }

    // 2. Validate vehicle identifier, locations & required doorstep addresses on server
    const resolvedSlug = String(vehicleSlug || vehicleId || "").trim();
    if (!resolvedSlug) {
      return res.status(400).json({ error: "Please select a vehicle to book." });
    }

    const locationCheck = validateBookingLocations({
      pickupLocation,
      dropLocation,
      pickupAddress,
      dropAddress,
      pickupLatitude,
      pickupLongitude,
      dropLatitude,
      dropLongitude,
    });
    if (!locationCheck.valid) {
      return res.status(400).json({ error: locationCheck.error });
    }

    const {
      pickupLocation: cleanPickupLocation,
      dropLocation: cleanDropLocation,
      pickupAddress: cleanPickupAddress,
      dropAddress: cleanDropAddress,
      pickupLatitude: cleanPickupLat,
      pickupLongitude: cleanPickupLng,
      dropLatitude: cleanDropLat,
      dropLongitude: cleanDropLng,
    } = locationCheck;

    // 3. Validate booking date/time window on server
    const config = await getPricingConfig();
    const window = parseBookingWindow({ pickupDate, pickupTime, returnDate, returnTime }, config);
    if (!window.valid) {
      return res.status(400).json({ error: window.error });
    }

    // 3b. Duplicate submission protection via optional Idempotency Key
    pruneIdempotencyKeys();
    const rawIdempotencyKey = req.headers["x-idempotency-key"] || req.body?.idempotencyKey;
    const idempotencyKey =
      typeof rawIdempotencyKey === "string" && rawIdempotencyKey.trim().length >= 8
        ? rawIdempotencyKey.trim().slice(0, 128)
        : null;
    if (idempotencyKey) {
      const existingEntry = recentIdempotencyKeys.get(idempotencyKey);
      if (existingEntry) {
        return res.status(409).json({
          error: "This booking request was already submitted. Please check your confirmation reference.",
          code: "DUPLICATE_SUBMISSION",
          bookingReference: existingEntry.bookingReference || undefined,
        });
      }
      recentIdempotencyKeys.set(idempotencyKey, { createdAt: Date.now(), bookingReference: null });
    }

    // 4. Execute transactional / locked availability check + booking insert
    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        // Lock vehicle row to serialize simultaneous booking attempts for the same car
        const { vehicle } = await findVehicleBySlug(resolvedSlug, client, { forUpdate: true });
        if (!vehicle || !isVehiclePubliclyVisible(vehicle)) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: "Selected vehicle was not found." });
        }
        if (vehicle.is_available === false) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "This vehicle is currently unavailable in our fleet. Please choose another vehicle.",
            code: "VEHICLE_UNAVAILABLE",
          });
        }

        const txConfig = await getPricingConfig(client);
        const conflicts = await findOverlappingBookingsForVehicle(vehicle, window, txConfig, client);
        if (conflicts.length > 0) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "This vehicle is already booked for the selected dates. Please choose different dates or another vehicle.",
            code: "BOOKING_CONFLICT",
          });
        }

        // Recalculate price strictly on server — NEVER trust browser totals
        const pricing = calculateBookingPricing({
          vehicle,
          window,
          pickupLocation: cleanPickupLocation,
          dropLocation: cleanDropLocation,
          config: txConfig,
        });

        // Resolve authenticated customer session (if logged in) without blocking guest bookings
        const authUser = await resolveAuthenticatedUser(req).catch(() => null);
        let customerId = authUser?.id || null;

        if (!customerId) {
          // Upsert guest customer safely without overwriting KYC fields or registered account profiles
          const customerResult = await client.query(
            `INSERT INTO customers (full_name, email, phone)
             VALUES ($1, $2, $3)
             ON CONFLICT (email) DO UPDATE SET
               full_name = CASE WHEN customers.password_hash IS NULL THEN EXCLUDED.full_name ELSE customers.full_name END,
               phone = CASE WHEN customers.password_hash IS NULL THEN COALESCE(EXCLUDED.phone, customers.phone) ELSE customers.phone END,
               updated_at = NOW()
             RETURNING id`,
            [customerCheck.name, customerCheck.email, customerCheck.phone]
          );
          customerId = customerResult.rows[0]?.id || null;
        }

        const bookingReference = generateBookingReference();
        const vehicleDisplayName = vehicle.variant ? `${vehicle.name} ${vehicle.variant}` : vehicle.name;

        const provisionalBooking = {
          booking_reference: bookingReference,
          customer_name: customerCheck.name,
          customer_phone: customerCheck.phone,
          vehicle_name: vehicleDisplayName,
          pickup_location: cleanPickupLocation,
          drop_location: cleanDropLocation,
          pickup_address: cleanPickupAddress,
          drop_address: cleanDropAddress,
          pickup_date: window.pickupDate,
          return_date: window.returnDate,
          pickup_time: window.pickupTime,
          return_time: window.returnTime,
        };
        const whatsappUrl = buildWhatsAppUrl({ booking: provisionalBooking, pricing });

        const initialBookingStatus = "confirmed";
        const initialPaymentStatus = "pending";

        const insertResult = await client.query(
          `INSERT INTO bookings (
            booking_reference, customer_id, vehicle_id, vehicle_slug,
            customer_name, customer_email, customer_phone, vehicle_name,
            pickup_location, drop_location,
            pickup_address, drop_address,
            pickup_latitude, pickup_longitude, drop_latitude, drop_longitude,
            pickup_date, return_date, pickup_time, return_time, pickup_at, return_at,
            rental_days, included_km, estimated_rental, extra_km_rate,
            base_rental, additional_charges, tax_rate_percent, tax_amount, total_rental_payable,
            security_deposit_amount, security_deposit_note, pricing_breakdown,
            whatsapp_message, status, payment_status, total_paid, total_refunded
          ) VALUES (
            $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39
          ) RETURNING *`,
          [
            bookingReference,
            customerId,
            vehicle.id,
            vehicle.slug,
            customerCheck.name,
            customerCheck.email,
            customerCheck.phone,
            vehicleDisplayName,
            cleanPickupLocation,
            cleanDropLocation,
            cleanPickupAddress,
            cleanDropAddress,
            cleanPickupLat,
            cleanPickupLng,
            cleanDropLat,
            cleanDropLng,
            window.pickupDate,
            window.returnDate,
            window.pickupSqlTime,
            window.returnSqlTime,
            window.pickupAt,
            window.returnAt,
            pricing.rentalDays,
            pricing.includedKmTotal,
            pricing.totalRentalPayable,
            pricing.extraKmRate,
            pricing.baseRental,
            pricing.additionalChargesTotal,
            pricing.taxRatePercent,
            pricing.taxAmount,
            pricing.totalRentalPayable,
            pricing.refundableSecurityDeposit.amount,
            pricing.refundableSecurityDeposit.note,
            JSON.stringify(pricing),
            whatsappUrl,
            initialBookingStatus,
            initialPaymentStatus,
            0,
            0,
          ]
        );

        await client.query("COMMIT");

        const savedBooking = insertResult.rows[0];
        await dispatchNotificationSafely(() => notifyBookingCreated(pool, { booking: savedBooking }));

        if (idempotencyKey) {
          recentIdempotencyKeys.set(idempotencyKey, {
            createdAt: Date.now(),
            bookingReference: savedBooking?.booking_reference || bookingReference,
          });
        }

        return res.status(201).json({
          success: true,
          booking: savedBooking,
          pricing,
          whatsappUrl,
          message: "Booking confirmed and saved. You may also share your reference on WhatsApp for handover coordination.",
        });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        // PostgreSQL exclusion constraint violation (concurrent overlap)
        if (err.code === "23P01") {
          return res.status(409).json({
            error: "This vehicle was just reserved for overlapping dates. Please select different dates or another vehicle.",
            code: "BOOKING_CONFLICT",
          });
        }
        throw err;
      } finally {
        client.release();
      }
    }

    // In-memory mode (when DATABASE_URL is not configured) — serialized via per-vehicle lock
    const result = await withVehicleLock(resolvedSlug, async () => {
      const { vehicle } = await findVehicleBySlug(resolvedSlug);
      if (!vehicle) {
        return { status: 404, body: { error: "Selected vehicle was not found." } };
      }
      if (vehicle.is_available === false) {
        return {
          status: 409,
          body: {
            error: "This vehicle is currently unavailable in our fleet. Please choose another vehicle.",
            code: "VEHICLE_UNAVAILABLE",
          },
        };
      }

      const conflicts = await findOverlappingBookingsForVehicle(vehicle, window, config);
      if (conflicts.length > 0) {
        return {
          status: 409,
          body: {
            error: "This vehicle is already booked for the selected dates. Please choose different dates or another vehicle.",
            code: "BOOKING_CONFLICT",
          },
        };
      }

      // Server-side authoritative pricing calculation
      const pricing = calculateBookingPricing({
        vehicle,
        window,
        pickupLocation: cleanPickupLocation,
        dropLocation: cleanDropLocation,
        config,
      });

      let customer = fallbackCustomers.find((c) => c.email === customerCheck.email);
      if (!customer) {
        customer = {
          id: "c-" + crypto.randomUUID().slice(0, 8),
          full_name: customerCheck.name,
          email: customerCheck.email,
          phone: customerCheck.phone,
          city: "Lucknow",
          state: "Uttar Pradesh",
          kyc_verified: false,
          created_at: new Date().toISOString(),
        };
        fallbackCustomers.unshift(customer);
      } else {
        customer.full_name = customerCheck.name;
        customer.phone = customerCheck.phone;
      }

      const bookingReference = generateBookingReference();
      const vehicleDisplayName = vehicle.variant ? `${vehicle.name} ${vehicle.variant}` : vehicle.name;

      const newBooking = {
        id: "b-" + crypto.randomUUID().slice(0, 8),
        booking_reference: bookingReference,
        customer_id: customer.id,
        vehicle_id: vehicle.id,
        vehicle_slug: vehicle.slug,
        customer_name: customerCheck.name,
        customer_email: customerCheck.email,
        customer_phone: customerCheck.phone,
        vehicle_name: vehicleDisplayName,
        pickup_location: cleanPickupLocation,
        drop_location: cleanDropLocation,
        pickup_address: cleanPickupAddress,
        drop_address: cleanDropAddress,
        pickup_latitude: cleanPickupLat,
        pickup_longitude: cleanPickupLng,
        drop_latitude: cleanDropLat,
        drop_longitude: cleanDropLng,
        pickup_date: window.pickupDate,
        return_date: window.returnDate,
        pickup_time: window.pickupTime,
        return_time: window.returnTime,
        pickup_at: window.pickupAt,
        return_at: window.returnAt,
        rental_days: pricing.rentalDays,
        included_km: pricing.includedKmTotal,
        estimated_rental: pricing.totalRentalPayable,
        extra_km_rate: pricing.extraKmRate,
        base_rental: pricing.baseRental,
        additional_charges: pricing.additionalChargesTotal,
        tax_rate_percent: pricing.taxRatePercent,
        tax_amount: pricing.taxAmount,
        total_rental_payable: pricing.totalRentalPayable,
        security_deposit_amount: pricing.refundableSecurityDeposit.amount,
        security_deposit_note: pricing.refundableSecurityDeposit.note,
        pricing_breakdown: pricing,
        status: "confirmed",
        payment_status: "pending",
        total_paid: 0,
        total_refunded: 0,
        created_at: new Date().toISOString(),
      };

      const whatsappUrl = buildWhatsAppUrl({ booking: newBooking, pricing });
      newBooking.whatsapp_message = whatsappUrl;
      fallbackBookings.unshift(newBooking);

      if (idempotencyKey) {
        recentIdempotencyKeys.set(idempotencyKey, {
          createdAt: Date.now(),
          bookingReference,
        });
      }

      return {
        status: 201,
        body: {
          success: true,
          booking: newBooking,
          pricing,
          whatsappUrl,
          message: "Booking confirmed and saved. You may also share your reference on WhatsApp for handover coordination.",
        },
      };
    });

    if (result.status !== 201 && idempotencyKey) {
      recentIdempotencyKeys.delete(idempotencyKey);
    }

    return res.status(result.status).json(result.body);
  } catch (err) {
    const rawKey = req.headers["x-idempotency-key"] || req.body?.idempotencyKey;
    if (typeof rawKey === "string" && rawKey.trim()) {
      recentIdempotencyKeys.delete(rawKey.trim().slice(0, 128));
    }
    console.error("[POST /api/bookings]", err.message);
    if (isDatabaseConnectivityError(err)) {
      return res.status(503).json({ error: "Booking service is temporarily unavailable. Please try again shortly." });
    }
    res.status(500).json({ error: "Failed to create booking. Please try again." });
  }
});

// GET /api/bookings/:reference (Privacy-hardened role-scoped booking reference lookup — Phase 8, Step 2 / H1)
app.get("/api/bookings/:reference", noStoreMiddleware, async (req, res) => {
  const clientIp = getTrustedClientIp(req);
  const ipRate = bookingLookupIpLimiter.check(`ip:${clientIp}`);
  if (!ipRate.allowed) {
    res.setHeader("Retry-After", String(ipRate.retryAfterSec));
    return res.status(429).json({
      error: "Too many booking lookup requests. Please wait a moment and try again.",
      code: "RATE_LIMITED",
    });
  }

  const ref = String(req.params.reference || "").trim().toUpperCase();
  let booking = null;

  if (pool) {
    try {
      const result = await pool.query(
        `SELECT b.id, b.booking_reference, b.customer_id, b.vehicle_id, b.vehicle_slug, b.vehicle_name,
                b.pickup_location, b.drop_location, b.pickup_address, b.drop_address,
                b.pickup_date, b.return_date, b.pickup_time, b.return_time, b.pickup_at, b.return_at,
                b.rental_days, b.included_km, b.extra_km_rate, b.base_rental, b.additional_charges,
                b.tax_rate_percent, b.tax_amount, b.total_rental_payable, b.estimated_rental,
                b.security_deposit_amount, b.security_deposit_note, b.pricing_breakdown,
                b.status, b.payment_status, b.customer_name, b.customer_email, b.customer_phone, b.created_at,
                v.vendor_id AS vehicle_vendor_id
         FROM bookings b
         LEFT JOIN vehicles v ON v.id = b.vehicle_id
         WHERE UPPER(b.booking_reference) = $1
         LIMIT 1`,
        [ref]
      );
      booking = result.rows[0] || null;
    } catch (err) {
      console.warn("[GET /api/bookings/:reference] Fallback:", err.message);
    }
  }

  if (!booking) {
    booking = fallbackBookings.find((b) => String(b.booking_reference).toUpperCase() === ref) || null;
  }

  if (!booking) {
    return res.status(404).json({ error: "Booking reference not found." });
  }

  const authUser = await resolveAuthenticatedUser(req).catch(() => null);

  // Unauthenticated caller -> minimal public status only (zero name, address, email, phone, or KYC)
  if (!authUser) {
    return res.json({
      booking: formatBookingReferenceView(booking, "public"),
    });
  }

  // Admin -> full booking details
  if (authUser.role === "admin") {
    return res.json({
      booking: formatBookingReferenceView(booking, "admin"),
    });
  }

  // Owning customer -> full own booking details
  const isOwner =
    (booking.customer_id && String(booking.customer_id) === String(authUser.id)) ||
    (authUser.email &&
      booking.customer_email &&
      String(booking.customer_email).trim().toLowerCase() === String(authUser.email).trim().toLowerCase());
  if (isOwner) {
    return res.json({
      booking: formatBookingReferenceView(booking, "owner"),
    });
  }

  // Approved vendor assigned to this booking's vehicle -> fulfillment view with masked guest label
  if (authUser.role === "vendor" && booking.vehicle_vendor_id && pool) {
    const vRes = await pool
      .query(`SELECT id, status FROM vendors WHERE customer_id = $1 LIMIT 1`, [authUser.id])
      .catch(() => ({ rows: [] }));
    const vendorRow = vRes.rows[0];
    if (
      vendorRow &&
      vendorRow.status === "approved" &&
      String(vendorRow.id) === String(booking.vehicle_vendor_id)
    ) {
      return res.json({
        booking: formatBookingReferenceView(booking, "vendor", {
          maskNameForVendor: maskCustomerNameForVendor,
        }),
      });
    }
  }

  // Authenticated non-owner customer or unassigned vendor -> 403 Forbidden
  return res.status(403).json({
    error: "Forbidden. You do not have permission to view this booking.",
  });
});

// PATCH /api/bookings/:id/status (Admin-only status & payment status transition with overlap safety)
const ALLOWED_BOOKING_TRANSITIONS = {
  enquiry: ["pending", "confirmed", "cancelled"],
  pending: ["confirmed", "cancelled"],
  confirmed: ["active", "completed", "cancelled"],
  active: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

app.patch("/api/bookings/:id/status", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, payment_status } = req.body || {};
    const allowedStatuses = ["enquiry", "pending", "confirmed", "active", "completed", "cancelled"];

    if (payment_status !== undefined) {
      return res.status(400).json({
        error:
          "Direct payment_status updates are disabled. Record payments or refunds through the manual payment ledger endpoints.",
        code: "PAYMENT_LEDGER_REQUIRED",
      });
    }
    if (status === undefined) {
      return res.status(400).json({ error: "Provide status to update." });
    }
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Allowed: ${allowedStatuses.join(", ")}` });
    }

    if (pool) {
      const existing = await pool.query(
        `SELECT id, booking_reference, status, customer_id, customer_email,
                TO_CHAR(return_date, 'YYYY-MM-DD') AS return_date
         FROM bookings
         WHERE id::text = $1 OR UPPER(booking_reference) = UPPER($1)
         LIMIT 1`,
        [id]
      );
      if (existing.rows.length === 0) {
        return res.status(404).json({ error: "Booking not found." });
      }
      const current = existing.rows[0];
      if (status !== current.status) {
        const permitted = ALLOWED_BOOKING_TRANSITIONS[current.status] || [];
        if (!permitted.includes(status)) {
          return res.status(400).json({
            error: `Cannot transition booking from "${current.status}" to "${status}".`,
          });
        }
      }

      // Direct Admin activation (confirmed -> active) is strictly blocked:
      // Admin must initiate handover and the customer must provide consent + first valid GPS fix.
      if (current.status === "confirmed" && status === "active") {
        return res.status(409).json({
          error:
            "Direct ride activation is disabled. Click 'Initiate Handover' first — the booking activates automatically once the customer enables live GPS location.",
          code: "LOCATION_REQUIRED_FOR_ACTIVATION",
        });
      }

      try {
        const result = await pool.query(
          `UPDATE bookings
           SET status = $2,
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [current.id, status]
        );
        if (status === "active") {
          await startTrackingSessionForBooking(pool, {
            bookingId: current.id,
            customerId: current.customer_id || null,
          }).catch((trackErr) => {
            console.warn("[Tracking] Failed to open session on active transition:", trackErr.message);
          });
        } else if (status === "completed" || status === "cancelled") {
          await stopTrackingSessionForBooking(pool, {
            bookingId: current.id,
          }).catch((trackErr) => {
            console.warn("[Tracking] Failed to stop session on completion:", trackErr.message);
          });
        }
        if (status === "cancelled" && result.rows[0]) {
          await dispatchNotificationSafely(() => notifyBookingCancelled(pool, { booking: result.rows[0] }));
        }
        return res.json({ success: true, booking: result.rows[0] });
      } catch (err) {
        if (err.code === "23P01") {
          return res.status(409).json({
            error: "Cannot activate this booking because another reservation overlaps these dates.",
            code: "BOOKING_CONFLICT",
          });
        }
        throw err;
      }
    }

    const found = fallbackBookings.find(
      (b) => b.id === id || String(b.booking_reference).toUpperCase() === String(id).toUpperCase()
    );
    if (!found) return res.status(404).json({ error: "Booking not found." });
    if (status !== found.status) {
      const permitted = ALLOWED_BOOKING_TRANSITIONS[found.status] || [];
      if (!permitted.includes(status)) {
        return res.status(400).json({
          error: `Cannot transition booking from "${found.status}" to "${status}".`,
        });
      }
      found.status = status;
    }
    res.json({ success: true, booking: found });
  } catch (err) {
    console.error("[PATCH /api/bookings/:id/status]", err.message);
    res.status(503).json({ error: "Unable to update booking status right now." });
  }
});

// GET /api/bookings (Admin-only list with optional status & search filters — never exposes KYC)
app.get("/api/bookings", requireAdmin, async (req, res) => {
  try {
    const statusFilter = String(req.query.status || "").trim().toLowerCase();
    const search = String(req.query.search || "").trim().toLowerCase();

    if (pool) {
      const clauses = [];
      const params = [];
      if (statusFilter && statusFilter !== "all") {
        params.push(statusFilter);
        clauses.push(`b.status = $${params.length}`);
      }
      if (search) {
        params.push(`%${search}%`);
        const p = `$${params.length}`;
        clauses.push(
          `(LOWER(b.booking_reference) LIKE ${p} OR LOWER(b.customer_name) LIKE ${p} OR LOWER(b.customer_email) LIKE ${p} OR LOWER(b.customer_phone) LIKE ${p} OR LOWER(b.vehicle_name) LIKE ${p})`
        );
      }
      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const result = await pool.query(
        `SELECT b.id, b.booking_reference, b.customer_id, b.vehicle_id, b.vehicle_slug,
                b.customer_name, b.customer_email, b.customer_phone, b.vehicle_name,
                b.pickup_location, b.drop_location, b.pickup_address, b.drop_address,
                b.pickup_date, b.return_date,
                b.pickup_time, b.return_time, b.pickup_at, b.return_at,
                b.rental_days, b.included_km, b.estimated_rental, b.extra_km_rate,
                b.base_rental, b.additional_charges, b.tax_rate_percent, b.tax_amount,
                b.total_rental_payable, b.security_deposit_amount, b.security_deposit_note,
                b.pricing_breakdown, b.whatsapp_message, b.status, b.payment_status,
                b.total_paid, b.total_refunded,
                GREATEST(0, b.total_paid - b.total_refunded)::numeric AS net_paid,
                CASE WHEN b.status = 'cancelled' THEN 0 ELSE GREATEST(0, COALESCE(b.total_rental_payable, b.estimated_rental) - b.total_paid + b.total_refunded) END::numeric AS balance_due,
                b.legacy_payment_status, b.payment_needs_reconciliation,
                b.created_at,
                s.status AS tracking_status,
                s.consent_status AS tracking_consent_status,
                s.handover_initiated_at
         FROM bookings b
         LEFT JOIN public.ride_tracking_sessions s ON s.booking_id = b.id
         ${whereSql}
         ORDER BY b.created_at DESC`,
        params
      );
      return res.json({ bookings: result.rows });
    }
    const mappedFallback = fallbackBookings.map((b) => {
      const payable = Number(b.total_rental_payable ?? b.estimated_rental ?? 0);
      const totalPaid = Number(b.total_paid ?? 0);
      const totalRefunded = Number(b.total_refunded ?? 0);
      const netPaid = Math.max(0, Math.round((totalPaid - totalRefunded) * 100) / 100);
      const balanceDue =
        b.status === "cancelled"
          ? 0
          : Math.max(0, Math.round((payable - totalPaid + totalRefunded) * 100) / 100);
      return {
        ...b,
        total_paid: totalPaid,
        total_refunded: totalRefunded,
        net_paid: netPaid,
        balance_due: balanceDue,
        legacy_payment_status: b.legacy_payment_status ?? null,
        payment_needs_reconciliation: Boolean(b.payment_needs_reconciliation),
      };
    });
    res.json({ bookings: mappedFallback });
  } catch (err) {
    console.error("[GET /api/bookings]", err.message);
    res.status(503).json({ error: "Unable to load bookings right now." });
  }
});

// GET /api/customers (Admin-only directory with aggregated booking stats — never exposes password_hash or KYC docs)
app.get("/api/customers", requireAdmin, async (req, res) => {
  try {
    const search = String(req.query.search || "").trim().toLowerCase();
    if (pool) {
      const params = [];
      let whereSql = "";
      if (search) {
        params.push(`%${search}%`);
        whereSql = `WHERE LOWER(c.full_name) LIKE $1 OR LOWER(c.email) LIKE $1 OR LOWER(COALESCE(c.phone,'')) LIKE $1`;
      }
      const result = await pool.query(
        `SELECT c.id, c.full_name, c.email, c.phone, c.role,
                COALESCE(c.account_status, 'active') AS account_status,
                c.city, c.state, c.kyc_verified, c.created_at,
                COUNT(b.id)::int AS booking_count,
                COALESCE(SUM(CASE WHEN b.status <> 'cancelled' THEN COALESCE(b.total_rental_payable, b.estimated_rental) ELSE 0 END), 0)::numeric AS total_spend
         FROM customers c
         LEFT JOIN bookings b ON b.customer_id = c.id OR LOWER(b.customer_email) = LOWER(c.email)
         ${whereSql}
         GROUP BY c.id
         ORDER BY c.created_at DESC`,
        params
      );
      return res.json({ customers: result.rows });
    }
    res.json({
      customers: fallbackCustomers.map((c) => ({
        id: c.id,
        full_name: c.full_name,
        email: c.email,
        phone: c.phone,
        role: c.role || "customer",
        account_status: c.account_status || "active",
        city: c.city,
        state: c.state,
        kyc_verified: Boolean(c.kyc_verified),
        booking_count: 0,
        total_spend: 0,
        created_at: c.created_at,
      })),
    });
  } catch (err) {
    console.error("[GET /api/customers]", err.message);
    res.status(503).json({ error: "Unable to load customers directory." });
  }
});

// GET /api/admin/customers/:id/bookings (Admin-only booking history for a specific customer)
app.get("/api/admin/customers/:id/bookings", requireAdmin, async (req, res) => {
  try {
    const customerId = req.params.id;
    if (pool) {
      const custRes = await pool.query(
        `SELECT id, full_name, email, phone, role, COALESCE(account_status, 'active') AS account_status,
                city, state, kyc_verified, created_at
         FROM customers WHERE id::text = $1 LIMIT 1`,
        [customerId]
      );
      if (custRes.rows.length === 0) {
        return res.status(404).json({ error: "Customer not found." });
      }
      const customer = custRes.rows[0];
      const bookRes = await pool.query(
        `SELECT id, booking_reference, vehicle_name, pickup_location, drop_location,
                pickup_address, drop_address, pickup_date, return_date, pickup_time, return_time,
                rental_days, total_rental_payable, estimated_rental, status, payment_status, created_at
         FROM bookings
         WHERE customer_id = $1 OR LOWER(customer_email) = LOWER($2)
         ORDER BY created_at DESC`,
        [customer.id, customer.email]
      );
      return res.json({ customer, bookings: bookRes.rows });
    }
    res.json({ customer: null, bookings: [] });
  } catch (err) {
    console.error("[GET /api/admin/customers/:id/bookings]", err.message);
    res.status(503).json({ error: "Unable to load customer booking history." });
  }
});

// PATCH /api/admin/customers/:id/status (Admin-only suspend/reactivate customer; revokes sessions on suspend)
app.patch("/api/admin/customers/:id/status", requireAdmin, async (req, res) => {
  try {
    const targetId = req.params.id;
    const nextStatus = String(req.body?.account_status || "").trim();
    if (!["active", "suspended"].includes(nextStatus)) {
      return res.status(400).json({ error: "account_status must be 'active' or 'suspended'." });
    }
    if (String(req.adminUser.id) === String(targetId) && nextStatus === "suspended") {
      return res.status(400).json({ error: "You cannot suspend your own active admin account." });
    }

    if (pool) {
      const result = await pool.query(
        `UPDATE customers
         SET account_status = $2, updated_at = NOW()
         WHERE id::text = $1
         RETURNING id, full_name, email, role, account_status`,
        [targetId, nextStatus]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ error: "Customer not found." });
      }
      if (nextStatus === "suspended") {
        await pool.query(
          "UPDATE auth_sessions SET revoked_at = NOW() WHERE customer_id = $1 AND revoked_at IS NULL",
          [result.rows[0].id]
        );
      }
      return res.json({ success: true, customer: result.rows[0] });
    }
    res.status(404).json({ error: "Customer not found." });
  } catch (err) {
    console.error("[PATCH /api/admin/customers/:id/status]", err.message);
    res.status(503).json({ error: "Unable to update customer account status." });
  }
});

// GET /api/admin/vendors (Admin-only vendor applications & profiles)
app.get("/api/admin/vendors", requireAdmin, async (req, res) => {
  try {
    if (pool) {
      const result = await pool.query(
        `SELECT vn.*,
                COUNT(v.id)::int AS vehicle_count,
                COUNT(v.id) FILTER (WHERE v.approval_status = 'pending')::int AS pending_vehicle_count
         FROM vendors vn
         LEFT JOIN vehicles v ON v.vendor_id = vn.id
         GROUP BY vn.id
         ORDER BY
           CASE vn.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
           vn.created_at DESC`
      );
      return res.json({ vendors: result.rows });
    }
    res.json({ vendors: [] });
  } catch (err) {
    console.error("[GET /api/admin/vendors]", err.message);
    res.status(503).json({ error: "Unable to load vendor applications." });
  }
});

// PATCH /api/admin/vendors/:id/status (Admin-only approve, reject, or suspend vendor application)
app.patch("/api/admin/vendors/:id/status", requireAdmin, async (req, res) => {
  try {
    const vendorId = req.params.id;
    const nextStatus = String(req.body?.status || "").trim();
    const reason = req.body?.rejection_reason !== undefined ? String(req.body.rejection_reason).trim().slice(0, 500) : null;
    if (!["approved", "rejected", "suspended", "pending"].includes(nextStatus)) {
      return res.status(400).json({ error: "status must be 'approved', 'rejected', 'suspended', or 'pending'." });
    }

    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const upd = await client.query(
          `UPDATE vendors
           SET status = $2::varchar,
               rejection_reason = CASE WHEN $2::text IN ('rejected','suspended') THEN COALESCE($3::text, rejection_reason) ELSE NULL END,
               reviewed_by = $4,
               reviewed_at = NOW(),
               updated_at = NOW()
           WHERE id::text = $1
           RETURNING *`,
          [vendorId, nextStatus, reason, req.adminUser.id]
        );
        if (upd.rows.length === 0) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: "Vendor not found." });
        }
        const vendor = upd.rows[0];

        if (nextStatus === "approved" && vendor.customer_id) {
          await client.query(
            `UPDATE customers SET role = CASE WHEN role = 'admin' THEN 'admin' ELSE 'vendor' END, updated_at = NOW()
             WHERE id = $1`,
            [vendor.customer_id]
          );
        } else if (nextStatus === "rejected" || nextStatus === "suspended") {
          // Ensure unapproved/suspended vendor vehicles are unpublished from public catalog
          await client.query(
            `UPDATE vehicles SET is_published = FALSE, updated_at = NOW() WHERE vendor_id = $1`,
            [vendor.id]
          );
        }

        await client.query("COMMIT");
        await dispatchNotificationSafely(() => notifyVendorStatusDecision(pool, { vendor }));
        return res.json({ success: true, vendor });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }
    res.status(404).json({ error: "Vendor not found." });
  } catch (err) {
    console.error("[PATCH /api/admin/vendors/:id/status]", err.message);
    res.status(503).json({ error: "Unable to update vendor status." });
  }
});

// PATCH /api/admin/vendors/:id/commission (Admin-only update vendor platform commission rate)
app.patch("/api/admin/vendors/:id/commission", requireAdmin, async (req, res) => {
  try {
    const rate = Number(req.body?.commission_rate_percent);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      return res.status(400).json({ error: "Commission rate must be between 0 and 100%." });
    }
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const result = await pool.query(
      `UPDATE vendors SET commission_rate_percent = $2, updated_at = NOW()
       WHERE id::text = $1 RETURNING *`,
      [req.params.id, rate]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Vendor not found." });
    }
    res.json({ success: true, vendor: result.rows[0] });
  } catch (err) {
    console.error("[PATCH /api/admin/vendors/:id/commission]", err.message);
    res.status(503).json({ error: "Unable to update vendor commission rate." });
  }
});

// GET /api/admin/vendors/:id/payouts (Admin-only list vendor payout ledger)
app.get("/api/admin/vendors/:id/payouts", requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const vn = await pool.query("SELECT id, business_name, commission_rate_percent FROM vendors WHERE id::text = $1 LIMIT 1", [req.params.id]);
    if (vn.rows.length === 0) {
      return res.status(404).json({ error: "Vendor not found." });
    }
    const payouts = await pool.query(
      `SELECT * FROM vendor_payouts WHERE vendor_id = $1 ORDER BY created_at DESC`,
      [vn.rows[0].id]
    );
    res.json({ vendor: vn.rows[0], payouts: payouts.rows });
  } catch (err) {
    console.error("[GET /api/admin/vendors/:id/payouts]", err.message);
    res.status(503).json({ error: "Unable to load vendor payouts." });
  }
});

// POST /api/admin/vendors/:id/payouts (Admin-only record a real vendor settlement/payout)
app.post("/api/admin/vendors/:id/payouts", requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const amount = Number(req.body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: "Payout amount must be greater than 0." });
    }
    const status = ["pending", "processing", "paid", "cancelled"].includes(req.body?.status)
      ? req.body.status
      : "paid";
    const method = String(req.body?.payment_method || "bank_transfer").trim().slice(0, 40) || "bank_transfer";
    const ref = req.body?.transaction_reference ? String(req.body.transaction_reference).trim().slice(0, 120) : null;
    const notes = req.body?.notes ? String(req.body.notes).trim().slice(0, 500) : null;
    const periodStart = req.body?.period_start || null;
    const periodEnd = req.body?.period_end || null;

    const vn = await pool.query("SELECT * FROM vendors WHERE id::text = $1 LIMIT 1", [req.params.id]);
    if (vn.rows.length === 0) {
      return res.status(404).json({ error: "Vendor not found." });
    }

    const paidAt = status === "paid" ? new Date().toISOString() : null;
    const result = await pool.query(
      `INSERT INTO vendor_payouts (
         vendor_id, amount, status, payment_method, transaction_reference,
         period_start, period_end, notes, processed_by, paid_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [vn.rows[0].id, amount, status, method, ref, periodStart, periodEnd, notes, req.adminUser.id, paidAt]
    );
    await dispatchNotificationSafely(() => notifyVendorPayoutSettled(pool, { vendor: vn.rows[0], payout: result.rows[0] }));
    res.status(201).json({ success: true, payout: result.rows[0] });
  } catch (err) {
    console.error("[POST /api/admin/vendors/:id/payouts]", err.message);
    res.status(503).json({ error: "Unable to record vendor payout." });
  }
});

// ============================================================================
// PHASE 6 — VENDOR PORTAL API (Strictly Scoped to Authenticated Vendor)
// ============================================================================

// GET /api/vendor/me (Returns authenticated user's vendor partner profile if any)
app.get("/api/vendor/me", requireAuth, async (req, res) => {
  try {
    const vendor = await findVendorByCustomerId(req.authUser.id);
    res.json({
      authenticated: true,
      user: req.authUser,
      vendor,
    });
  } catch (err) {
    console.error("[GET /api/vendor/me]", err.message);
    res.status(503).json({ error: "Unable to load vendor profile." });
  }
});

// POST /api/vendor/apply (Authenticated customer applies to become an external fleet partner)
app.post("/api/vendor/apply", requireAuth, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const existing = await findVendorByCustomerId(req.authUser.id);
    if (existing) {
      return res.status(409).json({ error: "A vendor application already exists for your account.", vendor: existing });
    }

    const businessName = String(req.body?.business_name || "").trim();
    const ownerName = String(req.body?.owner_name || req.authUser.fullName || "").trim();
    const phone = String(req.body?.phone || req.authUser.phone || "").trim();
    const city = String(req.body?.city || req.authUser.city || "Lucknow").trim().slice(0, 60);
    const state = String(req.body?.state || req.authUser.state || "Uttar Pradesh").trim().slice(0, 60);
    const operatingHub = String(req.body?.operating_hub || city || "Lucknow").trim().slice(0, 120);

    if (businessName.length < 2 || businessName.length > 140) {
      return res.status(400).json({ error: "Business or fleet name is required (2–140 characters)." });
    }
    if (ownerName.length < 2 || ownerName.length > 100) {
      return res.status(400).json({ error: "Owner name is required (2–100 characters)." });
    }
    if (phone.replace(/\D/g, "").length < 10) {
      return res.status(400).json({ error: "Please enter a valid 10-digit mobile number." });
    }

    const result = await pool.query(
      `INSERT INTO vendors (
         customer_id, business_name, owner_name, email, phone, city, state, operating_hub, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')
       RETURNING *`,
      [req.authUser.id, businessName, ownerName, req.authUser.email.toLowerCase(), phone, city, state, operatingHub]
    );

    const savedVendor = result.rows[0];
    await dispatchNotificationSafely(() => notifyVendorApplication(pool, { vendor: savedVendor }));
    res.status(201).json({
      success: true,
      vendor: savedVendor,
      message: "Partner application submitted for Drive Your Dreams admin review.",
    });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "A vendor application with this email already exists." });
    }
    console.error("[POST /api/vendor/apply]", err.message);
    res.status(503).json({ error: "Unable to submit vendor application right now." });
  }
});

// PATCH /api/vendor/profile (Update vendor business & payout reference details; cannot self-approve)
app.patch("/api/vendor/profile", requireVendorRecord, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const b = req.body || {};
    const businessName = b.business_name !== undefined ? String(b.business_name).trim().slice(0, 140) : null;
    const ownerName = b.owner_name !== undefined ? String(b.owner_name).trim().slice(0, 100) : null;
    const phone = b.phone !== undefined ? String(b.phone).trim().slice(0, 20) : null;
    const city = b.city !== undefined ? String(b.city).trim().slice(0, 60) : null;
    const state = b.state !== undefined ? String(b.state).trim().slice(0, 60) : null;
    const operatingHub = b.operating_hub !== undefined ? String(b.operating_hub).trim().slice(0, 120) : null;
    const bankHolder = b.bank_account_holder !== undefined ? String(b.bank_account_holder).trim().slice(0, 120) : null;
    const bankLast4Raw = b.bank_account_number_last4 !== undefined ? String(b.bank_account_number_last4).replace(/\D/g, "").slice(-4) : null;
    const bankIfsc = b.bank_ifsc !== undefined ? String(b.bank_ifsc).trim().toUpperCase().slice(0, 20) : null;
    const upiId = b.upi_id !== undefined ? String(b.upi_id).trim().slice(0, 100) : null;
    const gstNumber = b.gst_number !== undefined ? String(b.gst_number).trim().toUpperCase().slice(0, 30) : null;
    const panLast4Raw = b.pan_number_last4 !== undefined ? String(b.pan_number_last4).trim().toUpperCase().slice(-4) : null;

    if (businessName !== null && businessName.length < 2) {
      return res.status(400).json({ error: "Business name must be at least 2 characters." });
    }
    if (phone !== null && phone.replace(/\D/g, "").length < 10) {
      return res.status(400).json({ error: "Please enter a valid 10-digit phone number." });
    }

    const result = await pool.query(
      `UPDATE vendors SET
         business_name = COALESCE($2, business_name),
         owner_name = COALESCE($3, owner_name),
         phone = COALESCE($4, phone),
         city = COALESCE($5, city),
         state = COALESCE($6, state),
         operating_hub = COALESCE($7, operating_hub),
         bank_account_holder = COALESCE($8, bank_account_holder),
         bank_account_number_last4 = COALESCE($9, bank_account_number_last4),
         bank_ifsc = COALESCE($10, bank_ifsc),
         upi_id = COALESCE($11, upi_id),
         gst_number = COALESCE($12, gst_number),
         pan_number_last4 = COALESCE($13, pan_number_last4),
         updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        req.vendor.id,
        businessName,
        ownerName,
        phone,
        city,
        state,
        operatingHub,
        bankHolder,
        bankLast4Raw || null,
        bankIfsc,
        upiId,
        gstNumber,
        panLast4Raw || null,
      ]
    );
    res.json({ success: true, vendor: result.rows[0] });
  } catch (err) {
    console.error("[PATCH /api/vendor/profile]", err.message);
    res.status(503).json({ error: "Unable to update vendor profile." });
  }
});

// POST /api/vendor/uploads (Approved vendor PUBLIC vehicle photograph upload ONLY — images only, magic bytes + 5MB limit)
// Compliance documents (RC, Insurance, Permit/PUC) MUST use POST /api/vendor/vehicles/:vehicleId/documents (private encrypted storage).
app.post("/api/vendor/uploads", requireApprovedVendor, async (req, res) => {
  try {
    const dataUrl = String(req.body?.dataUrl || "");
    const match = dataUrl.match(/^data:(image\/jpeg|image\/png|image\/webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      return res.status(400).json({
        error:
          "Only JPG, PNG, or WEBP vehicle photographs are permitted on public uploads. Upload RC, Insurance, or PUC/Permit documents via the private document endpoint.",
      });
    }
    const mime = match[1];
    const buffer = Buffer.from(match[2], "base64");
    if (buffer.length === 0 || buffer.length > 3 * 1024 * 1024) {
      return res.status(400).json({ error: "Uploaded photo must be 3 MB or smaller." });
    }

    // Verify magic bytes match declared image MIME type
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

    const extMap = {
      "image/jpeg": { ok: isJpg, ext: "jpg" },
      "image/png": { ok: isPng, ext: "png" },
      "image/webp": { ok: isWebp, ext: "webp" },
    };
    const check = extMap[mime];
    if (!check || !check.ok) {
      return res.status(400).json({ error: "File contents do not match the declared image type." });
    }

    const fileName = `${crypto.randomUUID()}.${check.ext}`;
    const publicPhotoBucket = String(process.env.VENDOR_PHOTOS_STORAGE_BUCKET || "").trim();
    const supaUrl = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
    const supaServiceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

    if (publicPhotoBucket && supaUrl && supaServiceKey) {
      const privateKycBucket = String(process.env.KYC_STORAGE_BUCKET || "dyd-private-kyc").trim();
      const privateVendorBucket = String(process.env.VENDOR_DOCS_STORAGE_BUCKET || privateKycBucket).trim();
      if (
        publicPhotoBucket === "dyd-private-kyc" ||
        publicPhotoBucket === privateKycBucket ||
        publicPhotoBucket === privateVendorBucket
      ) {
        return res.status(503).json({
          error: "VENDOR_PHOTOS_STORAGE_BUCKET must be a dedicated public bucket separate from private KYC storage.",
        });
      }
      const objectPath = `vendors/${req.vendor.id}/${fileName}`;
      const uploadUrl = `${supaUrl}/storage/v1/object/${encodeURIComponent(publicPhotoBucket)}/${objectPath}`;
      const supaRes = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${supaServiceKey}`,
          apikey: supaServiceKey,
          "Content-Type": mime,
          "x-upsert": "false",
        },
        body: buffer,
      });
      if (!supaRes.ok) {
        const errText = await supaRes.text().catch(() => "");
        throw new Error(`Public vehicle photo upload failed (HTTP ${supaRes.status}): ${errText.slice(0, 140)}`);
      }
      const publicUrl = `${supaUrl}/storage/v1/object/public/${encodeURIComponent(publicPhotoBucket)}/${objectPath}`;
      return res.status(201).json({
        success: true,
        url: publicUrl,
        mime,
        size: buffer.length,
      });
    }

    if (IS_VERCEL || process.env.NODE_ENV === "production") {
      return res.status(503).json({
        error: "Public vehicle photo storage (VENDOR_PHOTOS_STORAGE_BUCKET) must be configured in serverless production.",
      });
    }

    const vendorFolder = path.join(UPLOADS_DIR, "vendors", String(req.vendor.id));
    fs.mkdirSync(vendorFolder, { recursive: true });
    fs.writeFileSync(path.join(vendorFolder, fileName), buffer);

    res.status(201).json({
      success: true,
      url: `/uploads/vendors/${req.vendor.id}/${fileName}`,
      mime,
      size: buffer.length,
    });
  } catch (err) {
    console.error("[POST /api/vendor/uploads]", err.message);
    res.status(503).json({ error: "Unable to process vehicle photo upload." });
  }
});

// POST /api/vendor/vehicles/:vehicleId/documents (Approved vendor PRIVATE encrypted RC/Insurance/Permit-PUC upload)
app.post("/api/vendor/vehicles/:vehicleId/documents", noStoreMiddleware, requireApprovedVendor, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const vehicleId = String(req.params.vehicleId || "").trim();
    const docType = normalizeVendorDocumentType(req.body?.document_type);
    if (!docType) {
      return res.status(400).json({ error: "Invalid document_type. Allowed: rc, insurance, permit (or puc)." });
    }

    // Verify authenticated vendor owns this vehicle
    const vehRes = await pool.query(
      `SELECT id FROM vehicles WHERE id::text = $1 AND vendor_id = $2 LIMIT 1`,
      [vehicleId, req.vendor.id]
    );
    if (vehRes.rows.length === 0) {
      return res.status(404).json({ error: "Vehicle not found in your vendor account." });
    }
    const ownedVehicleId = vehRes.rows[0].id;

    const validated = parseAndValidateVendorDocument(req.body?.dataUrl);
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }

    const stored = await storeEncryptedVendorDocument({
      vendorId: req.vendor.id,
      plaintextBuffer: validated.buffer,
    });

    const upsertRes = await pool.query(
      `INSERT INTO vendor_vehicle_documents (
         vehicle_id, vendor_id, document_type, storage_backend, storage_key,
         mime_type, file_size_bytes, sha256_checksum, is_encrypted, uploaded_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (vehicle_id, document_type)
       DO UPDATE SET
         storage_backend = EXCLUDED.storage_backend,
         storage_key = EXCLUDED.storage_key,
         mime_type = EXCLUDED.mime_type,
         file_size_bytes = EXCLUDED.file_size_bytes,
         sha256_checksum = EXCLUDED.sha256_checksum,
         is_encrypted = EXCLUDED.is_encrypted,
         uploaded_by = EXCLUDED.uploaded_by,
         uploaded_at = NOW(),
         updated_at = NOW()
       RETURNING id, vehicle_id, document_type, mime_type, file_size_bytes, uploaded_at, updated_at`,
      [
        ownedVehicleId,
        req.vendor.id,
        docType,
        stored.storageBackend,
        stored.storageKey,
        validated.mimeType,
        validated.fileSizeBytes,
        validated.sha256Checksum,
        stored.isEncrypted,
        req.authUser.id,
      ]
    );

    return res.status(201).json({
      success: true,
      document: sanitizeVendorDocForClient(upsertRes.rows[0]),
    });
  } catch (err) {
    console.error("[POST /api/vendor/vehicles/:vehicleId/documents]", err.message);
    res.status(503).json({ error: "Unable to securely store vendor document right now." });
  }
});

// GET /api/vendor/vehicles/:vehicleId/documents (Vendor lists metadata ONLY for their own vehicle's private docs)
app.get("/api/vendor/vehicles/:vehicleId/documents", noStoreMiddleware, requireVendorRecord, async (req, res) => {
  try {
    if (!pool) return res.json({ documents: [] });
    const vehicleId = String(req.params.vehicleId || "").trim();
    const vehRes = await pool.query(
      `SELECT id FROM vehicles WHERE id::text = $1 AND vendor_id = $2 LIMIT 1`,
      [vehicleId, req.vendor.id]
    );
    if (vehRes.rows.length === 0) {
      return res.status(404).json({ error: "Vehicle not found in your vendor account." });
    }
    const docsRes = await pool.query(
      `SELECT id, vehicle_id, document_type, mime_type, file_size_bytes, uploaded_at, updated_at
       FROM vendor_vehicle_documents
       WHERE vehicle_id = $1 AND vendor_id = $2
       ORDER BY document_type ASC`,
      [vehRes.rows[0].id, req.vendor.id]
    );
    res.json({ documents: docsRes.rows.map(sanitizeVendorDocForClient) });
  } catch (err) {
    console.error("[GET /api/vendor/vehicles/:vehicleId/documents]", err.message);
    res.status(503).json({ error: "Unable to load vendor documents." });
  }
});

// GET /api/vendor/documents/:documentId/view (Vendor decrypts ONLY their own compliance document)
app.get("/api/vendor/documents/:documentId/view", noStoreMiddleware, requireVendorRecord, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const documentId = String(req.params.documentId || "").trim();
    const docRes = await pool.query(
      `SELECT id, vehicle_id, vendor_id, document_type, storage_backend, storage_key, mime_type, is_encrypted
       FROM vendor_vehicle_documents
       WHERE id::text = $1 AND vendor_id = $2
       LIMIT 1`,
      [documentId, req.vendor.id]
    );
    if (docRes.rows.length === 0) {
      return res.status(404).json({ error: "Vendor document not found." });
    }
    const doc = docRes.rows[0];
    const plaintextBuffer = await readDecryptedVendorDocument({
      storageBackend: doc.storage_backend,
      storageKey: doc.storage_key,
      isEncrypted: Boolean(doc.is_encrypted),
    });
    res.setHeader("Content-Type", doc.mime_type || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="vendor-${doc.document_type}"`);
    setNoStoreHeaders(res);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(plaintextBuffer);
  } catch (err) {
    console.error("[GET /api/vendor/documents/:documentId/view]", err.message);
    res.status(503).json({ error: "Unable to retrieve private vendor document." });
  }
});

// GET /api/admin/vehicles/:vehicleId/documents (Admin-only metadata list for any vendor vehicle's private docs)
app.get("/api/admin/vehicles/:vehicleId/documents", noStoreMiddleware, requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.json({ documents: [] });
    const vehicleId = String(req.params.vehicleId || "").trim();
    const docsRes = await pool.query(
      `SELECT id, vehicle_id, document_type, mime_type, file_size_bytes, uploaded_at, updated_at
       FROM vendor_vehicle_documents
       WHERE vehicle_id::text = $1
       ORDER BY document_type ASC`,
      [vehicleId]
    );
    res.json({ documents: docsRes.rows.map(sanitizeVendorDocForClient) });
  } catch (err) {
    console.error("[GET /api/admin/vehicles/:vehicleId/documents]", err.message);
    res.status(503).json({ error: "Unable to load vehicle compliance documents." });
  }
});

// GET /api/admin/vendor-documents/:documentId/view (Admin-only decrypted private vendor document viewer with audit log)
app.get("/api/admin/vendor-documents/:documentId/view", noStoreMiddleware, requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const documentId = String(req.params.documentId || "").trim();
    const docRes = await pool.query(
      `SELECT id, vehicle_id, vendor_id, document_type, storage_backend, storage_key, mime_type, is_encrypted
       FROM vendor_vehicle_documents
       WHERE id::text = $1
       LIMIT 1`,
      [documentId]
    );
    if (docRes.rows.length === 0) {
      return res.status(404).json({ error: "Vendor document not found." });
    }
    const doc = docRes.rows[0];
    const plaintextBuffer = await readDecryptedVendorDocument({
      storageBackend: doc.storage_backend,
      storageKey: doc.storage_key,
      isEncrypted: Boolean(doc.is_encrypted),
    });

    console.info(
      `[AUDIT][admin_vendor_doc_view] admin=${req.adminUser.id} doc=${doc.id} vehicle=${doc.vehicle_id} type=${doc.document_type}`
    );

    res.setHeader("Content-Type", doc.mime_type || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="vendor-${doc.document_type}"`);
    setNoStoreHeaders(res);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(plaintextBuffer);
  } catch (err) {
    console.error("[GET /api/admin/vendor-documents/:documentId/view]", err.message);
    res.status(503).json({ error: "Unable to retrieve private vendor document." });
  }
});

// GET /api/vendor/vehicles (Strictly returns only the authenticated vendor's vehicles)
app.get("/api/vendor/vehicles", requireVendorRecord, async (req, res) => {
  try {
    if (!pool) return res.json({ vehicles: [] });
    const result = await pool.query(
      `SELECT v.*,
              COUNT(b.id) FILTER (WHERE b.status <> 'cancelled')::int AS total_bookings,
              COALESCE(SUM(CASE WHEN b.status <> 'cancelled' THEN COALESCE(b.total_rental_payable, b.estimated_rental) ELSE 0 END), 0)::numeric AS gross_revenue
       FROM vehicles v
       LEFT JOIN bookings b ON (b.vehicle_id = v.id OR b.vehicle_slug = v.slug)
       WHERE v.vendor_id = $1
       GROUP BY v.id
       ORDER BY v.created_at DESC`,
      [req.vendor.id]
    );
    res.json({ vehicles: result.rows });
  } catch (err) {
    console.error("[GET /api/vendor/vehicles]", err.message);
    res.status(503).json({ error: "Unable to load your vehicles." });
  }
});

// POST /api/vendor/vehicles (Approved vendor submits vehicle — strictly pending & unpublished until Admin approves)
app.post("/api/vendor/vehicles", requireApprovedVendor, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const b = req.body || {};
    const name = String(b.name || "").trim();
    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({ error: "Vehicle name is required (2–100 characters)." });
    }
    const hasDailyPrice =
      b.daily_price !== undefined && b.daily_price !== null && String(b.daily_price).trim() !== "";
    const dailyPrice = hasDailyPrice ? Number(b.daily_price) : 4500;
    if (!Number.isFinite(dailyPrice) || dailyPrice < 500 || dailyPrice > 250000) {
      return res.status(400).json({ error: "Daily rental price must be between ₹500 and ₹2,50,000." });
    }
    const seats = Number(b.seats) || 5;
    if (![4, 5, 6, 7].includes(seats)) {
      return res.status(400).json({ error: "Seats must be 4, 5, 6, or 7." });
    }
    const year = Number(b.year) || new Date().getFullYear();
    if (!Number.isFinite(year) || year < 2010 || year > new Date().getFullYear() + 1) {
      return res.status(400).json({ error: "Please enter a valid manufacturing year." });
    }

    const baseSlug = String(name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const slug = `${baseSlug || "vendor-car"}-${crypto.randomUUID().slice(0, 6)}`;

    const imagePrimary = validateSafeUrlOrUpload(b.image_primary) || "/images/vehicles/mahindra-scorpio-n/primary.jpg";
    const imageRear = validateSafeUrlOrUpload(b.image_rear);
    const imageSide = validateSafeUrlOrUpload(b.image_side);
    const imageInterior = validateSafeUrlOrUpload(b.image_interior);
    const rcDoc = validateSafeUrlOrUpload(b.rc_document_url);
    const insuranceDoc = validateSafeUrlOrUpload(b.insurance_document_url);
    const permitDoc = validateSafeUrlOrUpload(b.permit_document_url);
    const regNo = b.registration_number ? String(b.registration_number).trim().toUpperCase().slice(0, 30) : null;

    // Server-enforced ownership, approval_status='pending', and is_published=FALSE
    const result = await pool.query(
      `INSERT INTO vehicles (
         slug, name, variant, year, category, body_type, fuel, transmission, seats,
         daily_price, km_per_day, extra_km_rate, security_deposit, deposit_note,
         engine, mileage, image_primary, image_rear, image_side, image_interior,
         registration_number, rc_document_url, insurance_document_url, permit_document_url,
         is_available, is_published, is_featured, vendor_id, ownership_type, approval_status, submitted_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,
         $10,$11,$12,$13,$14,
         $15,$16,$17,$18,$19,$20,
         $21,$22,$23,$24,
         TRUE, FALSE, FALSE, $25, 'vendor', 'pending', NOW()
       ) RETURNING *`,
      [
        slug,
        name,
        String(b.variant || "Standard").trim().slice(0, 80),
        year,
        String(b.category || "SUV & Family").trim().slice(0, 50),
        String(b.body_type || "SUV").trim().slice(0, 40),
        String(b.fuel || "Diesel").trim().slice(0, 30),
        String(b.transmission || "Automatic").trim().slice(0, 30),
        seats,
        dailyPrice,
        Math.max(50, Number(b.km_per_day) || 220),
        Math.max(0, Number(b.extra_km_rate) || 20),
        b.security_deposit !== undefined && b.security_deposit !== null && b.security_deposit !== ""
          ? Number(b.security_deposit)
          : null,
        String(b.deposit_note || "To be discussed manually").trim().slice(0, 200),
        String(b.engine || "2.0L Engine").trim().slice(0, 80),
        String(b.mileage || "15 km/l").trim().slice(0, 40),
        imagePrimary,
        imageRear,
        imageSide,
        imageInterior,
        regNo,
        rcDoc,
        insuranceDoc,
        permitDoc,
        req.vendor.id,
      ]
    );

    res.status(201).json({
      success: true,
      vehicle: result.rows[0],
      message: "Vehicle submitted for Admin approval. It will remain hidden from public listings until approved.",
    });
  } catch (err) {
    console.error("[POST /api/vendor/vehicles]", err.message);
    res.status(503).json({ error: "Unable to submit vehicle right now." });
  }
});

// PUT /api/vendor/vehicles/:slug (Approved vendor edits or resubmits ONLY their own vehicle)
app.put("/api/vendor/vehicles/:slug", requireApprovedVendor, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const slug = String(req.params.slug || "").trim();
    const existingRes = await pool.query(
      `SELECT * FROM vehicles WHERE slug = $1 AND vendor_id = $2 LIMIT 1`,
      [slug, req.vendor.id]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: "Vehicle not found in your vendor fleet." });
    }
    const existing = existingRes.rows[0];
    const b = req.body || {};

    // Determine if this is an availability-only toggle vs. spec/pricing edit or resubmission
    const editableSpecKeys = [
      "name",
      "variant",
      "year",
      "category",
      "body_type",
      "fuel",
      "transmission",
      "seats",
      "daily_price",
      "km_per_day",
      "extra_km_rate",
      "security_deposit",
      "deposit_note",
      "engine",
      "mileage",
      "image_primary",
      "image_rear",
      "image_side",
      "image_interior",
      "registration_number",
      "rc_document_url",
      "insurance_document_url",
      "permit_document_url",
    ];
    const hasSpecChanges = editableSpecKeys.some((k) => b[k] !== undefined);

    if (b.daily_price !== undefined) {
      const p = Number(b.daily_price);
      if (!Number.isFinite(p) || p < 500 || p > 250000) {
        return res.status(400).json({ error: "Daily rental price must be between ₹500 and ₹2,50,000." });
      }
    }
    if (b.seats !== undefined && ![4, 5, 6, 7].includes(Number(b.seats))) {
      return res.status(400).json({ error: "Seats must be 4, 5, 6, or 7." });
    }

    // Security: Vendors can NEVER self-approve or self-publish.
    // Resubmitting a rejected car or changing core specs/price returns it to pending review & unpublishes it.
    let nextApprovalStatus = existing.approval_status;
    let nextIsPublished = existing.is_published;
    let nextResubmissions = Number(existing.resubmission_count || 0);
    let nextApprovalNotes = existing.approval_notes;

    if (existing.approval_status === "rejected" && (hasSpecChanges || b.resubmit === true)) {
      nextApprovalStatus = "pending";
      nextIsPublished = false;
      nextResubmissions += 1;
      nextApprovalNotes = null;
    } else if (existing.approval_status === "approved" && hasSpecChanges) {
      nextApprovalStatus = "pending";
      nextIsPublished = false;
      nextResubmissions += 1;
    } else if (existing.approval_status !== "approved") {
      nextIsPublished = false;
    }

    const updated = await pool.query(
      `UPDATE vehicles SET
         name = COALESCE($3, name),
         variant = COALESCE($4, variant),
         year = COALESCE($5, year),
         category = COALESCE($6, category),
         body_type = COALESCE($7, body_type),
         fuel = COALESCE($8, fuel),
         transmission = COALESCE($9, transmission),
         seats = COALESCE($10, seats),
         daily_price = COALESCE($11, daily_price),
         km_per_day = COALESCE($12, km_per_day),
         extra_km_rate = COALESCE($13, extra_km_rate),
         deposit_note = COALESCE($14, deposit_note),
         engine = COALESCE($15, engine),
         mileage = COALESCE($16, mileage),
         image_primary = COALESCE($17, image_primary),
         image_rear = COALESCE($18, image_rear),
         image_side = COALESCE($19, image_side),
         image_interior = COALESCE($20, image_interior),
         registration_number = COALESCE($21, registration_number),
         rc_document_url = COALESCE($22, rc_document_url),
         insurance_document_url = COALESCE($23, insurance_document_url),
         permit_document_url = COALESCE($24, permit_document_url),
         is_available = COALESCE($25, is_available),
         approval_status = $26,
         is_published = $27,
         resubmission_count = $28,
         approval_notes = $29,
         updated_at = NOW()
       WHERE id = $1 AND vendor_id = $2
       RETURNING *`,
      [
        existing.id,
        req.vendor.id,
        b.name !== undefined ? String(b.name).trim().slice(0, 100) : null,
        b.variant !== undefined ? String(b.variant).trim().slice(0, 80) : null,
        b.year !== undefined ? Number(b.year) : null,
        b.category !== undefined ? String(b.category).trim().slice(0, 50) : null,
        b.body_type !== undefined ? String(b.body_type).trim().slice(0, 40) : null,
        b.fuel !== undefined ? String(b.fuel).trim().slice(0, 30) : null,
        b.transmission !== undefined ? String(b.transmission).trim().slice(0, 30) : null,
        b.seats !== undefined ? Number(b.seats) : null,
        b.daily_price !== undefined ? Number(b.daily_price) : null,
        b.km_per_day !== undefined ? Math.max(50, Number(b.km_per_day)) : null,
        b.extra_km_rate !== undefined ? Math.max(0, Number(b.extra_km_rate)) : null,
        b.deposit_note !== undefined ? String(b.deposit_note).trim().slice(0, 200) : null,
        b.engine !== undefined ? String(b.engine).trim().slice(0, 80) : null,
        b.mileage !== undefined ? String(b.mileage).trim().slice(0, 40) : null,
        b.image_primary !== undefined ? validateSafeUrlOrUpload(b.image_primary) : null,
        b.image_rear !== undefined ? validateSafeUrlOrUpload(b.image_rear) : null,
        b.image_side !== undefined ? validateSafeUrlOrUpload(b.image_side) : null,
        b.image_interior !== undefined ? validateSafeUrlOrUpload(b.image_interior) : null,
        b.registration_number !== undefined ? String(b.registration_number).trim().toUpperCase().slice(0, 30) : null,
        b.rc_document_url !== undefined ? validateSafeUrlOrUpload(b.rc_document_url) : null,
        b.insurance_document_url !== undefined ? validateSafeUrlOrUpload(b.insurance_document_url) : null,
        b.permit_document_url !== undefined ? validateSafeUrlOrUpload(b.permit_document_url) : null,
        b.is_available !== undefined ? Boolean(b.is_available) : null,
        nextApprovalStatus,
        nextIsPublished,
        nextResubmissions,
        nextApprovalNotes,
      ]
    );

    res.json({
      success: true,
      vehicle: updated.rows[0],
      requiresReview: nextApprovalStatus === "pending",
    });
  } catch (err) {
    console.error("[PUT /api/vendor/vehicles/:slug]", err.message);
    res.status(503).json({ error: "Unable to update vehicle." });
  }
});

// GET /api/vendor/bookings (Strictly read-only, scoped to vendor's vehicles, customer PII minimized)
app.get("/api/vendor/bookings", requireVendorRecord, async (req, res) => {
  try {
    if (!pool) return res.json({ bookings: [] });
    const commissionRate = Number(req.vendor.commission_rate_percent ?? 20);
    const result = await pool.query(
      `SELECT
         b.id,
         b.booking_reference,
         b.customer_name,
         b.vehicle_name,
         b.vehicle_slug,
         v.registration_number,
         b.pickup_location,
         b.drop_location,
         b.pickup_date,
         b.return_date,
         b.pickup_time,
         b.return_time,
         b.rental_days,
         b.included_km,
         COALESCE(b.total_rental_payable, b.estimated_rental)::numeric AS total_rental_payable,
         b.total_paid,
         b.total_refunded,
         GREATEST(0, b.total_paid - b.total_refunded)::numeric AS net_paid,
         CASE WHEN b.status = 'cancelled' THEN 0 ELSE GREATEST(0, COALESCE(b.total_rental_payable, b.estimated_rental) - b.total_paid + b.total_refunded) END::numeric AS balance_due,
         b.status,
         b.payment_status,
         b.created_at
       FROM bookings b
       INNER JOIN vehicles v ON b.vehicle_id = v.id
       WHERE v.vendor_id = $1
       ORDER BY b.created_at DESC`,
      [req.vendor.id]
    );

    const sanitized = result.rows.map((row) => {
      const gross = Number(row.total_rental_payable || 0);
      const totalPaid = Number(row.total_paid || 0);
      const totalRefunded = Number(row.total_refunded || 0);
      const netPaid = Math.max(0, Math.round((totalPaid - totalRefunded) * 100) / 100);
      const balanceDue =
        row.status === "cancelled"
          ? 0
          : Math.max(0, Math.round((gross - totalPaid + totalRefunded) * 100) / 100);
      const commission = Math.round(((gross * commissionRate) / 100) * 100) / 100;
      const vendorNet = Math.max(0, Math.round((gross - commission) * 100) / 100);
      return {
        id: row.id,
        booking_reference: row.booking_reference,
        guest_label: maskCustomerNameForVendor(row.customer_name),
        vehicle_name: row.vehicle_name,
        vehicle_slug: row.vehicle_slug,
        registration_number: row.registration_number || "—",
        pickup_location: row.pickup_location,
        drop_location: row.drop_location,
        pickup_date: row.pickup_date,
        return_date: row.return_date,
        pickup_time: row.pickup_time,
        return_time: row.return_time,
        rental_days: row.rental_days,
        included_km: row.included_km,
        total_rental_payable: gross,
        total_paid: totalPaid,
        total_refunded: totalRefunded,
        net_paid: netPaid,
        balance_due: balanceDue,
        platform_commission: row.status === "cancelled" ? 0 : commission,
        vendor_net_amount: row.status === "cancelled" ? 0 : vendorNet,
        status: row.status,
        payment_status: row.payment_status,
        created_at: row.created_at,
      };
    });

    res.json({ bookings: sanitized, commissionRatePercent: commissionRate });
  } catch (err) {
    console.error("[GET /api/vendor/bookings]", err.message);
    res.status(503).json({ error: "Unable to load vendor bookings." });
  }
});

// GET /api/vendor/earnings (Real database-derived earnings, commission & payout ledger — zero fake figures)
app.get("/api/vendor/earnings", requireVendorRecord, async (req, res) => {
  try {
    const commissionRate = Number(req.vendor.commission_rate_percent ?? 20);
    const vendorSharePercent = Math.max(0, 100 - commissionRate);
    if (!pool) {
      return res.json({
        commissionRatePercent: commissionRate,
        vendorSharePercent,
        grossRentalRevenue: 0,
        totalPaymentsRecorded: 0,
        totalRefundsRecorded: 0,
        netPaymentsReceived: 0,
        outstandingCustomerBalance: 0,
        realizedRevenue: 0,
        platformCommission: 0,
        netVendorEarnings: 0,
        realizedNetEarnings: 0,
        totalPaidOut: 0,
        pendingPayoutBalance: 0,
        completedTrips: 0,
        activeTrips: 0,
        perVehicle: [],
        payouts: [],
      });
    }

    const [aggRes, perVehicleRes, payoutsRes] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE b.status = 'completed')::int AS completed_trips,
           COUNT(*) FILTER (WHERE b.status IN ('confirmed', 'active'))::int AS active_trips,
           COALESCE(SUM(CASE WHEN b.status <> 'cancelled' THEN COALESCE(b.total_rental_payable, b.estimated_rental) ELSE 0 END), 0)::numeric AS gross_revenue,
           COALESCE(SUM(b.total_paid), 0)::numeric AS total_payments_recorded,
           COALESCE(SUM(b.total_refunded), 0)::numeric AS total_refunds_recorded,
           COALESCE(SUM(GREATEST(0, b.total_paid - b.total_refunded)), 0)::numeric AS net_payments_received,
           COALESCE(SUM(CASE WHEN b.status <> 'cancelled' THEN GREATEST(0, COALESCE(b.total_rental_payable, b.estimated_rental) - b.total_paid + b.total_refunded) ELSE 0 END), 0)::numeric AS outstanding_customer_balance
         FROM bookings b
         INNER JOIN vehicles v ON b.vehicle_id = v.id
         WHERE v.vendor_id = $1`,
        [req.vendor.id]
      ),
      pool.query(
        `SELECT
           v.id,
           v.slug,
           v.name,
           v.registration_number,
           v.approval_status,
           v.is_published,
           COUNT(b.id) FILTER (WHERE b.status <> 'cancelled')::int AS trips,
           COALESCE(SUM(CASE WHEN b.status <> 'cancelled' THEN COALESCE(b.total_rental_payable, b.estimated_rental) ELSE 0 END), 0)::numeric AS gross_revenue,
           COALESCE(SUM(GREATEST(0, COALESCE(b.total_paid, 0) - COALESCE(b.total_refunded, 0))), 0)::numeric AS net_payments_received
         FROM vehicles v
         LEFT JOIN bookings b ON b.vehicle_id = v.id
         WHERE v.vendor_id = $1
         GROUP BY v.id
         ORDER BY gross_revenue DESC, v.created_at DESC`,
        [req.vendor.id]
      ),
      pool.query(
        `SELECT * FROM vendor_payouts WHERE vendor_id = $1 ORDER BY created_at DESC`,
        [req.vendor.id]
      ),
    ]);

    const agg = aggRes.rows[0] || {};
    const grossRentalRevenue = Math.round(Number(agg.gross_revenue || 0) * 100) / 100;
    const totalPaymentsRecorded = Math.round(Number(agg.total_payments_recorded || 0) * 100) / 100;
    const totalRefundsRecorded = Math.round(Number(agg.total_refunds_recorded || 0) * 100) / 100;
    const netPaymentsReceived = Math.round(Number(agg.net_payments_received || 0) * 100) / 100;
    const outstandingCustomerBalance = Math.round(Number(agg.outstanding_customer_balance || 0) * 100) / 100;

    // Commission & vendor payout metrics remain separate from customer payment ledger totals
    const platformCommission = Math.round(((grossRentalRevenue * commissionRate) / 100) * 100) / 100;
    const netVendorEarnings = Math.max(0, Math.round((grossRentalRevenue - platformCommission) * 100) / 100);
    const realizedNetEarnings = Math.max(
      0,
      Math.round((netPaymentsReceived - (netPaymentsReceived * commissionRate) / 100) * 100) / 100
    );

    const totalPaidOut =
      Math.round(
        payoutsRes.rows
          .filter((p) => p.status === "paid")
          .reduce((sum, p) => sum + Number(p.amount || 0), 0) * 100
      ) / 100;
    const pendingPayoutBalance = Math.max(0, Math.round((realizedNetEarnings - totalPaidOut) * 100) / 100);

    const perVehicle = perVehicleRes.rows.map((v) => {
      const gross = Math.round(Number(v.gross_revenue || 0) * 100) / 100;
      const net = Math.max(0, Math.round((gross - (gross * commissionRate) / 100) * 100) / 100);
      const collected = Math.round(Number(v.net_payments_received || 0) * 100) / 100;
      return {
        id: v.id,
        slug: v.slug,
        name: v.name,
        registration_number: v.registration_number || "—",
        approval_status: v.approval_status,
        is_published: v.is_published,
        trips: v.trips || 0,
        gross_revenue: gross,
        net_payments_received: collected,
        net_earnings: net,
      };
    });

    res.json({
      commissionRatePercent: commissionRate,
      vendorSharePercent,
      grossRentalRevenue,
      totalPaymentsRecorded,
      totalRefundsRecorded,
      netPaymentsReceived,
      outstandingCustomerBalance,
      realizedRevenue: netPaymentsReceived,
      platformCommission,
      netVendorEarnings,
      realizedNetEarnings,
      totalPaidOut,
      pendingPayoutBalance,
      completedTrips: agg.completed_trips || 0,
      activeTrips: agg.active_trips || 0,
      perVehicle,
      payouts: payoutsRes.rows,
    });
  } catch (err) {
    console.error("[GET /api/vendor/earnings]", err.message);
    res.status(503).json({ error: "Unable to calculate vendor earnings." });
  }
});

// PUT /api/admin/pricing-config (Admin-only business pricing & booking policy settings)
app.put("/api/admin/pricing-config", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const taxLabel = String(b.tax_label ?? "GST").trim().slice(0, 50) || "GST";
    const taxRate = Number(b.tax_rate_percent ?? 0);
    const airportFee = Number(b.airport_pickup_fee ?? 0);
    const outstationFee = Number(b.outstation_drop_fee ?? 0);
    const graceHours = Math.round(Number(b.grace_period_hours ?? 2));
    const bufferHours = Math.round(Number(b.buffer_hours_between_bookings ?? 2));
    const minHours = Math.round(Number(b.min_booking_hours ?? 4));
    const maxDays = Math.round(Number(b.max_booking_days ?? 90));

    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      return res.status(400).json({ error: "Tax rate must be between 0 and 100%." });
    }
    if (!Number.isFinite(airportFee) || airportFee < 0 || !Number.isFinite(outstationFee) || outstationFee < 0) {
      return res.status(400).json({ error: "Fees must be 0 or greater." });
    }
    if (!Number.isFinite(graceHours) || graceHours < 0 || graceHours > 12) {
      return res.status(400).json({ error: "Grace period must be between 0 and 12 hours." });
    }
    if (!Number.isFinite(bufferHours) || bufferHours < 0 || bufferHours > 24) {
      return res.status(400).json({ error: "Turnaround buffer must be between 0 and 24 hours." });
    }
    if (!Number.isFinite(minHours) || minHours < 1 || !Number.isFinite(maxDays) || maxDays < 1) {
      return res.status(400).json({ error: "Booking duration limits must be at least 1." });
    }

    if (pool) {
      const result = await pool.query(
        `INSERT INTO pricing_config (
           id, tax_label, tax_rate_percent, airport_pickup_fee, outstation_drop_fee,
           grace_period_hours, buffer_hours_between_bookings, min_booking_hours, max_booking_days, updated_at
         ) VALUES ('default', $1, $2, $3, $4, $5, $6, $7, $8, NOW())
         ON CONFLICT (id) DO UPDATE SET
           tax_label = EXCLUDED.tax_label,
           tax_rate_percent = EXCLUDED.tax_rate_percent,
           airport_pickup_fee = EXCLUDED.airport_pickup_fee,
           outstation_drop_fee = EXCLUDED.outstation_drop_fee,
           grace_period_hours = EXCLUDED.grace_period_hours,
           buffer_hours_between_bookings = EXCLUDED.buffer_hours_between_bookings,
           min_booking_hours = EXCLUDED.min_booking_hours,
           max_booking_days = EXCLUDED.max_booking_days,
           updated_at = NOW()
         RETURNING *`,
        [taxLabel, taxRate, airportFee, outstationFee, graceHours, bufferHours, minHours, maxDays]
      );
      return res.json({ success: true, config: result.rows[0] });
    }
    res.status(503).json({ error: "Database connection required to persist pricing configuration." });
  } catch (err) {
    console.error("[PUT /api/admin/pricing-config]", err.message);
    res.status(503).json({ error: "Unable to save pricing settings." });
  }
});

// GET /api/stats (Admin-only real database-backed statistics — zero fabricated numbers)
app.get("/api/stats", requireAdmin, async (req, res) => {
  try {
    if (pool) {
      const [bookingsRes, vehiclesRes, customersRes, vendorsRes] = await Promise.all([
        pool.query(
          `SELECT
             COUNT(*)::int AS total_bookings,
             COUNT(*) FILTER (WHERE status IN ('enquiry', 'pending'))::int AS pending_bookings,
             COUNT(*) FILTER (WHERE status IN ('confirmed', 'active'))::int AS confirmed_bookings,
             COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_bookings,
             COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_bookings,
             COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN COALESCE(total_rental_payable, estimated_rental) ELSE 0 END), 0)::numeric AS total_revenue,
             COALESCE(SUM(total_paid), 0)::numeric AS total_payments_recorded,
             COALESCE(SUM(total_refunded), 0)::numeric AS total_refunds_recorded,
             COALESCE(SUM(GREATEST(0, total_paid - total_refunded)), 0)::numeric AS net_payments_received,
             COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN GREATEST(0, COALESCE(total_rental_payable, estimated_rental) - total_paid + total_refunded) ELSE 0 END), 0)::numeric AS outstanding_balance
           FROM bookings`
        ),
        pool.query(
          `SELECT
             COUNT(*)::int AS total_vehicles,
             COUNT(*) FILTER (WHERE is_available = TRUE AND is_published = TRUE AND approval_status = 'approved')::int AS available_vehicles,
             COUNT(*) FILTER (WHERE is_available = FALSE OR is_published = FALSE)::int AS unavailable_vehicles,
             COUNT(*) FILTER (WHERE approval_status = 'pending')::int AS pending_vehicles
           FROM vehicles`
        ),
        pool.query("SELECT COUNT(*)::int AS count FROM customers"),
        pool.query(
          `SELECT
             COUNT(*)::int AS total_vendors,
             COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_vendors,
             COUNT(*) FILTER (WHERE status = 'approved')::int AS approved_vendors
           FROM vendors`
        ),
      ]);

      const b = bookingsRes.rows[0] || {};
      const v = vehiclesRes.rows[0] || {};
      const vn = vendorsRes.rows[0] || {};

      const totalRevenue = Math.round(Number(b.total_revenue || 0) * 100) / 100;
      const totalPaymentsRecorded = Math.round(Number(b.total_payments_recorded || 0) * 100) / 100;
      const totalRefundsRecorded = Math.round(Number(b.total_refunds_recorded || 0) * 100) / 100;
      const netPaymentsReceived = Math.round(Number(b.net_payments_received || 0) * 100) / 100;
      const outstandingBalance = Math.round(Number(b.outstanding_balance || 0) * 100) / 100;

      return res.json({
        totalBookings: b.total_bookings || 0,
        pendingBookings: b.pending_bookings || 0,
        confirmedBookings: b.confirmed_bookings || 0,
        completedBookings: b.completed_bookings || 0,
        cancelledBookings: b.cancelled_bookings || 0,
        totalRevenue,
        totalPaymentsRecorded,
        totalRefundsRecorded,
        netPaymentsReceived,
        outstandingBalance,
        paidRevenue: netPaymentsReceived,
        pendingRevenue: outstandingBalance,
        totalVehicles: v.total_vehicles || 0,
        activeFleet: v.available_vehicles || 0,
        availableVehicles: v.available_vehicles || 0,
        unavailableVehicles: v.unavailable_vehicles || 0,
        pendingVehicles: v.pending_vehicles || 0,
        totalCustomers: customersRes.rows[0]?.count || 0,
        totalVendors: vn.total_vendors || 0,
        pendingVendors: vn.pending_vendors || 0,
        approvedVendors: vn.approved_vendors || 0,
      });
    }

    const validBookings = fallbackBookings.filter((b) => b.status !== "cancelled");
    const totalRevenue =
      Math.round(
        validBookings.reduce((sum, b) => sum + (Number(b.total_rental_payable ?? b.estimated_rental) || 0), 0) * 100
      ) / 100;
    const totalPaymentsRecorded =
      Math.round(fallbackBookings.reduce((sum, b) => sum + Number(b.total_paid || 0), 0) * 100) / 100;
    const totalRefundsRecorded =
      Math.round(fallbackBookings.reduce((sum, b) => sum + Number(b.total_refunded || 0), 0) * 100) / 100;
    const netPaymentsReceived =
      Math.round(
        fallbackBookings.reduce(
          (sum, b) => sum + Math.max(0, Number(b.total_paid || 0) - Number(b.total_refunded || 0)),
          0
        ) * 100
      ) / 100;
    const outstandingBalance =
      Math.round(
        validBookings.reduce((sum, b) => {
          const payable = Number(b.total_rental_payable ?? b.estimated_rental ?? 0);
          return sum + Math.max(0, payable - Number(b.total_paid || 0) + Number(b.total_refunded || 0));
        }, 0) * 100
      ) / 100;

    res.json({
      totalBookings: fallbackBookings.length,
      pendingBookings: fallbackBookings.filter((b) => ["enquiry", "pending"].includes(b.status)).length,
      confirmedBookings: fallbackBookings.filter((b) => ["confirmed", "active"].includes(b.status)).length,
      completedBookings: fallbackBookings.filter((b) => b.status === "completed").length,
      cancelledBookings: fallbackBookings.filter((b) => b.status === "cancelled").length,
      totalRevenue,
      totalPaymentsRecorded,
      totalRefundsRecorded,
      netPaymentsReceived,
      outstandingBalance,
      paidRevenue: netPaymentsReceived,
      pendingRevenue: outstandingBalance,
      totalVehicles: fallbackVehicles.length,
      activeFleet: fallbackVehicles.filter((v) => v.is_available).length,
      availableVehicles: fallbackVehicles.filter((v) => v.is_available).length,
      unavailableVehicles: fallbackVehicles.filter((v) => !v.is_available).length,
      pendingVehicles: 0,
      totalCustomers: fallbackCustomers.length,
      totalVendors: 0,
      pendingVendors: 0,
      approvedVendors: 0,
    });
  } catch (err) {
    console.error("[GET /api/stats]", err.message);
    res.status(503).json({ error: "Unable to load dashboard statistics." });
  }
});

// GET /api/offers (Returns only verified, currently active promotional offers; never fabricates campaigns)
app.get("/api/offers", (_req, res) => {
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  const now = new Date();
  const offers = getActivePromotionalOffers([], { now });
  res.json({
    offers,
    rewardsProgrammeStatus: "coming_soon",
    evaluatedAt: now.toISOString(),
  });
});

// GET /api/services
app.get("/api/services", (req, res) => {
  res.json({
    services: [
      { number: "01", title: "Self-drive", description: "The keys are yours. Choose your pace, playlist and route." },
      { number: "02", title: "Chauffeur-driven", description: "Professional chauffeur service across Lucknow and UP." },
      { number: "03", title: "Wedding journeys", description: "Luxury bridal cars and premium convoy vehicles." },
      { number: "04", title: "Airport transfers", description: "VIP curbside pickup at Amausi Lucknow Airport." },
      { number: "05", title: "Corporate mobility", description: "Executive rentals for corporate meetings and delegations." },
      { number: "06", title: "Outstation tours", description: "Ayodhya, Varanasi, Agra and Delhi expressway touring." },
      { number: "07", title: "Monthly subscriptions", description: "Long term flexible luxury rentals with full support." },
    ],
  });
});

// GET /api/testimonials
app.get("/api/testimonials", async (req, res) => {
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  if (pool) {
    try {
      const result = await pool.query(
        "SELECT * FROM testimonials WHERE is_published = TRUE ORDER BY created_at DESC"
      );
      if (result.rows && result.rows.length > 0) {
        return res.json({ testimonials: result.rows });
      }
    } catch (err) {
      console.warn("[GET /api/testimonials] Fallback engaged:", err.message);
    }
  }
  res.json({ testimonials: fallbackTestimonials.filter((t) => t.is_published !== false) });
});

// POST /api/testimonials (Admin-only)
app.post("/api/testimonials", requireAdmin, async (req, res) => {
  const { customerName, initials, quote, serviceCategory, location, rating, verifiedBooking } = req.body;
  if (!customerName || !quote || !serviceCategory || !location) {
    return res.status(400).json({ error: "Missing required testimonial fields" });
  }

  const clampedRating = Math.min(5, Math.max(1, Number(rating) || 5));
  const cleanInitials = (initials && String(initials).trim().slice(0, 4).toUpperCase()) || computeInitials(customerName);
  const newId = crypto.randomUUID();
  const record = {
    id: newId,
    customer_name: String(customerName).trim(),
    initials: cleanInitials,
    quote: String(quote).trim(),
    service_category: String(serviceCategory).trim(),
    location: String(location).trim(),
    rating: clampedRating,
    verified_booking: Boolean(verifiedBooking),
    is_sample: false,
    is_published: true,
    created_at: new Date().toISOString(),
  };

  if (pool) {
    try {
      const result = await pool.query(
        `INSERT INTO testimonials (id, customer_name, initials, quote, service_category, location, rating, verified_booking, is_sample, is_published)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,FALSE,TRUE) RETURNING *`,
        [
          record.id,
          record.customer_name,
          record.initials,
          record.quote,
          record.service_category,
          record.location,
          record.rating,
          record.verified_booking,
        ]
      );
      if (result.rows[0]) {
        return res.status(201).json({ success: true, testimonial: result.rows[0] });
      }
    } catch (err) {
      console.warn("[POST /api/testimonials] Fallback store used:", err.message);
    }
  }

  fallbackTestimonials.unshift(record);
  res.status(201).json({ success: true, testimonial: record });
});

// PUT /api/testimonials/:id (Admin-only)
app.put("/api/testimonials/:id", requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { customerName, initials, quote, serviceCategory, location, rating, verifiedBooking, isSample } = req.body;
  const clampedRating = rating !== undefined ? Math.min(5, Math.max(1, Number(rating) || 5)) : undefined;

  if (pool) {
    try {
      const result = await pool.query(
        `UPDATE testimonials SET
           customer_name = COALESCE($2, customer_name),
           initials = COALESCE($3, initials),
           quote = COALESCE($4, quote),
           service_category = COALESCE($5, service_category),
           location = COALESCE($6, location),
           rating = COALESCE($7, rating),
           verified_booking = COALESCE($8, verified_booking),
           is_sample = COALESCE($9, FALSE),
           updated_at = NOW()
         WHERE id::text = $1 RETURNING *`,
        [
          id,
          customerName ?? null,
          initials ?? (customerName ? computeInitials(customerName) : null),
          quote ?? null,
          serviceCategory ?? null,
          location ?? null,
          clampedRating ?? null,
          verifiedBooking !== undefined ? Boolean(verifiedBooking) : null,
          isSample !== undefined ? Boolean(isSample) : false,
        ]
      );
      if (result.rows.length > 0) {
        return res.json({ success: true, testimonial: result.rows[0] });
      }
    } catch (err) {
      console.warn("[PUT /api/testimonials/:id] Fallback engaged:", err.message);
    }
  }

  const idx = fallbackTestimonials.findIndex((t) => t.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: "Testimonial not found" });
  }

  const current = fallbackTestimonials[idx];
  const nextName = customerName ? String(customerName).trim() : current.customer_name;
  fallbackTestimonials[idx] = {
    ...current,
    customer_name: nextName,
    initials: initials ? String(initials).trim().slice(0, 4).toUpperCase() : customerName ? computeInitials(nextName) : current.initials,
    quote: quote ? String(quote).trim() : current.quote,
    service_category: serviceCategory ? String(serviceCategory).trim() : current.service_category,
    location: location ? String(location).trim() : current.location,
    rating: clampedRating ?? current.rating,
    verified_booking: verifiedBooking !== undefined ? Boolean(verifiedBooking) : current.verified_booking,
    is_sample: isSample !== undefined ? Boolean(isSample) : false,
  };

  res.json({ success: true, testimonial: fallbackTestimonials[idx] });
});

// DELETE /api/testimonials/:id (Admin-only)
app.delete("/api/testimonials/:id", requireAdmin, async (req, res) => {
  const { id } = req.params;
  if (pool) {
    try {
      await pool.query("DELETE FROM testimonials WHERE id::text = $1", [id]);
    } catch (err) {
      console.warn("[DELETE /api/testimonials/:id] Fallback engaged:", err.message);
    }
  }
  const idx = fallbackTestimonials.findIndex((t) => t.id === id);
  if (idx !== -1) {
    fallbackTestimonials.splice(idx, 1);
  }
  res.json({ success: true });
});

// ============================================================================
// MANUAL PAYMENT LEDGER & INTEGRATION HEALTH (Migration 009)
// ============================================================================

const ALLOWED_MANUAL_ENTRY_TYPES = new Set(["payment", "refund"]);
const ALLOWED_MANUAL_PAYMENT_METHODS = new Set(["cash", "upi", "bank_transfer", "card_offline", "other"]);

function getTodayIstDateString() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function isValidIsoDateString(raw) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function validateManualPaymentInput(body) {
  const rawEntryType = String(body?.entryType ?? body?.entry_type ?? "payment")
    .trim()
    .toLowerCase();
  if (!ALLOWED_MANUAL_ENTRY_TYPES.has(rawEntryType)) {
    return { valid: false, error: "Invalid entry_type. Allowed: payment, refund." };
  }

  const rawAmountInput = body?.amount;
  let parsedAmount = NaN;
  if (typeof rawAmountInput === "number") {
    if (!Number.isFinite(rawAmountInput) || rawAmountInput <= 0) {
      return { valid: false, error: "Amount must be a positive number in INR." };
    }
    if (Math.abs(rawAmountInput * 100 - Math.round(rawAmountInput * 100)) >= 1e-6) {
      return { valid: false, error: "Amount may have at most two decimal places." };
    }
    parsedAmount = rawAmountInput;
  } else if (typeof rawAmountInput === "string") {
    const trimmedAmount = rawAmountInput.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(trimmedAmount)) {
      return {
        valid: false,
        error: "Amount must be a positive decimal in INR with at most two decimal places.",
      };
    }
    parsedAmount = Number(trimmedAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return { valid: false, error: "Amount must be a positive number in INR." };
    }
  } else {
    return { valid: false, error: "Amount must be a positive number or decimal string in INR." };
  }

  const normalizedAmount = Math.round(parsedAmount * 100) / 100;
  if (normalizedAmount < 0.01 || normalizedAmount > 100000000) {
    return { valid: false, error: "Amount must be between ₹0.01 and ₹10,00,00,000." };
  }

  const rawMethod = String(body?.paymentMethod ?? body?.payment_method ?? "")
    .trim()
    .toLowerCase();
  if (!ALLOWED_MANUAL_PAYMENT_METHODS.has(rawMethod)) {
    return {
      valid: false,
      error: "Invalid payment_method. Allowed: cash, upi, bank_transfer, card_offline, other.",
    };
  }

  const rawDate = body?.paymentDate ?? body?.payment_date;
  const paymentDate =
    rawDate === undefined || rawDate === null || String(rawDate).trim() === ""
      ? getTodayIstDateString()
      : String(rawDate).trim();
  if (!isValidIsoDateString(paymentDate)) {
    return { valid: false, error: "Invalid payment_date. Use YYYY-MM-DD format." };
  }

  const rawRef = body?.referenceNumber ?? body?.reference_number;
  let referenceNumber = null;
  if (rawRef !== undefined && rawRef !== null) {
    if (typeof rawRef !== "string") {
      return { valid: false, error: "reference_number must be a string." };
    }
    const trimmedRef = rawRef.trim();
    referenceNumber = trimmedRef === "" ? null : trimmedRef.slice(0, 120);
  }

  const rawNotes = body?.notes;
  let notes = null;
  if (rawNotes !== undefined && rawNotes !== null) {
    if (typeof rawNotes !== "string") {
      return { valid: false, error: "notes must be a string." };
    }
    const trimmedNotes = rawNotes.trim();
    notes = trimmedNotes === "" ? null : trimmedNotes.slice(0, 1000);
  }

  return {
    valid: true,
    data: {
      entryType: rawEntryType,
      amount: normalizedAmount,
      paymentMethod: rawMethod,
      paymentDate,
      referenceNumber,
      notes,
    },
  };
}

function deriveBookingPaymentStatus({ totalPaid, totalRefunded, payable }) {
  const paidPaise = Math.round(Number(totalPaid || 0) * 100);
  const refundedPaise = Math.round(Number(totalRefunded || 0) * 100);
  const payablePaise = Math.round(Number(payable || 0) * 100);
  const netPaidPaise = paidPaise - refundedPaise;

  if (paidPaise === 0 && refundedPaise === 0) return "pending";
  if (paidPaise > 0 && refundedPaise === paidPaise) return "refunded";
  if (netPaidPaise > 0 && netPaidPaise < payablePaise) return "partially_paid";
  return "paid";
}

function formatBookingPaymentSummary(bookingRow, { includeReconciliation = false } = {}) {
  const payable = Number(bookingRow.total_rental_payable ?? bookingRow.estimated_rental ?? 0);
  const totalPaid = Number(bookingRow.total_paid ?? 0);
  const totalRefunded = Number(bookingRow.total_refunded ?? 0);
  const netPaid = Math.max(0, Math.round((totalPaid - totalRefunded) * 100) / 100);
  const balanceDue =
    bookingRow.status === "cancelled"
      ? 0
      : Math.max(0, Math.round((payable - netPaid) * 100) / 100);

  const summary = {
    booking_id: bookingRow.id,
    booking_reference: bookingRow.booking_reference,
    booking_status: bookingRow.status,
    payment_status: bookingRow.payment_status,
    total_rental_payable: payable,
    total_paid: totalPaid,
    total_refunded: totalRefunded,
    net_paid: netPaid,
    balance_due: balanceDue,
  };
  if (includeReconciliation) {
    summary.legacy_payment_status = bookingRow.legacy_payment_status ?? null;
    summary.payment_needs_reconciliation = Boolean(bookingRow.payment_needs_reconciliation);
  }
  return summary;
}

/**
 * Shared transactional manual-payment ledger writer (Migration 009).
 * Uses a single checked-out PostgreSQL client:
 *   BEGIN -> SELECT ... FOR UPDATE OF b -> verify ownership -> validate refund bounds ->
 *   INSERT immutable ledger entry -> recalculate totals & derived payment_status ->
 *   UPDATE bookings (payment cache columns only; never bookings.status) -> COMMIT.
 */
async function recordManualBookingPayment({
  bookingIdOrRef,
  actorCustomerId,
  actorRole,
  vendorId = null,
  payload,
}) {
  if (!pool) {
    return { ok: false, status: 503, error: "Database connection required for manual payment ledger." };
  }
  if (!actorCustomerId || !["vendor", "admin"].includes(actorRole)) {
    return { ok: false, status: 403, error: "Invalid payment actor credentials." };
  }

  const validation = validateManualPaymentInput(payload);
  if (!validation.valid) {
    return { ok: false, status: 400, error: validation.error };
  }
  const { entryType, amount, paymentMethod, paymentDate, referenceNumber, notes } = validation.data;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const bookingRes = await client.query(
      `SELECT b.id, b.booking_reference, b.vehicle_id, b.status, b.payment_status,
              b.estimated_rental, b.total_rental_payable,
              b.total_paid, b.total_refunded,
              b.legacy_payment_status, b.payment_needs_reconciliation,
              v.vendor_id AS vehicle_vendor_id
       FROM bookings b
       LEFT JOIN vehicles v ON v.id = b.vehicle_id
       WHERE b.id::text = $1 OR UPPER(b.booking_reference) = UPPER($1)
       LIMIT 1
       FOR UPDATE OF b`,
      [String(bookingIdOrRef || "").trim()]
    );

    if (bookingRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return { ok: false, status: 404, error: "Booking not found." };
    }

    const booking = bookingRes.rows[0];

    if (actorRole === "vendor") {
      const ownsVehicle =
        Boolean(booking.vehicle_id) &&
        Boolean(booking.vehicle_vendor_id) &&
        Boolean(vendorId) &&
        String(booking.vehicle_vendor_id) === String(vendorId);
      if (!ownsVehicle) {
        await client.query("ROLLBACK");
        return {
          ok: false,
          status: 403,
          error: "You are only authorized to record payments for bookings belonging to your own vehicles.",
        };
      }
    }

    const totalsBeforeRes = await client.query(
      `SELECT
         COALESCE(SUM(CASE WHEN entry_type = 'payment' THEN amount ELSE 0 END), 0)::numeric AS total_paid,
         COALESCE(SUM(CASE WHEN entry_type = 'refund' THEN amount ELSE 0 END), 0)::numeric AS total_refunded
       FROM booking_payment_records
       WHERE booking_id = $1`,
      [booking.id]
    );

    const currentPaidPaise = Math.round(Number(totalsBeforeRes.rows[0]?.total_paid || 0) * 100);
    const currentRefundedPaise = Math.round(Number(totalsBeforeRes.rows[0]?.total_refunded || 0) * 100);
    const entryAmountPaise = Math.round(amount * 100);

    if (entryType === "refund" && currentRefundedPaise + entryAmountPaise > currentPaidPaise) {
      await client.query("ROLLBACK");
      const maxRefundable = Math.max(0, (currentPaidPaise - currentRefundedPaise) / 100);
      return {
        ok: false,
        status: 400,
        code: "REFUND_EXCEEDS_PAID",
        error: `Refund amount exceeds cumulative recorded payments. Maximum refundable amount is ₹${maxRefundable.toFixed(2)}.`,
      };
    }

    const insertRes = await client.query(
      `INSERT INTO booking_payment_records (
         booking_id, entry_type, amount, payment_method, payment_date,
         reference_number, notes, recorded_by, recorded_by_role
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, booking_id, entry_type, amount, payment_method, payment_date,
                 reference_number, notes, recorded_by, recorded_by_role, created_at`,
      [
        booking.id,
        entryType,
        amount.toFixed(2),
        paymentMethod,
        paymentDate,
        referenceNumber,
        notes,
        actorCustomerId,
        actorRole,
      ]
    );

    const totalsAfterRes = await client.query(
      `SELECT
         COALESCE(SUM(CASE WHEN entry_type = 'payment' THEN amount ELSE 0 END), 0)::numeric AS total_paid,
         COALESCE(SUM(CASE WHEN entry_type = 'refund' THEN amount ELSE 0 END), 0)::numeric AS total_refunded
       FROM booking_payment_records
       WHERE booking_id = $1`,
      [booking.id]
    );

    const nextTotalPaid = Number(totalsAfterRes.rows[0]?.total_paid || 0);
    const nextTotalRefunded = Number(totalsAfterRes.rows[0]?.total_refunded || 0);
    const payable = Number(booking.total_rental_payable ?? booking.estimated_rental ?? 0);
    const nextPaymentStatus = deriveBookingPaymentStatus({
      totalPaid: nextTotalPaid,
      totalRefunded: nextTotalRefunded,
      payable,
    });

    const updatedBookingRes = await client.query(
      `UPDATE bookings
       SET total_paid = $2,
           total_refunded = $3,
           payment_status = $4,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, booking_reference, status, payment_status,
                 estimated_rental, total_rental_payable,
                 total_paid, total_refunded,
                 legacy_payment_status, payment_needs_reconciliation, updated_at`,
      [booking.id, nextTotalPaid.toFixed(2), nextTotalRefunded.toFixed(2), nextPaymentStatus]
    );

    await client.query("COMMIT");

    return {
      ok: true,
      status: 201,
      entry: insertRes.rows[0],
      booking: updatedBookingRes.rows[0],
      summary: formatBookingPaymentSummary(updatedBookingRes.rows[0], {
        includeReconciliation: actorRole === "admin",
      }),
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// GET /api/vendor/bookings/:id/payments (Vendor read-only ledger for own vehicle's booking)
app.get("/api/vendor/bookings/:id/payments", requireVendorRecord, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const bookingIdOrRef = String(req.params.id || "").trim();

    const bookingRes = await pool.query(
      `SELECT b.id, b.booking_reference, b.status, b.payment_status,
              b.estimated_rental, b.total_rental_payable,
              b.total_paid, b.total_refunded
       FROM bookings b
       INNER JOIN vehicles v ON v.id = b.vehicle_id
       WHERE (b.id::text = $1 OR UPPER(b.booking_reference) = UPPER($1))
         AND v.vendor_id = $2
       LIMIT 1`,
      [bookingIdOrRef, req.vendor.id]
    );
    if (bookingRes.rows.length === 0) {
      return res.status(404).json({ error: "Booking not found for your fleet." });
    }
    const booking = bookingRes.rows[0];

    const recordsRes = await pool.query(
      `SELECT r.id, r.booking_id, r.entry_type, r.amount, r.payment_method, r.payment_date,
              r.reference_number, r.notes, r.recorded_by_role, r.created_at,
              c.full_name AS recorded_by_name
       FROM booking_payment_records r
       LEFT JOIN customers c ON c.id = r.recorded_by
       WHERE r.booking_id = $1
       ORDER BY r.payment_date DESC, r.created_at DESC`,
      [booking.id]
    );

    res.json({
      summary: formatBookingPaymentSummary(booking),
      records: recordsRes.rows,
    });
  } catch (err) {
    console.error("[GET /api/vendor/bookings/:id/payments]", err.message);
    res.status(503).json({ error: "Unable to load payment records right now." });
  }
});

// POST /api/vendor/bookings/:id/payments (Approved vendor records manual payment/refund for own vehicle)
app.post("/api/vendor/bookings/:id/payments", requireApprovedVendor, async (req, res) => {
  try {
    const result = await recordManualBookingPayment({
      bookingIdOrRef: req.params.id,
      actorCustomerId: req.authUser.id,
      actorRole: "vendor",
      vendorId: req.vendor.id,
      payload: req.body || {},
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error, code: result.code });
    }
    res.status(201).json({
      success: true,
      entry: result.entry,
      summary: result.summary,
    });
  } catch (err) {
    console.error("[POST /api/vendor/bookings/:id/payments]", err.message);
    res.status(503).json({ error: "Unable to record payment entry right now." });
  }
});

// GET /api/admin/bookings/:id/payments (Admin read-only ledger & reconciliation info for any booking)
app.get("/api/admin/bookings/:id/payments", requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const bookingIdOrRef = String(req.params.id || "").trim();

    const bookingRes = await pool.query(
      `SELECT id, booking_reference, status, payment_status,
              estimated_rental, total_rental_payable,
              total_paid, total_refunded,
              legacy_payment_status, payment_needs_reconciliation
       FROM bookings
       WHERE id::text = $1 OR UPPER(booking_reference) = UPPER($1)
       LIMIT 1`,
      [bookingIdOrRef]
    );
    if (bookingRes.rows.length === 0) {
      return res.status(404).json({ error: "Booking not found." });
    }
    const booking = bookingRes.rows[0];

    const recordsRes = await pool.query(
      `SELECT r.id, r.booking_id, r.entry_type, r.amount, r.payment_method, r.payment_date,
              r.reference_number, r.notes, r.recorded_by, r.recorded_by_role, r.created_at,
              c.full_name AS recorded_by_name, c.email AS recorded_by_email
       FROM booking_payment_records r
       LEFT JOIN customers c ON c.id = r.recorded_by
       WHERE r.booking_id = $1
       ORDER BY r.payment_date DESC, r.created_at DESC`,
      [booking.id]
    );

    res.json({
      summary: formatBookingPaymentSummary(booking, { includeReconciliation: true }),
      records: recordsRes.rows,
    });
  } catch (err) {
    console.error("[GET /api/admin/bookings/:id/payments]", err.message);
    res.status(503).json({ error: "Unable to load payment records right now." });
  }
});

// POST /api/admin/bookings/:id/payments (Admin records manual payment/refund for any booking)
app.post("/api/admin/bookings/:id/payments", requireAdmin, async (req, res) => {
  try {
    const result = await recordManualBookingPayment({
      bookingIdOrRef: req.params.id,
      actorCustomerId: req.adminUser.id,
      actorRole: "admin",
      vendorId: null,
      payload: req.body || {},
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error, code: result.code });
    }
    res.status(201).json({
      success: true,
      entry: result.entry,
      summary: result.summary,
    });
  } catch (err) {
    console.error("[POST /api/admin/bookings/:id/payments]", err.message);
    res.status(503).json({ error: "Unable to record payment entry right now." });
  }
});

// GET /api/auth/my-bookings/:reference/payments (Customer strictly read-only payment status & history)
app.get("/api/auth/my-bookings/:reference/payments", requireCustomerPortalAccess, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const ref = String(req.params.reference || "").trim().toUpperCase();
    if (!ref) {
      return res.status(400).json({ error: "Booking reference is required." });
    }

    const bookingRes = await pool.query(
      `SELECT id, booking_reference, status, payment_status,
              estimated_rental, total_rental_payable,
              total_paid, total_refunded
       FROM bookings
       WHERE UPPER(booking_reference) = $1
         AND (customer_id = $2 OR LOWER(customer_email) = LOWER($3))
       LIMIT 1`,
      [ref, req.authUser.id, req.authUser.email]
    );
    if (bookingRes.rows.length === 0) {
      return res.status(404).json({ error: "Booking not found in your account." });
    }
    const booking = bookingRes.rows[0];

    const recordsRes = await pool.query(
      `SELECT id, entry_type, amount, payment_method, payment_date,
              reference_number, recorded_by_role, created_at
       FROM booking_payment_records
       WHERE booking_id = $1
       ORDER BY payment_date DESC, created_at DESC`,
      [booking.id]
    );

    res.json({
      summary: formatBookingPaymentSummary(booking),
      records: recordsRes.rows,
    });
  } catch (err) {
    console.error("[GET /api/auth/my-bookings/:reference/payments]", err.message);
    res.status(503).json({ error: "Unable to load your payment history right now." });
  }
});

// GET /api/admin/integrations/status (Admin-only integration health + recent manual payments & notification logs)
app.get("/api/admin/integrations/status", requireAdmin, async (req, res) => {
  try {
    const email = getEmailConfig();
    const wa = getWhatsAppConfig();

    let recentPayments = [];
    let recentNotifications = [];
    let recentPayouts = [];

    if (pool) {
      const [payRes, notifRes, payoutRes] = await Promise.all([
        pool.query(
          `SELECT r.id, b.booking_reference, r.entry_type, r.amount, r.payment_method,
                  r.payment_date, r.reference_number, r.recorded_by_role, r.created_at
           FROM booking_payment_records r
           INNER JOIN bookings b ON b.id = r.booking_id
           ORDER BY r.created_at DESC LIMIT 20`
        ),
        pool.query(
          `SELECT id, channel, event_type, recipient, reference_id, status, provider_message_id, error_message, created_at
           FROM notification_logs ORDER BY created_at DESC LIMIT 25`
        ),
        pool.query(
          `SELECT p.id, p.amount, p.status, p.payment_method, p.transaction_reference, p.paid_at, p.created_at,
                  v.business_name AS vendor_name
           FROM vendor_payouts p
           LEFT JOIN vendors v ON v.id = p.vendor_id
           ORDER BY p.created_at DESC LIMIT 15`
        ),
      ]);
      recentPayments = payRes.rows;
      recentNotifications = notifRes.rows;
      recentPayouts = payoutRes.rows;
    }

    res.json({
      integrations: {
        manualPaymentLedger: {
          enabled: true,
          mode: "direct_offline_to_owner",
        },
        email: {
          provider: email.provider,
          configured: email.enabled,
          adminAlertEmailConfigured: Boolean(email.adminNotificationEmail),
        },
        whatsapp: {
          cloudApiConfigured: wa.cloudApiEnabled,
          bookingTemplateConfigured: wa.hasBookingTemplate,
          waMeFallbackActive: true,
        },
      },
      recentPayments,
      recentNotifications,
      recentPayouts,
    });
  } catch (err) {
    console.error("[GET /api/admin/integrations/status]", err.message);
    res.status(503).json({ error: "Unable to load integration status." });
  }
});

// ============================================================================
// CUSTOMER & ADMIN KYC VERIFICATION ROUTES (Migration 007 + 010)
// Private encrypted document storage; zero public URLs; strict ownership & RBAC.
// ============================================================================

function sanitizeKycProfileForClient(row) {
  if (!row) return null;
  return {
    id: row.id,
    customer_id: row.customer_id,
    customer_type: row.customer_type,
    status: row.status,
    full_legal_name: row.full_legal_name || "",
    date_of_birth: row.date_of_birth ? String(row.date_of_birth).slice(0, 10) : "",
    mobile_number: row.mobile_number || "",
    residential_address: row.residential_address || "",
    nationality: row.nationality || "India",
    identity_method: row.identity_method || null,
    identity_last4: row.identity_last4 || null,
    digilocker_verified: Boolean(row.digilocker_verified),
    digilocker_verified_at: row.digilocker_verified_at || null,
    digilocker_consent_id: row.digilocker_consent_id || null,
    dl_number_last4: row.dl_number_last4 || null,
    dl_issuing_authority: row.dl_issuing_authority || "",
    dl_issue_date: row.dl_issue_date ? String(row.dl_issue_date).slice(0, 10) : "",
    dl_expiry_date: row.dl_expiry_date ? String(row.dl_expiry_date).slice(0, 10) : "",
    dl_verified_via: row.dl_verified_via || null,
    passport_number_last4: row.passport_number_last4 || null,
    passport_country: row.passport_country || "",
    passport_expiry_date: row.passport_expiry_date ? String(row.passport_expiry_date).slice(0, 10) : "",
    idp_required: Boolean(row.idp_required),
    idp_number_last4: row.idp_number_last4 || null,
    idp_expiry_date: row.idp_expiry_date ? String(row.idp_expiry_date).slice(0, 10) : "",
    review_notes: row.review_notes || null,
    rejection_reason: row.rejection_reason || null,
    reviewed_at: row.reviewed_at || null,
    submitted_at: row.submitted_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function sanitizeKycDocForClient(row) {
  return {
    id: row.id,
    document_type: row.document_type,
    mime_type: row.mime_type,
    file_size_bytes: Number(row.file_size_bytes || 0),
    verification_source: row.verification_source,
    uploaded_at: row.uploaded_at,
  };
}

async function writeKycAuditLog(db, { profileId, actorId, actorRole, action, metadata = {} }) {
  try {
    await db.query(
      `INSERT INTO kyc_audit_logs (kyc_profile_id, profile_ref, actor_id, actor_role, action, metadata)
       VALUES ($1, $1, $2, $3, $4, $5::jsonb)`,
      [profileId, actorId || null, actorRole, action, JSON.stringify(metadata)]
    );
  } catch (err) {
    console.warn("[kyc_audit_logs]", err.message);
  }
}

// GET /api/kyc/me (Authenticated customer's own KYC profile & document metadata only)
app.get("/api/kyc/me", requireCustomerPortalAccess, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const profileRes = await pool.query(
      `SELECT * FROM customer_kyc_profiles WHERE customer_id = $1 LIMIT 1`,
      [req.authUser.id]
    );
    const profile = profileRes.rows[0] || null;
    let documents = [];
    if (profile) {
      const docsRes = await pool.query(
        `SELECT id, document_type, mime_type, file_size_bytes, verification_source, uploaded_at
         FROM customer_kyc_documents
         WHERE kyc_profile_id = $1 AND customer_id = $2
         ORDER BY uploaded_at DESC`,
        [profile.id, req.authUser.id]
      );
      documents = docsRes.rows.map(sanitizeKycDocForClient);
    }
    res.json({
      kycVerified: Boolean(req.authUser.kycVerified),
      profile: sanitizeKycProfileForClient(profile),
      documents,
    });
  } catch (err) {
    console.error("[GET /api/kyc/me]", err.message);
    res.status(503).json({ error: "Unable to load KYC status right now." });
  }
});

// PUT /api/kyc/profile (Customer creates/updates own draft or rejected KYC profile)
app.put("/api/kyc/profile", requireCustomerPortalAccess, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const b = req.body || {};
    const customerType = b.customer_type === "international" ? "international" : "indian";
    const fullLegalName = String(b.full_legal_name || "").trim().slice(0, 120) || null;
    const dateOfBirth = b.date_of_birth && /^\d{4}-\d{2}-\d{2}$/.test(String(b.date_of_birth)) ? String(b.date_of_birth) : null;
    const mobileNumber = String(b.mobile_number || "").trim().slice(0, 20) || null;
    const residentialAddress = String(b.residential_address || "").trim().slice(0, 500) || null;
    const nationality = String(b.nationality || (customerType === "indian" ? "India" : "")).trim().slice(0, 60) || "India";

    // Minimize sensitive identifiers: keep last 4 + keyed HMAC hash only (never plaintext)
    const identityLast4 = b.identity_number ? extractLast4(b.identity_number) : b.identity_last4 ? extractLast4(b.identity_last4) : null;
    const dlLast4 = b.dl_number ? extractLast4(b.dl_number) : b.dl_number_last4 ? extractLast4(b.dl_number_last4) : null;
    const dlHash = b.dl_number ? hashSensitiveIdentifier(b.dl_number) : null;
    const dlIssuingAuthority = String(b.dl_issuing_authority || "").trim().slice(0, 120) || null;
    const dlIssueDate = b.dl_issue_date && /^\d{4}-\d{2}-\d{2}$/.test(String(b.dl_issue_date)) ? String(b.dl_issue_date) : null;
    const dlExpiryDate = b.dl_expiry_date && /^\d{4}-\d{2}-\d{2}$/.test(String(b.dl_expiry_date)) ? String(b.dl_expiry_date) : null;

    if (dlIssueDate && dlExpiryDate && dlExpiryDate < dlIssueDate) {
      return res.status(400).json({ error: "Driving licence expiry date must be on or after the issue date." });
    }

    const passportLast4 = b.passport_number ? extractLast4(b.passport_number) : b.passport_number_last4 ? extractLast4(b.passport_number_last4) : null;
    const passportCountry = String(b.passport_country || "").trim().slice(0, 60) || null;
    const passportExpiryDate =
      b.passport_expiry_date && /^\d{4}-\d{2}-\d{2}$/.test(String(b.passport_expiry_date))
        ? String(b.passport_expiry_date)
        : null;
    const idpRequired = customerType === "international";
    const idpLast4 = b.idp_number ? extractLast4(b.idp_number) : b.idp_number_last4 ? extractLast4(b.idp_number_last4) : null;
    const idpExpiryDate =
      b.idp_expiry_date && /^\d{4}-\d{2}-\d{2}$/.test(String(b.idp_expiry_date))
        ? String(b.idp_expiry_date)
        : null;

    const existingRes = await pool.query(
      `SELECT * FROM customer_kyc_profiles WHERE customer_id = $1 LIMIT 1`,
      [req.authUser.id]
    );
    const existing = existingRes.rows[0] || null;
    if (existing && ["pending_review", "approved"].includes(existing.status)) {
      return res.status(409).json({
        error:
          existing.status === "approved"
            ? "Your KYC profile is already verified and locked."
            : "Your KYC submission is currently under admin review and cannot be edited.",
      });
    }

    let saved;
    if (!existing) {
      const ins = await pool.query(
        `INSERT INTO customer_kyc_profiles (
           customer_id, customer_type, status, full_legal_name, date_of_birth,
           mobile_number, residential_address, nationality,
           identity_method, identity_last4,
           dl_number_last4, dl_number_hash, dl_issuing_authority, dl_issue_date, dl_expiry_date, dl_verified_via,
           passport_number_last4, passport_country, passport_expiry_date,
           idp_required, idp_number_last4, idp_expiry_date
         ) VALUES (
           $1, $2, 'draft', $3, $4,
           $5, $6, $7,
           $8, $9,
           $10, $11, $12, $13, $14, 'manual_upload',
           $15, $16, $17,
           $18, $19, $20
         )
         RETURNING *`,
        [
          req.authUser.id,
          customerType,
          fullLegalName,
          dateOfBirth,
          mobileNumber,
          residentialAddress,
          nationality,
          customerType === "international" ? "passport" : "manual_review",
          identityLast4,
          dlLast4,
          dlHash,
          dlIssuingAuthority,
          dlIssueDate,
          dlExpiryDate,
          passportLast4,
          passportCountry,
          passportExpiryDate,
          idpRequired,
          idpLast4,
          idpExpiryDate,
        ]
      );
      saved = ins.rows[0];
      await writeKycAuditLog(pool, {
        profileId: saved.id,
        actorId: req.authUser.id,
        actorRole: "customer",
        action: "profile_created",
        metadata: { customer_type: customerType },
      });
    } else {
      const upd = await pool.query(
        `UPDATE customer_kyc_profiles
         SET customer_type = $2,
             status = 'draft',
             full_legal_name = $3,
             date_of_birth = $4,
             mobile_number = $5,
             residential_address = $6,
             nationality = $7,
             identity_method = $8,
             identity_last4 = COALESCE($9, identity_last4),
             dl_number_last4 = COALESCE($10, dl_number_last4),
             dl_number_hash = COALESCE($11, dl_number_hash),
             dl_issuing_authority = $12,
             dl_issue_date = $13,
             dl_expiry_date = $14,
             dl_verified_via = 'manual_upload',
             passport_number_last4 = COALESCE($15, passport_number_last4),
             passport_country = $16,
             passport_expiry_date = $17,
             idp_required = $18,
             idp_number_last4 = COALESCE($19, idp_number_last4),
             idp_expiry_date = $20
         WHERE id = $1 AND customer_id = $21
         RETURNING *`,
        [
          existing.id,
          customerType,
          fullLegalName,
          dateOfBirth,
          mobileNumber,
          residentialAddress,
          nationality,
          customerType === "international" ? "passport" : "manual_review",
          identityLast4,
          dlLast4,
          dlHash,
          dlIssuingAuthority,
          dlIssueDate,
          dlExpiryDate,
          passportLast4,
          passportCountry,
          passportExpiryDate,
          idpRequired,
          idpLast4,
          idpExpiryDate,
          req.authUser.id,
        ]
      );
      saved = upd.rows[0];
      await writeKycAuditLog(pool, {
        profileId: saved.id,
        actorId: req.authUser.id,
        actorRole: "customer",
        action: "profile_updated",
        metadata: { customer_type: customerType },
      });
    }

    res.json({ success: true, profile: sanitizeKycProfileForClient(saved) });
  } catch (err) {
    console.error("[PUT /api/kyc/profile]", err.message);
    if (err.code === "23514") {
      return res.status(400).json({ error: "Please check your date of birth, licence dates, and required fields." });
    }
    res.status(503).json({ error: "Unable to save KYC profile right now." });
  }
});

// POST /api/kyc/documents (Customer uploads encrypted private KYC document; zero public URLs)
app.post("/api/kyc/documents", requireCustomerPortalAccess, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const documentType = String(req.body?.document_type || "").trim();
    if (!ALLOWED_KYC_DOCUMENT_TYPES.has(documentType)) {
      return res.status(400).json({ error: "Invalid KYC document type." });
    }

    const parsed = parseAndValidateKycUpload(req.body?.dataUrl);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }

    // Ensure customer has an editable KYC profile (auto-create draft if needed)
    let profileRes = await pool.query(
      `SELECT * FROM customer_kyc_profiles WHERE customer_id = $1 LIMIT 1`,
      [req.authUser.id]
    );
    let profile = profileRes.rows[0] || null;
    if (profile && ["pending_review", "approved"].includes(profile.status)) {
      return res.status(409).json({
        error: "Documents cannot be uploaded while your KYC is under review or already verified.",
      });
    }
    if (!profile) {
      const insProf = await pool.query(
        `INSERT INTO customer_kyc_profiles (customer_id, customer_type, status, full_legal_name, mobile_number)
         VALUES ($1, 'indian', 'draft', $2, $3)
         RETURNING *`,
        [req.authUser.id, req.authUser.fullName || null, req.authUser.phone || null]
      );
      profile = insProf.rows[0];
    }

    const stored = await storeEncryptedKycDocument({
      customerId: req.authUser.id,
      plaintextBuffer: parsed.buffer,
    });

    const docRes = await pool.query(
      `INSERT INTO customer_kyc_documents (
         kyc_profile_id, customer_id, document_type, storage_backend,
         storage_key, mime_type, file_size_bytes, sha256_checksum,
         is_encrypted, verification_source
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'customer_upload')
       RETURNING id, document_type, mime_type, file_size_bytes, verification_source, uploaded_at`,
      [
        profile.id,
        req.authUser.id,
        documentType,
        stored.storageBackend,
        stored.storageKey,
        parsed.mimeType,
        parsed.fileSizeBytes,
        parsed.sha256Checksum,
        stored.isEncrypted,
      ]
    );

    await writeKycAuditLog(pool, {
      profileId: profile.id,
      actorId: req.authUser.id,
      actorRole: "customer",
      action: "document_uploaded",
      metadata: { document_type: documentType, mime_type: parsed.mimeType },
    });

    res.status(201).json({
      success: true,
      document: sanitizeKycDocForClient(docRes.rows[0]),
    });
  } catch (err) {
    console.error("[POST /api/kyc/documents]", err.message);
    if (err.code === "23514" && String(err.message || "").includes("document_type")) {
      return res.status(400).json({
        error: "Database migration 010_kyc_document_types.sql is required before uploading Aadhaar or PAN documents.",
      });
    }
    res.status(503).json({ error: "Unable to upload KYC document securely right now." });
  }
});

// POST /api/kyc/submit (Customer submits completed KYC profile + required docs for Admin review)
app.post("/api/kyc/submit", requireCustomerPortalAccess, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const profileRes = await pool.query(
      `SELECT * FROM customer_kyc_profiles WHERE customer_id = $1 LIMIT 1`,
      [req.authUser.id]
    );
    const profile = profileRes.rows[0];
    if (!profile) {
      return res.status(400).json({ error: "Please save your KYC personal details before submitting." });
    }
    if (profile.status === "approved") {
      return res.status(409).json({ error: "Your KYC is already verified." });
    }
    if (profile.status === "pending_review") {
      return res.status(409).json({ error: "Your KYC is already submitted and awaiting admin review." });
    }

    if (
      !profile.full_legal_name ||
      profile.full_legal_name.trim().length < 2 ||
      !profile.date_of_birth ||
      !profile.mobile_number ||
      profile.mobile_number.trim().length < 8 ||
      !profile.residential_address ||
      profile.residential_address.trim().length < 5
    ) {
      return res.status(400).json({
        error: "Full legal name, date of birth, mobile number, and residential address are required before submitting.",
      });
    }

    const docsRes = await pool.query(
      `SELECT DISTINCT document_type FROM customer_kyc_documents WHERE kyc_profile_id = $1 AND customer_id = $2`,
      [profile.id, req.authUser.id]
    );
    const uploadedTypes = new Set(docsRes.rows.map((r) => r.document_type));

    if (profile.customer_type === "indian") {
      if (!uploadedTypes.has("indian_dl_front")) {
        return res.status(400).json({ error: "Please upload your Driving Licence (Front) before submitting." });
      }
      if (!uploadedTypes.has("aadhaar_front")) {
        return res.status(400).json({ error: "Please upload your Aadhaar Card (Front) before submitting." });
      }
      if (!uploadedTypes.has("pan_card")) {
        return res.status(400).json({ error: "Please upload your PAN Card before submitting." });
      }
    } else {
      if (!uploadedTypes.has("passport_front")) {
        return res.status(400).json({ error: "International customers must upload their Passport (Bio Page / Front) before submitting." });
      }
      if (!uploadedTypes.has("idp_document")) {
        return res.status(400).json({
          error: "International customers must upload their International Driving Permit (IDP) before submitting.",
        });
      }
    }

    const upd = await pool.query(
      `UPDATE customer_kyc_profiles
       SET status = 'pending_review',
           submitted_at = NOW(),
           rejection_reason = NULL
       WHERE id = $1 AND customer_id = $2
       RETURNING *`,
      [profile.id, req.authUser.id]
    );

    await writeKycAuditLog(pool, {
      profileId: profile.id,
      actorId: req.authUser.id,
      actorRole: "customer",
      action: "submitted",
      metadata: { customer_type: profile.customer_type, doc_count: uploadedTypes.size },
    });

    res.json({
      success: true,
      profile: sanitizeKycProfileForClient(upd.rows[0]),
      message: "KYC submitted successfully. Our admin team will review and verify your documents shortly.",
    });
  } catch (err) {
    console.error("[POST /api/kyc/submit]", err.message);
    res.status(503).json({ error: "Unable to submit KYC right now." });
  }
});

// GET /api/admin/kyc (Admin-only KYC review queue)
app.get("/api/admin/kyc", requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.json({ submissions: [] });
    const statusFilter = String(req.query.status || "all").trim();
    const params = [];
    let whereSql = "";
    if (statusFilter && statusFilter !== "all") {
      params.push(statusFilter);
      whereSql = "WHERE p.status = $1";
    }
    const result = await pool.query(
      `SELECT p.*,
              c.full_name AS account_name,
              c.email AS account_email,
              c.phone AS account_phone,
              c.kyc_verified AS customer_kyc_verified,
              (SELECT COUNT(*)::int FROM customer_kyc_documents d WHERE d.kyc_profile_id = p.id) AS document_count
       FROM customer_kyc_profiles p
       JOIN customers c ON c.id = p.customer_id
       ${whereSql}
       ORDER BY
         CASE p.status WHEN 'pending_review' THEN 0 WHEN 'reverification_required' THEN 1 ELSE 2 END,
         p.updated_at DESC`,
      params
    );
    res.json({
      submissions: result.rows.map((r) => ({
        ...sanitizeKycProfileForClient(r),
        account_name: r.account_name,
        account_email: r.account_email,
        account_phone: r.account_phone,
        customer_kyc_verified: Boolean(r.customer_kyc_verified),
        document_count: Number(r.document_count || 0),
      })),
    });
  } catch (err) {
    console.error("[GET /api/admin/kyc]", err.message);
    res.status(503).json({ error: "Unable to load KYC submissions." });
  }
});

// GET /api/admin/kyc/:profileId (Admin-only KYC detail with documents & audit log)
app.get("/api/admin/kyc/:profileId", requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const profileId = String(req.params.profileId || "").trim();
    const profRes = await pool.query(
      `SELECT p.*, c.full_name AS account_name, c.email AS account_email, c.phone AS account_phone, c.kyc_verified AS customer_kyc_verified
       FROM customer_kyc_profiles p
       JOIN customers c ON c.id = p.customer_id
       WHERE p.id::text = $1
       LIMIT 1`,
      [profileId]
    );
    if (profRes.rows.length === 0) {
      return res.status(404).json({ error: "KYC profile not found." });
    }
    const row = profRes.rows[0];
    const [docsRes, logsRes] = await Promise.all([
      pool.query(
        `SELECT id, document_type, mime_type, file_size_bytes, verification_source, uploaded_at
         FROM customer_kyc_documents
         WHERE kyc_profile_id = $1
         ORDER BY uploaded_at DESC`,
        [row.id]
      ),
      pool.query(
        `SELECT id, actor_role, action, metadata, created_at
         FROM kyc_audit_logs
         WHERE kyc_profile_id = $1 OR profile_ref = $1
         ORDER BY created_at DESC
         LIMIT 30`,
        [row.id]
      ),
    ]);
    res.json({
      profile: {
        ...sanitizeKycProfileForClient(row),
        account_name: row.account_name,
        account_email: row.account_email,
        account_phone: row.account_phone,
        customer_kyc_verified: Boolean(row.customer_kyc_verified),
      },
      documents: docsRes.rows.map(sanitizeKycDocForClient),
      auditLogs: logsRes.rows,
    });
  } catch (err) {
    console.error("[GET /api/admin/kyc/:profileId]", err.message);
    res.status(503).json({ error: "Unable to load KYC details." });
  }
});

// GET /api/admin/kyc/documents/:documentId/view (Admin-only decrypted private document stream)
app.get("/api/admin/kyc/documents/:documentId/view", requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const documentId = String(req.params.documentId || "").trim();
    const docRes = await pool.query(
      `SELECT id, kyc_profile_id, document_type, storage_backend, storage_key, mime_type, is_encrypted
       FROM customer_kyc_documents
       WHERE id::text = $1
       LIMIT 1`,
      [documentId]
    );
    if (docRes.rows.length === 0) {
      return res.status(404).json({ error: "KYC document not found." });
    }
    const doc = docRes.rows[0];
    const plaintext = await readDecryptedKycDocument({
      storageBackend: doc.storage_backend,
      storageKey: doc.storage_key,
      isEncrypted: doc.is_encrypted,
    });

    await writeKycAuditLog(pool, {
      profileId: doc.kyc_profile_id,
      actorId: req.adminUser.id,
      actorRole: "admin",
      action: "document_viewed",
      metadata: { document_id: doc.id, document_type: doc.document_type },
    });

    res.setHeader("Content-Type", doc.mime_type);
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(plaintext);
  } catch (err) {
    console.error("[GET /api/admin/kyc/documents/:documentId/view]", err.message);
    res.status(503).json({ error: "Unable to retrieve private KYC document." });
  }
});

// PATCH /api/admin/kyc/:profileId/review (Admin-only transactional approve / reject / reverification)
app.patch("/api/admin/kyc/:profileId/review", requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const profileId = String(req.params.profileId || "").trim();
    const decision = String(req.body?.decision || "").trim();
    const reviewNotes = req.body?.review_notes ? String(req.body.review_notes).trim().slice(0, 500) : null;
    const rejectionReason = req.body?.rejection_reason ? String(req.body.rejection_reason).trim().slice(0, 500) : null;

    if (!["approved", "rejected", "reverification_required"].includes(decision)) {
      return res.status(400).json({ error: "decision must be 'approved', 'rejected', or 'reverification_required'." });
    }
    if ((decision === "rejected" || decision === "reverification_required") && !rejectionReason) {
      return res.status(400).json({ error: "Please provide a clear reason when rejecting or requesting re-verification." });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const profRes = await client.query(
        `SELECT * FROM customer_kyc_profiles WHERE id::text = $1 LIMIT 1 FOR UPDATE`,
        [profileId]
      );
      if (profRes.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "KYC profile not found." });
      }
      const existing = profRes.rows[0];
      const nextVerified = decision === "approved";
      const nextRejectionReason = decision === "approved" ? null : rejectionReason;

      const updProf = await client.query(
        `UPDATE customer_kyc_profiles
         SET status = $2::varchar(30),
             review_notes = COALESCE($3::text, review_notes),
             rejection_reason = $4::text,
             reviewed_by = $5::uuid,
             reviewed_at = NOW()
         WHERE id = $1::uuid
         RETURNING *`,
        [existing.id, decision, reviewNotes, nextRejectionReason, req.adminUser.id]
      );

      await client.query(
        `UPDATE customers SET kyc_verified = $2, updated_at = NOW() WHERE id = $1`,
        [existing.customer_id, nextVerified]
      );

      const auditAction =
        decision === "approved"
          ? "approved"
          : decision === "rejected"
            ? "rejected"
            : "reverification_requested";
      await writeKycAuditLog(client, {
        profileId: existing.id,
        actorId: req.adminUser.id,
        actorRole: "admin",
        action: auditAction,
        metadata: { decision, has_reason: Boolean(rejectionReason) },
      });

      await client.query("COMMIT");
      return res.json({
        success: true,
        profile: sanitizeKycProfileForClient(updProf.rows[0]),
        kycVerified: nextVerified,
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("[PATCH /api/admin/kyc/:profileId/review]", err.message);
    res.status(503).json({ error: "Unable to record KYC review decision right now." });
  }
});

// ============================================================================
// Live Ride Location Tracking APIs (Mandatory GPS Handover, Strict RBAC)
// ============================================================================

async function verifyBookingKycForHandover(runner, booking, { adminActorId = null } = {}) {
  const custRes = booking.customer_id
    ? await runner.query(`SELECT id, kyc_verified FROM customers WHERE id = $1 LIMIT 1`, [booking.customer_id])
    : await runner.query(`SELECT id, kyc_verified FROM customers WHERE LOWER(email) = LOWER($1) LIMIT 1`, [
        booking.customer_email || "",
      ]);
  const custRow = custRes.rows[0] || null;
  const profRes = custRow
    ? await runner.query(
        `SELECT id, customer_type, status,
                TO_CHAR(dl_expiry_date, 'YYYY-MM-DD') AS dl_expiry_date,
                TO_CHAR(passport_expiry_date, 'YYYY-MM-DD') AS passport_expiry_date,
                idp_required,
                TO_CHAR(idp_expiry_date, 'YYYY-MM-DD') AS idp_expiry_date
         FROM customer_kyc_profiles
         WHERE customer_id = $1
         LIMIT 1`,
        [custRow.id]
      )
    : { rows: [] };
  const kycProfile = profRes.rows[0] || null;

  const eligibility = evaluateBookingHandoverKycEligibility({
    bookingStatus: "confirmed",
    nextStatus: "active",
    bookingReturnDate: booking.return_date,
    customerKycVerified: Boolean(custRow?.kyc_verified),
    kycProfile,
  });

  if (!eligibility.allowed && kycProfile?.id && adminActorId) {
    await writeKycAuditLog(runner, {
      profileId: kycProfile.id,
      actorId: adminActorId,
      actorRole: "admin",
      action: "handover_blocked",
      metadata: {
        booking_reference: booking.booking_reference,
        reason_code: eligibility.reasonCode,
      },
    }).catch(() => {});
  }

  return eligibility;
}

// POST /api/admin/bookings/:id/initiate-handover — Admin initiates handover (keeps booking Confirmed until customer GPS arrives)
app.post("/api/admin/bookings/:id/initiate-handover", noStoreMiddleware, requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database unavailable." });
    const { id } = req.params;

    const existing = await pool.query(
      `SELECT id, booking_reference, status, customer_id, customer_email, vehicle_name,
              TO_CHAR(return_date, 'YYYY-MM-DD') AS return_date
       FROM bookings
       WHERE id::text = $1 OR UPPER(booking_reference) = UPPER($1)
       LIMIT 1`,
      [id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Booking not found." });
    }
    const booking = existing.rows[0];
    if (String(booking.status || "").trim().toLowerCase() === "active") {
      return res.status(409).json({
        error: "This booking is already active.",
        code: "ALREADY_ACTIVE",
      });
    }
    if (String(booking.status || "").trim().toLowerCase() !== "confirmed") {
      return res.status(400).json({
        error: `Handover can only be initiated for a confirmed booking (current status: "${booking.status}").`,
      });
    }

    const eligibility = await verifyBookingKycForHandover(pool, booking, {
      adminActorId: req.adminUser.id,
    });
    if (!eligibility.allowed) {
      return res.status(409).json({
        error: eligibility.error,
        code: eligibility.code,
        reason: eligibility.reasonCode,
      });
    }

    const session = await initiateHandoverSessionForBooking(pool, {
      bookingId: booking.id,
      customerId: booking.customer_id || null,
      adminId: req.adminUser.id,
    });

    return res.json({
      success: true,
      bookingId: booking.id,
      bookingReference: booking.booking_reference,
      bookingStatus: booking.status,
      session: {
        id: session.id,
        status: session.status,
        consentStatus: session.consent_status,
        handoverInitiatedAt: session.handover_initiated_at,
        signalStatus: computeTrackingSignalStatus(session),
      },
    });
  } catch (err) {
    console.error("[POST /api/admin/bookings/:id/initiate-handover]", err.message);
    return res.status(503).json({ error: "Unable to initiate vehicle handover right now." });
  }
});

// GET /api/customer/tracking/active — Customer's pending handovers (awaiting GPS) + active rides
app.get("/api/customer/tracking/active", noStoreMiddleware, requireCustomerPortalAccess, async (req, res) => {
  try {
    if (!pool) return res.json({ pendingHandovers: [], activeRides: [], retentionDays: LOCATION_RETENTION_DAYS });
    const user = req.authUser;

    const [pendingRes, bookingsRes] = await Promise.all([
      pool.query(
        `SELECT b.id, b.booking_reference, b.vehicle_name, b.vehicle_slug, b.status,
                b.pickup_location, b.drop_location,
                TO_CHAR(b.pickup_date, 'YYYY-MM-DD') AS pickup_date,
                TO_CHAR(b.return_date, 'YYYY-MM-DD') AS return_date,
                b.pickup_time, b.return_time, b.customer_id,
                s.id AS session_id, s.status AS session_status, s.consent_status,
                s.handover_initiated_at, s.retention_days
         FROM bookings b
         INNER JOIN public.ride_tracking_sessions s ON s.booking_id = b.id
         WHERE LOWER(TRIM(b.status)) = 'confirmed'
           AND s.status = 'pending_handover'
           AND (b.customer_id = $1 OR LOWER(TRIM(b.customer_email)) = LOWER(TRIM($2)))
         ORDER BY s.handover_initiated_at DESC NULLS LAST, b.updated_at DESC`,
        [user.id, user.email || ""]
      ),
      pool.query(
        `SELECT b.id, b.booking_reference, b.vehicle_name, b.vehicle_slug, b.status,
                b.pickup_location, b.drop_location,
                TO_CHAR(b.pickup_date, 'YYYY-MM-DD') AS pickup_date,
                TO_CHAR(b.return_date, 'YYYY-MM-DD') AS return_date,
                b.pickup_time, b.return_time, b.customer_id,
                s.id AS session_id, s.status AS session_status, s.consent_status,
                s.consent_granted_at, s.started_at, s.last_lat, s.last_lng,
                s.last_accuracy_m, s.last_ping_at, s.retention_days
         FROM bookings b
         LEFT JOIN public.ride_tracking_sessions s ON s.booking_id = b.id
         WHERE LOWER(TRIM(b.status)) = 'active'
           AND (b.customer_id = $1 OR LOWER(TRIM(b.customer_email)) = LOWER(TRIM($2)))
         ORDER BY b.updated_at DESC`,
        [user.id, user.email || ""]
      ),
    ]);

    const pendingHandovers = pendingRes.rows.map((row) => ({
      bookingId: row.id,
      bookingReference: row.booking_reference,
      vehicleName: row.vehicle_name,
      pickupLocation: row.pickup_location,
      dropLocation: row.drop_location,
      pickupDate: row.pickup_date,
      returnDate: row.return_date,
      pickupTime: row.pickup_time,
      returnTime: row.return_time,
      session: {
        id: row.session_id,
        status: row.session_status,
        consentStatus: row.consent_status,
        handoverInitiatedAt: row.handover_initiated_at,
        retentionDays: row.retention_days ?? LOCATION_RETENTION_DAYS,
        signalStatus: computeTrackingSignalStatus({
          status: row.session_status,
          consent_status: row.consent_status,
          last_ping_at: null,
        }),
      },
    }));

    const activeRides = [];
    for (const b of bookingsRes.rows) {
      let session = b.session_id
        ? {
            id: b.session_id,
            status: b.session_status,
            consent_status: b.consent_status,
            consent_granted_at: b.consent_granted_at,
            started_at: b.started_at,
            last_lat: b.last_lat,
            last_lng: b.last_lng,
            last_accuracy_m: b.last_accuracy_m,
            last_ping_at: b.last_ping_at,
            retention_days: b.retention_days,
          }
        : null;
      if (!session) {
        session = await startTrackingSessionForBooking(pool, {
          bookingId: b.id,
          customerId: b.customer_id || user.id,
        });
      }
      activeRides.push({
        bookingId: b.id,
        bookingReference: b.booking_reference,
        vehicleName: b.vehicle_name,
        pickupLocation: b.pickup_location,
        dropLocation: b.drop_location,
        pickupDate: b.pickup_date,
        returnDate: b.return_date,
        pickupTime: b.pickup_time,
        returnTime: b.return_time,
        session: session
          ? {
              id: session.id,
              status: session.status,
              consentStatus: session.consent_status,
              consentGrantedAt: session.consent_granted_at,
              startedAt: session.started_at,
              lastLat: session.last_lat,
              lastLng: session.last_lng,
              lastAccuracyM: session.last_accuracy_m,
              lastPingAt: session.last_ping_at,
              retentionDays: session.retention_days ?? LOCATION_RETENTION_DAYS,
              signalStatus: computeTrackingSignalStatus(session),
            }
          : null,
      });
    }

    return res.json({ pendingHandovers, activeRides, retentionDays: LOCATION_RETENTION_DAYS });
  } catch (err) {
    console.error("[GET /api/customer/tracking/active]", err.message);
    return res.status(503).json({ error: "Unable to load active ride tracking status." });
  }
});

// POST /api/customer/tracking/:bookingId/activate — Atomic customer GPS-gated ride activation
app.post("/api/customer/tracking/:bookingId/activate", noStoreMiddleware, requireCustomerPortalAccess, async (req, res) => {
  if (!pool) return res.status(503).json({ error: "Database unavailable." });
  const user = req.authUser;
  const { bookingId } = req.params;

  if (req.body?.consentGranted !== true) {
    return res.status(400).json({
      error: "Explicit customer consent is required before enabling live location and starting the ride.",
      code: "CONSENT_REQUIRED",
    });
  }

  const validated = validateLocationPayload(req.body || {});
  if (!validated.valid) {
    return res.status(400).json({ error: validated.error, code: "INVALID_LOCATION" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const bookingRes = await client.query(
      `SELECT id, booking_reference, status, customer_id, customer_email, vehicle_name,
              TO_CHAR(return_date, 'YYYY-MM-DD') AS return_date
       FROM bookings
       WHERE id::text = $1 OR UPPER(booking_reference) = UPPER($1)
       LIMIT 1
       FOR UPDATE`,
      [bookingId]
    );
    const booking = bookingRes.rows[0];
    if (!booking) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Booking not found." });
    }
    if (!isBookingOwnedByCustomer(booking, user)) {
      await client.query("ROLLBACK");
      return res.status(403).json({ error: "Forbidden. You do not own this booking." });
    }

    const sessRes = await client.query(
      `SELECT * FROM public.ride_tracking_sessions WHERE booking_id = $1 LIMIT 1 FOR UPDATE`,
      [booking.id]
    );
    const session = sessRes.rows[0] || null;

    const currentStatus = String(booking.status || "").trim().toLowerCase();

    if (currentStatus === "active" && session?.status === "active") {
      await client.query("COMMIT");
      return res.json({
        success: true,
        alreadyActive: true,
        bookingId: booking.id,
        bookingReference: booking.booking_reference,
        bookingStatus: "active",
        session: {
          id: session.id,
          status: session.status,
          consentStatus: session.consent_status,
          lastPingAt: session.last_ping_at,
          signalStatus: computeTrackingSignalStatus(session),
        },
      });
    }

    if (currentStatus !== "confirmed") {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: `This booking cannot be started from status "${booking.status}".`,
        code: "INVALID_BOOKING_STATUS",
      });
    }

    if (!session || session.status !== "pending_handover") {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "Vehicle handover has not been initiated by Drive Your Dreams yet.",
        code: "HANDOVER_NOT_INITIATED",
      });
    }

    const eligibility = await verifyBookingKycForHandover(client, booking);
    if (!eligibility.allowed) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: eligibility.error,
        code: eligibility.code,
        reason: eligibility.reasonCode,
      });
    }

    await client.query(
      `UPDATE bookings
       SET status = 'active',
           updated_at = NOW()
       WHERE id = $1`,
      [booking.id]
    );

    const updSess = await client.query(
      `UPDATE public.ride_tracking_sessions
       SET status = 'active',
           consent_status = 'granted',
           consent_granted_at = COALESCE(consent_granted_at, NOW()),
           started_at = NOW(),
           ended_at = NULL,
           last_lat = $2,
           last_lng = $3,
           last_accuracy_m = $4,
           last_speed_mps = $5,
           last_heading = $6,
           last_ping_at = NOW(),
           expires_at = NOW() + ($7::int * INTERVAL '1 day'),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        session.id,
        validated.latitude,
        validated.longitude,
        validated.accuracy_m,
        validated.speed_mps,
        validated.heading,
        LOCATION_RETENTION_DAYS,
      ]
    );

    await client.query(
      `INSERT INTO public.ride_location_pings (
         session_id, booking_id, latitude, longitude, accuracy_m, speed_mps, heading, recorded_at, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW() + ($8::int * INTERVAL '1 day'))`,
      [
        session.id,
        booking.id,
        validated.latitude,
        validated.longitude,
        validated.accuracy_m,
        validated.speed_mps,
        validated.heading,
        LOCATION_RETENTION_DAYS,
      ]
    );

    await client.query("COMMIT");

    const activatedSession = updSess.rows[0];
    return res.json({
      success: true,
      alreadyActive: false,
      bookingId: booking.id,
      bookingReference: booking.booking_reference,
      bookingStatus: "active",
      session: {
        id: activatedSession.id,
        status: activatedSession.status,
        consentStatus: activatedSession.consent_status,
        lastPingAt: activatedSession.last_ping_at,
        signalStatus: computeTrackingSignalStatus(activatedSession),
      },
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if (err.code === "23P01") {
      return res.status(409).json({
        error: "Cannot activate this booking because another reservation overlaps these dates.",
        code: "BOOKING_CONFLICT",
      });
    }
    console.error("[POST /api/customer/tracking/:bookingId/activate]", err.message);
    return res.status(503).json({ error: "Unable to activate ride right now. Please try again." });
  } finally {
    client.release();
  }
});

// POST /api/customer/tracking/:bookingId/consent — Record explicit customer GPS consent for an active ride
app.post("/api/customer/tracking/:bookingId/consent", noStoreMiddleware, requireCustomerPortalAccess, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database unavailable." });
    const user = req.authUser;
    const { bookingId } = req.params;
    const consentStatus = String(req.body?.consentStatus || "").trim().toLowerCase();
    if (!["granted", "denied"].includes(consentStatus)) {
      return res.status(400).json({ error: "consentStatus must be 'granted' or 'denied'." });
    }

    const bookingRes = await pool.query(
      `SELECT id, booking_reference, status, customer_id, customer_email
       FROM bookings
       WHERE id::text = $1 OR UPPER(booking_reference) = UPPER($1)
       LIMIT 1`,
      [bookingId]
    );
    const booking = bookingRes.rows[0];
    if (!booking) return res.status(404).json({ error: "Booking not found." });
    if (!isBookingOwnedByCustomer(booking, user)) {
      return res.status(403).json({ error: "Forbidden. You do not own this booking." });
    }
    const bStatus = String(booking.status || "").trim().toLowerCase();
    if (bStatus === "confirmed" && consentStatus === "denied") {
      const updDenied = await pool.query(
        `UPDATE public.ride_tracking_sessions
         SET consent_status = 'denied',
             consent_granted_at = NULL,
             updated_at = NOW()
         WHERE booking_id = $1 AND status = 'pending_handover'
         RETURNING *`,
        [booking.id]
      );
      if (updDenied.rows.length === 0) {
        return res.status(409).json({
          error: "Handover has not been initiated for this booking.",
          code: "TRACKING_INACTIVE",
          trackingActive: false,
        });
      }
      return res.json({
        success: true,
        consentStatus: "denied",
        signalStatus: computeTrackingSignalStatus(updDenied.rows[0]),
      });
    }

    if (bStatus !== "active") {
      return res.status(409).json({
        error: "Location tracking is only available while your ride is officially active.",
        code: "TRACKING_INACTIVE",
        trackingActive: false,
      });
    }

    await startTrackingSessionForBooking(pool, {
      bookingId: booking.id,
      customerId: booking.customer_id || user.id,
    });

    const updated = await pool.query(
      `UPDATE public.ride_tracking_sessions
       SET consent_status = $2,
           consent_granted_at = CASE WHEN $2 = 'granted' THEN COALESCE(consent_granted_at, NOW()) ELSE NULL END,
           updated_at = NOW()
       WHERE booking_id = $1 AND status = 'active'
       RETURNING *`,
      [booking.id, consentStatus]
    );
    const session = updated.rows[0];
    return res.json({
      success: true,
      consentStatus: session?.consent_status || consentStatus,
      signalStatus: computeTrackingSignalStatus(session),
    });
  } catch (err) {
    console.error("[POST /api/customer/tracking/:bookingId/consent]", err.message);
    return res.status(503).json({ error: "Unable to record tracking consent right now." });
  }
});

// POST /api/customer/tracking/:bookingId/ping — Receive live GPS ping from customer's mobile browser
app.post("/api/customer/tracking/:bookingId/ping", noStoreMiddleware, requireCustomerPortalAccess, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database unavailable." });
    const user = req.authUser;
    const { bookingId } = req.params;

    const validated = validateLocationPayload(req.body || {});
    if (!validated.valid) {
      return res.status(400).json({ error: validated.error });
    }

    const bookingRes = await pool.query(
      `SELECT id, booking_reference, status, customer_id, customer_email
       FROM bookings
       WHERE id::text = $1 OR UPPER(booking_reference) = UPPER($1)
       LIMIT 1`,
      [bookingId]
    );
    const booking = bookingRes.rows[0];
    if (!booking) return res.status(404).json({ error: "Booking not found." });
    if (!isBookingOwnedByCustomer(booking, user)) {
      return res.status(403).json({ error: "Forbidden. You do not own this booking." });
    }
    if (String(booking.status || "").trim().toLowerCase() !== "active") {
      await stopTrackingSessionForBooking(pool, { bookingId: booking.id }).catch(() => {});
      return res.status(409).json({
        error: "Ride is no longer active. Location tracking has been stopped.",
        code: "TRACKING_INACTIVE",
        trackingActive: false,
      });
    }

    const sessRes = await pool.query(
      `SELECT * FROM public.ride_tracking_sessions WHERE booking_id = $1 LIMIT 1`,
      [booking.id]
    );
    const session = sessRes.rows[0];
    if (!session || session.status !== "active") {
      return res.status(409).json({
        error: "Tracking session is not active for this booking.",
        code: "TRACKING_INACTIVE",
        trackingActive: false,
      });
    }
    if (session.consent_status !== "granted") {
      return res.status(403).json({
        error: "Explicit customer location consent is required before sending GPS updates.",
        code: "CONSENT_REQUIRED",
      });
    }

    if (session.last_ping_at) {
      const elapsed = Date.now() - new Date(session.last_ping_at).getTime();
      if (Number.isFinite(elapsed) && elapsed < MIN_PING_INTERVAL_MS) {
        return res.json({
          success: true,
          throttled: true,
          trackingActive: true,
          lastPingAt: session.last_ping_at,
        });
      }
    }

    await pool.query(
      `INSERT INTO public.ride_location_pings (
         session_id, booking_id, latitude, longitude, accuracy_m, speed_mps, heading, recorded_at, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW() + ($8::int * INTERVAL '1 day'))`,
      [
        session.id,
        booking.id,
        validated.latitude,
        validated.longitude,
        validated.accuracy_m,
        validated.speed_mps,
        validated.heading,
        LOCATION_RETENTION_DAYS,
      ]
    );

    const updRes = await pool.query(
      `UPDATE public.ride_tracking_sessions
       SET last_lat = $2,
           last_lng = $3,
           last_accuracy_m = $4,
           last_speed_mps = $5,
           last_heading = $6,
           last_ping_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        session.id,
        validated.latitude,
        validated.longitude,
        validated.accuracy_m,
        validated.speed_mps,
        validated.heading,
      ]
    );

    return res.json({
      success: true,
      trackingActive: true,
      lastPingAt: updRes.rows[0]?.last_ping_at || new Date().toISOString(),
      signalStatus: computeTrackingSignalStatus(updRes.rows[0]),
    });
  } catch (err) {
    console.error("[POST /api/customer/tracking/:bookingId/ping]", err.message);
    return res.status(503).json({ error: "Unable to record location update right now." });
  }
});

// GET /api/admin/tracking/active — Admin-only view of all currently active tracked rides
app.get("/api/admin/tracking/active", noStoreMiddleware, requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.json({ activeRides: [], retentionDays: LOCATION_RETENTION_DAYS });

    // Opportunistically enforce 30-day ping retention (non-blocking)
    pruneExpiredLocationData(pool).catch(() => {});

    const [result, pendingRes] = await Promise.all([
      pool.query(
        `SELECT b.id AS booking_id, b.booking_reference, b.vehicle_name, b.vehicle_slug,
                b.customer_name, b.customer_phone, b.customer_email,
                b.pickup_location, b.drop_location,
                TO_CHAR(b.pickup_date, 'YYYY-MM-DD') AS pickup_date,
                TO_CHAR(b.return_date, 'YYYY-MM-DD') AS return_date,
                b.pickup_time, b.return_time, b.status AS booking_status,
                s.id AS session_id, s.status AS session_status, s.consent_status,
                s.consent_granted_at, s.started_at, s.ended_at,
                s.last_lat, s.last_lng, s.last_accuracy_m, s.last_speed_mps,
                s.last_heading, s.last_ping_at, s.retention_days
         FROM bookings b
         LEFT JOIN public.ride_tracking_sessions s ON s.booking_id = b.id
         WHERE LOWER(TRIM(b.status)) = 'active'
         ORDER BY s.last_ping_at DESC NULLS LAST, b.updated_at DESC`
      ),
      pool.query(
        `SELECT b.id AS booking_id, b.booking_reference, b.vehicle_name,
                b.customer_name, b.customer_phone, b.status AS booking_status,
                s.status AS session_status, s.consent_status, s.handover_initiated_at
         FROM bookings b
         INNER JOIN public.ride_tracking_sessions s ON s.booking_id = b.id
         WHERE LOWER(TRIM(b.status)) = 'confirmed' AND s.status = 'pending_handover'
         ORDER BY s.handover_initiated_at DESC NULLS LAST`
      ),
    ]);

    const activeRides = result.rows.map((row) => {
      const sessObj = row.session_id
        ? {
            status: row.session_status,
            consent_status: row.consent_status,
            last_ping_at: row.last_ping_at,
          }
        : { status: "active", consent_status: "pending", last_ping_at: null };
      return {
        bookingId: row.booking_id,
        bookingReference: row.booking_reference,
        vehicleName: row.vehicle_name,
        customerName: row.customer_name,
        customerPhone: row.customer_phone,
        pickupLocation: row.pickup_location,
        dropLocation: row.drop_location,
        pickupDate: row.pickup_date,
        returnDate: row.return_date,
        pickupTime: row.pickup_time,
        returnTime: row.return_time,
        consentStatus: row.consent_status || "pending",
        consentGrantedAt: row.consent_granted_at || null,
        startedAt: row.started_at || null,
        lastLat: row.last_lat !== null && row.last_lat !== undefined ? Number(row.last_lat) : null,
        lastLng: row.last_lng !== null && row.last_lng !== undefined ? Number(row.last_lng) : null,
        lastAccuracyM: row.last_accuracy_m !== null && row.last_accuracy_m !== undefined ? Number(row.last_accuracy_m) : null,
        lastSpeedMps: row.last_speed_mps !== null && row.last_speed_mps !== undefined ? Number(row.last_speed_mps) : null,
        lastHeading: row.last_heading !== null && row.last_heading !== undefined ? Number(row.last_heading) : null,
        lastPingAt: row.last_ping_at || null,
        retentionDays: row.retention_days ?? LOCATION_RETENTION_DAYS,
        signalStatus: computeTrackingSignalStatus(sessObj),
      };
    });

    const pendingHandovers = pendingRes.rows.map((row) => ({
      bookingId: row.booking_id,
      bookingReference: row.booking_reference,
      vehicleName: row.vehicle_name,
      customerName: row.customer_name,
      customerPhone: row.customer_phone,
      consentStatus: row.consent_status || "pending",
      handoverInitiatedAt: row.handover_initiated_at || null,
      signalStatus: computeTrackingSignalStatus({
        status: row.session_status,
        consent_status: row.consent_status,
        last_ping_at: null,
      }),
    }));

    return res.json({ activeRides, pendingHandovers, retentionDays: LOCATION_RETENTION_DAYS });
  } catch (err) {
    console.error("[GET /api/admin/tracking/active]", err.message);
    return res.status(503).json({ error: "Unable to load active live tracking sessions." });
  }
});

// GET /api/admin/tracking/:bookingId — Admin-only live position + recent trail for an active ride
app.get("/api/admin/tracking/:bookingId", noStoreMiddleware, requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database unavailable." });
    const { bookingId } = req.params;

    const bookingRes = await pool.query(
      `SELECT id, booking_reference, vehicle_name, customer_name, customer_phone, status,
              pickup_location, drop_location,
              TO_CHAR(pickup_date, 'YYYY-MM-DD') AS pickup_date,
              TO_CHAR(return_date, 'YYYY-MM-DD') AS return_date
       FROM bookings
       WHERE id::text = $1 OR UPPER(booking_reference) = UPPER($1)
       LIMIT 1`,
      [bookingId]
    );
    const booking = bookingRes.rows[0];
    if (!booking) return res.status(404).json({ error: "Booking not found." });
    if (booking.status !== "active") {
      return res.status(409).json({
        error: "Live location access is only permitted while a ride is officially active.",
        code: "TRACKING_INACTIVE",
        bookingStatus: booking.status,
      });
    }

    const sessRes = await pool.query(
      `SELECT * FROM public.ride_tracking_sessions WHERE booking_id = $1 LIMIT 1`,
      [booking.id]
    );
    const session = sessRes.rows[0] || null;
    const pingsRes = session
      ? await pool.query(
          `SELECT latitude, longitude, accuracy_m, speed_mps, heading, recorded_at
           FROM public.ride_location_pings
           WHERE session_id = $1 AND expires_at >= NOW()
           ORDER BY recorded_at DESC
           LIMIT 200`,
          [session.id]
        )
      : { rows: [] };

    const trail = pingsRes.rows.reverse().map((p) => ({
      lat: Number(p.latitude),
      lng: Number(p.longitude),
      accuracyM: p.accuracy_m !== null ? Number(p.accuracy_m) : null,
      speedMps: p.speed_mps !== null ? Number(p.speed_mps) : null,
      heading: p.heading !== null ? Number(p.heading) : null,
      recordedAt: p.recorded_at,
    }));

    return res.json({
      booking: {
        id: booking.id,
        bookingReference: booking.booking_reference,
        vehicleName: booking.vehicle_name,
        customerName: booking.customer_name,
        customerPhone: booking.customer_phone,
        pickupLocation: booking.pickup_location,
        dropLocation: booking.drop_location,
        pickupDate: booking.pickup_date,
        returnDate: booking.return_date,
        status: booking.status,
      },
      session: session
        ? {
            id: session.id,
            status: session.status,
            consentStatus: session.consent_status,
            consentGrantedAt: session.consent_granted_at,
            startedAt: session.started_at,
            lastLat: session.last_lat !== null ? Number(session.last_lat) : null,
            lastLng: session.last_lng !== null ? Number(session.last_lng) : null,
            lastAccuracyM: session.last_accuracy_m !== null ? Number(session.last_accuracy_m) : null,
            lastPingAt: session.last_ping_at,
            retentionDays: session.retention_days ?? LOCATION_RETENTION_DAYS,
            signalStatus: computeTrackingSignalStatus(session),
          }
        : null,
      trail,
      retentionDays: LOCATION_RETENTION_DAYS,
    });
  } catch (err) {
    console.error("[GET /api/admin/tracking/:bookingId]", err.message);
    return res.status(503).json({ error: "Unable to load ride tracking details." });
  }
});

// API 404 handler
app.all("/api/*", (req, res) => {
  res.status(404).json({ error: "API endpoint not found" });
});

// React Single Page Application (SPA) client-side routing fallback
app.get("*", (req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.sendFile(path.join(__dirname, "dist", "index.html"));
});

app.use((err, req, res, next) => {
  console.error("[ERROR]", err.message);
  res.status(500).json({ error: "Internal server error" });
});

if (!IS_VERCEL && !process.env.DYD_NO_LISTEN) {
  app.listen(PORT, () => {
    console.log(`[DYD] Server running on http://localhost:${PORT}`);
    console.log(`[DYD] Environment: ${process.env.NODE_ENV || "development"}`);
  });
}

export default app;
