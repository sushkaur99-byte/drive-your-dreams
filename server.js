import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { Pool } from "pg";
import { v4 as uuidv4 } from "uuid";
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

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);
app.use(cors({ origin: true, credentials: true }));
app.use(morgan("dev"));
app.use(express.json({ limit: "2mb" }));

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

// Supabase / PostgreSQL Pool
let pool = null;
if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim() !== "") {
  try {
    const dbUrl = process.env.DATABASE_URL.trim();
    const isLocalHost = /@(localhost|127\.0\.0\.1|::1)(:|\/)/i.test(dbUrl);
    const useSsl =
      process.env.PGSSLMODE === "disable"
        ? false
        : !isLocalHost || process.env.NODE_ENV === "production" || process.env.PGSSLMODE === "require";
    pool = new Pool({
      connectionString: dbUrl,
      ssl: useSsl
        ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === "true" }
        : false,
    });
    pool.on("connect", () => console.log("[DB] Connected to PostgreSQL / Supabase"));
    pool.on("error", (err) => console.error("[DB] Unexpected error on idle client", err.message));
  } catch (e) {
    console.warn("[DB] Pool initialization skipped:", e.message);
    pool = null;
  }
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
    code === "ECONNREFUSED" ||
    code === "ENOTFOUND" ||
    code === "ETIMEDOUT" ||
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
    `Base Rental: ${formatInr(pricing.baseRental)}`,
  ];

  if (pricing.additionalChargesTotal > 0) {
    lines.push(`Additional Charges: ${formatInr(pricing.additionalChargesTotal)}`);
  }
  if (pricing.taxAmount > 0) {
    lines.push(`${pricing.taxLabel} (${pricing.taxRatePercent}%): ${formatInr(pricing.taxAmount)}`);
  }

  lines.push(
    `Total Rental Charges: ${formatInr(pricing.totalRentalPayable)}`,
    `Refundable Security Deposit: ${depositLine}`,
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
      console.error("[GET /api/health] DB check failed:", err.message);
      return res.status(503).json({ status: "degraded", database: "unavailable" });
    }
  }
  res.json({ status: "ok", database: "in_memory_mode" });
});

// ============================================================================
// Authentication & Session Endpoints (Email + Password Only, HTTP-Only Cookies)
// ============================================================================

async function findCustomerByEmail(email) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) return null;
  if (pool) {
    try {
      const result = await pool.query(
        `SELECT id, full_name, email, phone, password_hash, role, kyc_verified, city, state, created_at
         FROM customers WHERE LOWER(email) = $1 LIMIT 1`,
        [normalized]
      );
      return result.rows[0] || null;
    } catch (err) {
      console.warn("[Auth] findCustomerByEmail fallback:", err.message);
    }
  }
  return fallbackCustomers.find((c) => String(c.email).toLowerCase() === normalized) || null;
}

async function createAuthSession(customerId, rememberMe = false) {
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + getSessionDurationMs(rememberMe));

  if (pool) {
    try {
      await pool.query(
        `INSERT INTO auth_sessions (customer_id, token_hash, remember_me, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [customerId, tokenHash, Boolean(rememberMe), expiresAt.toISOString()]
      );
      return { rawToken, expiresAt };
    } catch (err) {
      console.warn("[Auth] createAuthSession fallback:", err.message);
    }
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
  const cookies = parseCookies(req.headers.cookie || "");
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);

  if (pool) {
    try {
      const result = await pool.query(
        `SELECT c.id, c.full_name, c.email, c.phone, c.role, c.kyc_verified, c.city, c.state, c.created_at
         FROM auth_sessions s
         JOIN customers c ON c.id = s.customer_id
         WHERE s.token_hash = $1
           AND s.revoked_at IS NULL
           AND s.expires_at > NOW()
         LIMIT 1`,
        [tokenHash]
      );
      return result.rows[0] ? sanitizeUser(result.rows[0]) : null;
    } catch (err) {
      console.warn("[Auth] resolveAuthenticatedUser fallback:", err.message);
    }
  }

  const session = fallbackSessions.get(tokenHash);
  if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
    return null;
  }
  const customer = fallbackCustomers.find((c) => c.id === session.customer_id);
  return customer ? sanitizeUser(customer) : null;
}

// POST /api/auth/register
app.post("/api/auth/register", async (req, res) => {
  try {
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
             RETURNING id, full_name, email, phone, role, kyc_verified, city, state, created_at`,
            [existing.id, contactCheck.name, contactCheck.phone, passwordHash]
          );
          savedUser = result.rows[0];
        } else {
          const result = await pool.query(
            `INSERT INTO customers (full_name, email, phone, password_hash, role)
             VALUES ($1, $2, $3, $4, 'customer')
             RETURNING id, full_name, email, phone, role, kyc_verified, city, state, created_at`,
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
          id: "c-" + uuidv4().slice(0, 8),
          full_name: contactCheck.name,
          email: contactCheck.email,
          phone: contactCheck.phone,
          password_hash: passwordHash,
          role: "customer",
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

    res.status(201).json({
      success: true,
      user: sanitizeUser(savedUser),
      message: "Account created successfully. Welcome to Drive Your Dreams.",
    });
  } catch (err) {
    console.error("[POST /api/auth/register]", err.message);
    res.status(500).json({ error: "Unable to create account right now. Please try again." });
  }
});

// POST /api/auth/login
app.post("/api/auth/login", async (req, res) => {
  try {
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

    const { rawToken } = await createAuthSession(customer.id, Boolean(rememberMe));
    setSessionCookie(res, rawToken, Boolean(rememberMe));

    res.json({
      success: true,
      user: sanitizeUser(customer),
      message: "Signed in successfully.",
    });
  } catch (err) {
    console.error("[POST /api/auth/login]", err.message);
    res.status(500).json({ error: "Unable to sign in right now. Please try again." });
  }
});

// GET /api/auth/me
app.get("/api/auth/me", async (req, res) => {
  const user = await resolveAuthenticatedUser(req);
  if (!user) {
    return res.json({ authenticated: false, user: null });
  }
  res.json({ authenticated: true, user });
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
        try {
          await pool.query(
            `INSERT INTO password_reset_tokens (customer_id, email, code_hash, expires_at)
             VALUES ($1, $2, $3, $4)`,
            [customer.id, cleanEmail, codeHash, expiresAt.toISOString()]
          );
        } catch (err) {
          console.warn("[POST /api/auth/forgot-password] Fallback:", err.message);
          fallbackResetTokens.push({
            customer_id: customer.id,
            email: cleanEmail,
            code_hash: codeHash,
            expires_at: expiresAt.toISOString(),
            used_at: null,
          });
        }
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
    }

    res.json({
      success: true,
      message: "If an account exists for that email address, a 6-digit password reset code has been generated.",
      ...(devResetCode ? { devResetCode } : {}),
    });
  } catch (err) {
    console.error("[POST /api/auth/forgot-password]", err.message);
    res.status(500).json({ error: "Unable to process password reset request." });
  }
});

// POST /api/auth/reset-password
app.post("/api/auth/reset-password", async (req, res) => {
  try {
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
    console.error("[POST /api/auth/reset-password]", err.message);
    res.status(500).json({ error: "Unable to reset password right now." });
  }
});

// GET /api/auth/my-bookings (Protected — returns ONLY authenticated customer's actual bookings)
app.get("/api/auth/my-bookings", async (req, res) => {
  const user = await resolveAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({ error: "Authentication required. Please log in to view your bookings." });
  }

  if (pool) {
    try {
      const result = await pool.query(
        `SELECT id, booking_reference, vehicle_slug, vehicle_name,
                pickup_location, drop_location, pickup_date, return_date,
                pickup_time, return_time, rental_days, included_km, extra_km_rate,
                base_rental, additional_charges, tax_rate_percent, tax_amount,
                total_rental_payable, estimated_rental, security_deposit_amount,
                security_deposit_note, status, payment_status, created_at
         FROM bookings
         WHERE customer_id = $1 OR LOWER(customer_email) = $2
         ORDER BY created_at DESC`,
        [user.id, user.email.toLowerCase()]
      );
      return res.json({ bookings: result.rows });
    } catch (err) {
      console.warn("[GET /api/auth/my-bookings] Fallback:", err.message);
    }
  }

  const mine = fallbackBookings.filter(
    (b) => b.customer_id === user.id || String(b.customer_email || "").toLowerCase() === user.email.toLowerCase()
  );
  res.json({ bookings: mine });
});

// GET /api/locations/reverse-geocode (Free OpenStreetMap Nominatim proxy — no API key required)
app.get("/api/locations/reverse-geocode", async (req, res) => {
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
    if (!vehicle) {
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
    if (isDatabaseConnectivityError(err) || pool) {
      return res.status(503).json({ error: "Booking service is temporarily unavailable. Please try again shortly." });
    }
    res.status(500).json({ error: "Unable to calculate pricing quote right now." });
  }
});

// GET /api/vehicles (Supports date-range availability search)
app.get("/api/vehicles", async (req, res) => {
  try {
    const { featured, category, body_type, from, to, pickupTime, returnTime, onlyAvailable } = req.query;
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

    let resultList = allVehicles.map((v) => {
      const baseAvailable = v.is_available !== false;
      const hasConflict = window ? blockedIds.has(String(v.id)) || blockedSlugs.has(String(v.slug)) : false;
      const availableForDates = baseAvailable && !hasConflict;
      return {
        ...v,
        daily_price: Number(v.daily_price),
        km_per_day: Number(v.km_per_day),
        extra_km_rate: Number(v.extra_km_rate),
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
    if (!vehicle) {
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
    if (!vehicle) {
      return res.status(404).json({ error: "Vehicle not found" });
    }
    res.json({ vehicle });
  } catch (err) {
    console.error("[GET /api/vehicles/:slug]", err.message);
    res.status(503).json({ error: "Vehicle service is temporarily unavailable. Please try again shortly." });
  }
});

// POST /api/vehicles (Fleet Management: Add vehicle)
app.post("/api/vehicles", async (req, res) => {
  try {
    if (!req.body?.name) {
      return res.status(400).json({ error: "Vehicle name is required" });
    }
    const slug = req.body.slug || String(req.body.name).toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const newVehicle = {
      id: "v-" + uuidv4().slice(0, 6),
      slug,
      name: String(req.body.name).trim(),
      variant: req.body.variant || "Standard",
      year: Number(req.body.year) || new Date().getFullYear(),
      category: req.body.category || "SUV & Family",
      body_type: req.body.body_type || "SUV",
      fuel: req.body.fuel || "Diesel",
      transmission: req.body.transmission || "Automatic",
      seats: Number(req.body.seats) || 5,
      daily_price: Number(req.body.daily_price) || 5000,
      km_per_day: Number(req.body.km_per_day) || 220,
      extra_km_rate: Number(req.body.extra_km_rate) || 20,
      security_deposit: req.body.security_deposit != null ? Number(req.body.security_deposit) : null,
      deposit_note: req.body.deposit_note || "To be discussed manually",
      engine: req.body.engine || "2.0L Engine",
      mileage: req.body.mileage || "15 km/l",
      is_available: true,
      is_featured: false,
      image_primary: req.body.image_primary || "/images/vehicles/mahindra-scorpio-n/primary.jpg",
    };

    if (pool) {
      try {
        const result = await pool.query(
          `INSERT INTO vehicles (
            slug, name, variant, year, category, body_type, fuel, transmission, seats,
            daily_price, km_per_day, extra_km_rate, security_deposit, deposit_note,
            engine, mileage, image_primary, is_available, is_featured
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
          RETURNING *`,
          [
            newVehicle.slug, newVehicle.name, newVehicle.variant, newVehicle.year,
            newVehicle.category, newVehicle.body_type, newVehicle.fuel, newVehicle.transmission,
            newVehicle.seats, newVehicle.daily_price, newVehicle.km_per_day, newVehicle.extra_km_rate,
            newVehicle.security_deposit, newVehicle.deposit_note, newVehicle.engine, newVehicle.mileage,
            newVehicle.image_primary, newVehicle.is_available, newVehicle.is_featured,
          ]
        );
        return res.status(201).json({ success: true, vehicle: result.rows[0] });
      } catch (err) {
        console.warn("[POST /api/vehicles] DB fallback:", err.message);
      }
    }

    fallbackVehicles.unshift(newVehicle);
    res.status(201).json({ success: true, vehicle: newVehicle });
  } catch (err) {
    res.status(500).json({ error: "Failed to add vehicle" });
  }
});

// PUT /api/vehicles/:slug (Fleet Management: Update vehicle pricing & availability)
app.put("/api/vehicles/:slug", async (req, res) => {
  const slug = req.params.slug;

  if (pool) {
    try {
      const result = await pool.query(
        `UPDATE vehicles SET
          daily_price = COALESCE($2, daily_price),
          km_per_day = COALESCE($3, km_per_day),
          extra_km_rate = COALESCE($4, extra_km_rate),
          is_available = COALESCE($5, is_available),
          security_deposit = COALESCE($6, security_deposit),
          deposit_note = COALESCE($7, deposit_note),
          updated_at = NOW()
        WHERE slug = $1 RETURNING *`,
        [
          slug,
          req.body.daily_price !== undefined ? Number(req.body.daily_price) : null,
          req.body.km_per_day !== undefined ? Number(req.body.km_per_day) : null,
          req.body.extra_km_rate !== undefined ? Number(req.body.extra_km_rate) : null,
          req.body.is_available !== undefined ? Boolean(req.body.is_available) : null,
          req.body.security_deposit !== undefined ? Number(req.body.security_deposit) : null,
          req.body.deposit_note ?? null,
        ]
      );
      if (result.rows.length > 0) {
        return res.json({ success: true, vehicle: result.rows[0] });
      }
    } catch (err) {
      console.warn("[PUT /api/vehicles/:slug] DB fallback:", err.message);
    }
  }

  const index = fallbackVehicles.findIndex((v) => v.slug === slug);
  if (index === -1) {
    return res.status(404).json({ error: "Vehicle not found" });
  }

  fallbackVehicles[index] = {
    ...fallbackVehicles[index],
    ...req.body,
    daily_price: req.body.daily_price !== undefined ? Number(req.body.daily_price) : fallbackVehicles[index].daily_price,
    is_available: req.body.is_available !== undefined ? Boolean(req.body.is_available) : fallbackVehicles[index].is_available,
  };

  res.json({ success: true, vehicle: fallbackVehicles[index] });
});

// DELETE /api/vehicles/:slug
app.delete("/api/vehicles/:slug", async (req, res) => {
  const slug = req.params.slug;
  if (pool) {
    try {
      await pool.query("UPDATE vehicles SET is_available = FALSE, updated_at = NOW() WHERE slug = $1", [slug]);
    } catch (err) {
      console.warn("[DELETE /api/vehicles/:slug] DB fallback:", err.message);
    }
  }
  const index = fallbackVehicles.findIndex((v) => v.slug === slug);
  if (index !== -1) {
    fallbackVehicles.splice(index, 1);
  }
  res.json({ success: true, message: "Vehicle removed" });
});

// ============================================================================
// POST /api/bookings — Authoritative, Concurrency-Safe Booking Creation
// ============================================================================
app.post("/api/bookings", async (req, res) => {
  try {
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
        if (!vehicle) {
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

        // Upsert customer safely without overwriting KYC fields
        const customerResult = await client.query(
          `INSERT INTO customers (full_name, email, phone)
           VALUES ($1, $2, $3)
           ON CONFLICT (email) DO UPDATE SET
             full_name = EXCLUDED.full_name,
             phone = COALESCE(EXCLUDED.phone, customers.phone),
             updated_at = NOW()
           RETURNING id`,
          [customerCheck.name, customerCheck.email, customerCheck.phone]
        );
        const customerId = customerResult.rows[0]?.id || null;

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
            whatsapp_message, status, payment_status
          ) VALUES (
            $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,'confirmed','pending_offline'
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
          ]
        );

        await client.query("COMMIT");

        if (idempotencyKey) {
          recentIdempotencyKeys.set(idempotencyKey, {
            createdAt: Date.now(),
            bookingReference: insertResult.rows[0]?.booking_reference || bookingReference,
          });
        }

        return res.status(201).json({
          success: true,
          booking: insertResult.rows[0],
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
          id: "c-" + uuidv4().slice(0, 8),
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
        id: "b-" + uuidv4().slice(0, 8),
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
        payment_status: "pending_offline",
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
    if (isDatabaseConnectivityError(err) || pool) {
      return res.status(503).json({ error: "Booking service is temporarily unavailable. Please try again shortly." });
    }
    res.status(500).json({ error: "Failed to create booking. Please try again." });
  }
});

// GET /api/bookings/:reference (Safe booking reference lookup with masked PII)
app.get("/api/bookings/:reference", async (req, res) => {
  const ref = String(req.params.reference || "").trim().toUpperCase();
  let booking = null;

  if (pool) {
    try {
      const result = await pool.query(
        `SELECT booking_reference, vehicle_slug, vehicle_name, pickup_location, drop_location,
                pickup_address, drop_address,
                pickup_date, return_date, pickup_time, return_time, pickup_at, return_at,
                rental_days, included_km, extra_km_rate, base_rental, additional_charges,
                tax_rate_percent, tax_amount, total_rental_payable, estimated_rental,
                security_deposit_amount, security_deposit_note, pricing_breakdown,
                status, payment_status, customer_name, customer_email, customer_phone, created_at
         FROM bookings WHERE UPPER(booking_reference) = $1 LIMIT 1`,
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

  res.json({
    booking: {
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
      security_deposit_amount: booking.security_deposit_amount != null ? Number(booking.security_deposit_amount) : null,
      security_deposit_note: booking.security_deposit_note || "To be discussed manually",
      pricing_breakdown: booking.pricing_breakdown || null,
      status: booking.status,
      payment_status: booking.payment_status,
      customer_name: booking.customer_name,
      customer_email_masked: maskEmail(booking.customer_email),
      customer_phone_masked: maskPhone(booking.customer_phone),
      created_at: booking.created_at,
    },
  });
});

// PATCH /api/bookings/:id/status (Update booking status; cancelling releases dates)
app.patch("/api/bookings/:id/status", async (req, res) => {
  const { id } = req.params;
  const { status } = req.body || {};
  const allowedStatuses = ["enquiry", "pending", "confirmed", "active", "completed", "cancelled"];
  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ error: `Invalid status. Allowed: ${allowedStatuses.join(", ")}` });
  }

  if (pool) {
    try {
      const result = await pool.query(
        `UPDATE bookings SET status = $2, updated_at = NOW()
         WHERE id::text = $1 OR UPPER(booking_reference) = UPPER($1)
         RETURNING id, booking_reference, status, updated_at`,
        [id, status]
      );
      if (result.rows.length > 0) {
        return res.json({ success: true, booking: result.rows[0] });
      }
    } catch (err) {
      console.warn("[PATCH /api/bookings/:id/status] Fallback:", err.message);
    }
  }

  const found = fallbackBookings.find(
    (b) => b.id === id || String(b.booking_reference).toUpperCase() === String(id).toUpperCase()
  );
  if (!found) {
    return res.status(404).json({ error: "Booking not found." });
  }
  found.status = status;
  res.json({ success: true, booking: found });
});

// GET /api/bookings (Dashboard list — never exposes private KYC documents)
app.get("/api/bookings", async (req, res) => {
  if (pool) {
    try {
      const result = await pool.query(
        `SELECT id, booking_reference, customer_id, vehicle_id, vehicle_slug,
                customer_name, customer_email, customer_phone, vehicle_name,
                pickup_location, drop_location, pickup_address, drop_address,
                pickup_date, return_date,
                pickup_time, return_time, pickup_at, return_at,
                rental_days, included_km, estimated_rental, extra_km_rate,
                base_rental, additional_charges, tax_rate_percent, tax_amount,
                total_rental_payable, security_deposit_amount, security_deposit_note,
                status, payment_status, created_at
         FROM bookings ORDER BY created_at DESC`
      );
      return res.json({ bookings: result.rows });
    } catch (err) {
      console.warn("[GET /api/bookings] Fallback engaged:", err.message);
    }
  }
  res.json({ bookings: fallbackBookings });
});

// GET /api/customers (Explicitly excludes all private KYC document URLs & numbers)
app.get("/api/customers", async (req, res) => {
  if (pool) {
    try {
      const result = await pool.query(
        `SELECT id, full_name, email, phone, city, state, kyc_verified, created_at
         FROM customers ORDER BY created_at DESC`
      );
      return res.json({ customers: result.rows });
    } catch (err) {
      console.warn("[GET /api/customers] Fallback engaged:", err.message);
    }
  }
  res.json({
    customers: fallbackCustomers.map((c) => ({
      id: c.id,
      full_name: c.full_name,
      email: c.email,
      phone: c.phone,
      city: c.city,
      state: c.state,
      kyc_verified: Boolean(c.kyc_verified),
      created_at: c.created_at,
    })),
  });
});

// GET /api/stats (Real statistics — no fabricated offsets)
app.get("/api/stats", async (req, res) => {
  if (pool) {
    try {
      const [bookingsRes, vehiclesRes, customersRes] = await Promise.all([
        pool.query(
          `SELECT COUNT(*)::int AS count,
                  COALESCE(SUM(COALESCE(total_rental_payable, estimated_rental)), 0)::numeric AS revenue
           FROM bookings WHERE status <> 'cancelled'`
        ),
        pool.query("SELECT COUNT(*)::int AS active FROM vehicles WHERE is_available = TRUE"),
        pool.query("SELECT COUNT(*)::int AS count FROM customers"),
      ]);
      return res.json({
        totalBookings: bookingsRes.rows[0]?.count || 0,
        totalRevenue: Number(bookingsRes.rows[0]?.revenue || 0),
        activeFleet: vehiclesRes.rows[0]?.active || 0,
        totalCustomers: customersRes.rows[0]?.count || 0,
      });
    } catch (err) {
      console.warn("[GET /api/stats] Fallback engaged:", err.message);
    }
  }

  const validBookings = fallbackBookings.filter((b) => b.status !== "cancelled");
  const totalRevenue = validBookings.reduce(
    (sum, b) => sum + (Number(b.total_rental_payable ?? b.estimated_rental) || 0),
    0
  );
  res.json({
    totalBookings: validBookings.length,
    totalRevenue,
    activeFleet: fallbackVehicles.filter((v) => v.is_available).length,
    totalCustomers: fallbackCustomers.length,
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

// POST /api/testimonials
app.post("/api/testimonials", async (req, res) => {
  const { customerName, initials, quote, serviceCategory, location, rating, verifiedBooking } = req.body;
  if (!customerName || !quote || !serviceCategory || !location) {
    return res.status(400).json({ error: "Missing required testimonial fields" });
  }

  const clampedRating = Math.min(5, Math.max(1, Number(rating) || 5));
  const cleanInitials = (initials && String(initials).trim().slice(0, 4).toUpperCase()) || computeInitials(customerName);
  const newId = uuidv4();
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

// PUT /api/testimonials/:id
app.put("/api/testimonials/:id", async (req, res) => {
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

// DELETE /api/testimonials/:id
app.delete("/api/testimonials/:id", async (req, res) => {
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

app.listen(PORT, () => {
  console.log(`[DYD] Server running on http://localhost:${PORT}`);
  console.log(`[DYD] Environment: ${process.env.NODE_ENV || "development"}`);
});

export default app;
