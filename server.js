import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { Pool } from "pg";
import { v4 as uuidv4 } from "uuid";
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
import {
  createRazorpayOrder,
  createRazorpayRefund,
  getRazorpayConfig,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from "./server/integrations/razorpay.js";
import { getEmailConfig } from "./server/integrations/email.js";
import { getWhatsAppConfig } from "./server/integrations/whatsapp.js";
import {
  notifyBookingCancelled,
  notifyBookingCreated,
  notifyOnlinePaymentCaptured,
  notifyPasswordReset,
  notifyRefundUpdate,
  notifyVehicleApprovalDecision,
  notifyVendorApplication,
  notifyVendorPayoutSettled,
  notifyVendorStatusDecision,
  notifyWelcomeRegistration,
} from "./server/integrations/notifications.js";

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

// Phase 7: Razorpay Webhook MUST receive exact raw body bytes BEFORE express.json() parses it.
app.post(
  "/api/webhooks/razorpay",
  express.raw({ type: "application/json", limit: "2mb" }),
  async (req, res) => {
    try {
      const signature = String(req.headers["x-razorpay-signature"] || "").trim();
      const rawBody = req.body;
      const isValidSig = verifyWebhookSignature({ rawBody, signature });

      let parsed = null;
      try {
        parsed = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "{}"));
      } catch {
        return res.status(400).json({ error: "Invalid JSON webhook payload." });
      }

      const eventType = String(parsed?.event || "unknown").slice(0, 80);
      const entity =
        parsed?.payload?.payment?.entity ||
        parsed?.payload?.refund?.entity ||
        parsed?.payload?.order?.entity ||
        {};
      const headerEventId = String(req.headers["x-razorpay-event-id"] || "").trim();
      const eventId = (headerEventId || `${eventType}:${entity.id || uuidv4()}`).slice(0, 140);

      if (!isValidSig) {
        if (pool) {
          await pool
            .query(
              `INSERT INTO webhook_events (provider, event_id, event_type, signature_valid, processed, error_message)
               VALUES ('razorpay', $1, $2, FALSE, FALSE, 'Invalid webhook signature')
               ON CONFLICT (event_id) DO NOTHING`,
              [`invalid:${uuidv4()}`, eventType]
            )
            .catch(() => {});
        }
        return res.status(400).json({ error: "Invalid Razorpay webhook signature." });
      }

      if (!pool) {
        return res.status(503).json({ error: "Database connection required for webhook processing." });
      }

      // Idempotent deduplication via UNIQUE(event_id)
      const ins = await pool.query(
        `INSERT INTO webhook_events (provider, event_id, event_type, signature_valid, processed, payload)
         VALUES ('razorpay', $1, $2, TRUE, FALSE, $3)
         ON CONFLICT (event_id) DO NOTHING
         RETURNING id`,
        [eventId, eventType, JSON.stringify(parsed)]
      );
      if (ins.rows.length === 0) {
        return res.status(200).json({ received: true, duplicate: true });
      }
      const webhookRowId = ins.rows[0].id;

      try {
        if (eventType === "payment.captured") {
          const orderId = entity.order_id;
          const paymentId = entity.id;
          const method = entity.method || null;
          const capturedPaise = Number(entity.amount || 0);

          const client = await pool.connect();
          let capturedBooking = null;
          try {
            await client.query("BEGIN");
            const txRes = await client.query(
              `SELECT * FROM payment_transactions WHERE provider_order_id = $1 FOR UPDATE`,
              [orderId]
            );
            if (txRes.rows.length > 0) {
              const tx = txRes.rows[0];
              if (tx.status !== "captured" && tx.status !== "refunded") {
                if (capturedPaise > 0 && capturedPaise !== Number(tx.amount_paise)) {
                  throw new Error(`Captured amount mismatch: expected ${tx.amount_paise}, got ${capturedPaise}`);
                }
                await client.query(
                  `UPDATE payment_transactions
                   SET provider_payment_id = COALESCE(provider_payment_id, $2),
                       status = 'captured',
                       payment_method = COALESCE($3, payment_method),
                       raw_payload = $4,
                       updated_at = NOW()
                   WHERE id = $1`,
                  [tx.id, paymentId, method, JSON.stringify(entity)]
                );
                const bUpd = await client.query(
                  `UPDATE bookings
                   SET status = CASE WHEN status IN ('enquiry','pending') THEN 'confirmed' ELSE status END,
                       payment_status = 'paid_online',
                       payment_expires_at = NULL,
                       updated_at = NOW()
                   WHERE id = $1
                   RETURNING *`,
                  [tx.booking_id]
                );
                capturedBooking = bUpd.rows[0] || null;
              }
            }
            await client.query("COMMIT");
          } catch (txErr) {
            await client.query("ROLLBACK").catch(() => {});
            throw txErr;
          } finally {
            client.release();
          }

          if (capturedBooking) {
            notifyOnlinePaymentCaptured(pool, {
              booking: capturedBooking,
              paymentId,
              amountPaise: capturedPaise || Math.round(Number(capturedBooking.total_rental_payable) * 100),
            }).catch(() => {});
          }
        } else if (eventType === "payment.failed") {
          const orderId = entity.order_id;
          const paymentId = entity.id;
          const reason = entity.error_description || entity.error_reason || "Payment failed";
          const txRes = await pool.query(
            `UPDATE payment_transactions
             SET provider_payment_id = COALESCE(provider_payment_id, $2),
                 status = CASE WHEN status IN ('captured','refund_pending','refunded') THEN status ELSE 'failed' END,
                 failure_reason = $3,
                 raw_payload = $4,
                 updated_at = NOW()
             WHERE provider_order_id = $1
             RETURNING booking_id, status`,
            [orderId, paymentId, reason, JSON.stringify(entity)]
          );
          if (txRes.rows[0] && txRes.rows[0].status === "failed") {
            await pool.query(
              `UPDATE bookings
               SET payment_status = CASE WHEN payment_status IN ('paid_online','paid_cash','paid_transfer','refunded') THEN payment_status ELSE 'payment_failed' END,
                   updated_at = NOW()
               WHERE id = $1`,
              [txRes.rows[0].booking_id]
            );
          }
        } else if (eventType === "refund.processed" || eventType === "refund.failed") {
          const refundId = entity.id;
          const paymentId = entity.payment_id;
          const isProcessed = eventType === "refund.processed";
          const nextTxStatus = isProcessed ? "refunded" : "refund_failed";
          const txRes = await pool.query(
            `UPDATE payment_transactions
             SET provider_refund_id = COALESCE(provider_refund_id, $2),
                 status = $3,
                 raw_payload = $4,
                 updated_at = NOW()
             WHERE provider_payment_id = $1 OR provider_refund_id = $2
             RETURNING booking_id, amount_paise, refund_amount_paise`,
            [paymentId, refundId, nextTxStatus, JSON.stringify(entity)]
          );
          if (txRes.rows[0]) {
            const bRes = await pool.query(
              `UPDATE bookings
               SET payment_status = $2, updated_at = NOW()
               WHERE id = $1
               RETURNING *`,
              [txRes.rows[0].booking_id, isProcessed ? "refunded" : "paid_online"]
            );
            if (bRes.rows[0]) {
              notifyRefundUpdate(pool, {
                booking: bRes.rows[0],
                status: isProcessed ? "refunded" : "refund_failed",
                refundId,
                amountPaise: txRes.rows[0].refund_amount_paise || txRes.rows[0].amount_paise,
              }).catch(() => {});
            }
          }
        }

        await pool.query("UPDATE webhook_events SET processed = TRUE WHERE id = $1", [webhookRowId]);
        return res.status(200).json({ received: true, processed: true });
      } catch (procErr) {
        await pool
          .query("UPDATE webhook_events SET error_message = $2 WHERE id = $1", [
            webhookRowId,
            String(procErr.message || "Processing error").slice(0, 500),
          ])
          .catch(() => {});
        console.error("[POST /api/webhooks/razorpay]", procErr.message);
        return res.status(500).json({ error: "Webhook processing failed." });
      }
    } catch (err) {
      console.error("[POST /api/webhooks/razorpay]", err.message);
      res.status(500).json({ error: "Webhook handler error." });
    }
  }
);

app.use(express.json({ limit: "8mb" }));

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

const PENDING_PAYMENT_HOLD_MINUTES = 20;

/**
 * Safely expires unpaid online-payment holds whose payment_expires_at has passed.
 * Never touches offline bookings (payment_expires_at IS NULL) or paid bookings.
 */
async function releaseExpiredPendingPaymentBookings() {
  if (!pool) return 0;
  try {
    const res = await pool.query(
      `UPDATE bookings
       SET status = 'cancelled',
           payment_status = 'payment_expired',
           updated_at = NOW()
       WHERE status = 'pending'
         AND payment_status = 'pending_online'
         AND payment_expires_at IS NOT NULL
         AND payment_expires_at <= NOW()
       RETURNING id, booking_reference`
    );
    return res.rows.length;
  } catch (err) {
    console.warn("[releaseExpiredPendingPaymentBookings]", err.message);
    return 0;
  }
}

// Background safety sweep every 60 seconds (unref so clean process shutdown isn't blocked)
const expirySweepTimer = setInterval(() => {
  releaseExpiredPendingPaymentBookings().catch(() => {});
}, 60 * 1000);
if (typeof expirySweepTimer.unref === "function") expirySweepTimer.unref();

/**
 * Verifies that the caller is authorized to initiate or verify payment for a booking.
 * - Authenticated user must match booking.customer_id or booking.customer_email (or be admin).
 * - Guest booking (unregistered customer without password_hash) must provide matching customerEmail.
 */
async function verifyBookingPaymentOwnership(req, booking, suppliedEmail) {
  const authUser = await resolveAuthenticatedUser(req).catch(() => null);
  if (authUser) {
    if (authUser.role === "admin") return { authorized: true, authUser };
    const matchesId = booking.customer_id && String(booking.customer_id) === String(authUser.id);
    const matchesEmail =
      booking.customer_email && String(booking.customer_email).toLowerCase() === String(authUser.email).toLowerCase();
    if (matchesId || matchesEmail) return { authorized: true, authUser };
    return { authorized: false, status: 403, error: "You are not authorized to access payment for this booking." };
  }

  // Unauthenticated caller: only allowed for guest bookings (no registered password_hash) with exact matching email
  const cleanSupplied = String(suppliedEmail || "").trim().toLowerCase();
  if (!cleanSupplied || cleanSupplied !== String(booking.customer_email || "").trim().toLowerCase()) {
    return { authorized: false, status: 401, error: "Authentication or matching booking email is required." };
  }
  if (pool && booking.customer_id) {
    const cRes = await pool.query("SELECT password_hash FROM customers WHERE id = $1 LIMIT 1", [booking.customer_id]);
    if (cRes.rows[0]?.password_hash) {
      return {
        authorized: false,
        status: 401,
        error: "This booking belongs to a registered account. Please sign in to complete payment.",
      };
    }
  }
  return { authorized: true, authUser: null };
}

// POST /api/auth/register
app.post("/api/auth/register", async (req, res) => {
  try {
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

    notifyWelcomeRegistration(pool, {
      email: savedUser.email,
      name: savedUser.full_name,
      customerId: savedUser.id,
    }).catch(() => {});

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
    console.error("[POST /api/auth/login]", err.message);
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

      notifyPasswordReset(pool, {
        email: cleanEmail,
        name: customer.full_name,
        code,
      }).catch(() => {});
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
    console.error("[POST /api/auth/reset-password]", err.message);
    res.status(500).json({ error: "Unable to reset password right now." });
  }
});

// GET /api/auth/my-bookings (Protected — returns ONLY authenticated customer's actual bookings)
app.get("/api/auth/my-bookings", async (req, res) => {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: "Authentication required. Please log in to view your bookings." });
    }

    if (pool) {
      const result = await pool.query(
        `SELECT id, booking_reference, vehicle_slug, vehicle_name,
                pickup_location, drop_location, pickup_address, drop_address,
                pickup_date, return_date, pickup_time, return_time,
                rental_days, included_km, extra_km_rate,
                base_rental, additional_charges, tax_rate_percent, tax_amount,
                total_rental_payable, estimated_rental, security_deposit_amount,
                security_deposit_note, whatsapp_message, status, payment_status, created_at
         FROM bookings
         WHERE customer_id = $1 OR LOWER(customer_email) = $2
         ORDER BY created_at DESC`,
        [user.id, user.email.toLowerCase()]
      );
      return res.json({ bookings: result.rows });
    }

    const mine = fallbackBookings.filter(
      (b) => b.customer_id === user.id || String(b.customer_email || "").toLowerCase() === user.email.toLowerCase()
    );
    res.json({ bookings: mine });
  } catch (err) {
    console.error("[GET /api/auth/my-bookings]", err.message);
    res.status(503).json({ error: "Unable to load your bookings right now. Please try again shortly." });
  }
});

// PATCH /api/auth/profile (Protected — customer updates ONLY their own contact profile)
app.patch("/api/auth/profile", async (req, res) => {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: "Authentication required. Please log in to update your profile." });
    }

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
app.post("/api/auth/my-bookings/:reference/cancel", async (req, res) => {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: "Authentication required. Please log in to manage your bookings." });
    }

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
        `UPDATE bookings SET status = 'cancelled', payment_expires_at = NULL, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [current.id]
      );
      if (updated.rows[0]) {
        notifyBookingCancelled(pool, { booking: updated.rows[0], reason: "Cancelled by customer" }).catch(() => {});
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
    if (isDatabaseConnectivityError(err) || pool) {
      return res.status(503).json({ error: "Booking service is temporarily unavailable. Please try again shortly." });
    }
    res.status(500).json({ error: "Unable to calculate pricing quote right now." });
  }
});

// GET /api/vehicles (Supports date-range availability search)
app.get("/api/vehicles", async (req, res) => {
  try {
    await releaseExpiredPendingPaymentBookings();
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

    let resultList = allVehicles
      .filter((v) => isVehiclePubliclyVisible(v))
      .map((v) => {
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
    await releaseExpiredPendingPaymentBookings();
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
    res.json({ vehicle });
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
    const slug = baseSlug || `vehicle-${uuidv4().slice(0, 6)}`;

    const newVehicle = {
      id: "v-" + uuidv4().slice(0, 6),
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
        pool
          .query("SELECT * FROM vendors WHERE id = $1 LIMIT 1", [updatedCar.vendor_id])
          .then((vnRes) => {
            if (vnRes.rows[0]) {
              return notifyVehicleApprovalDecision(pool, { vendor: vnRes.rows[0], vehicle: updatedCar });
            }
          })
          .catch(() => {});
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
      paymentMode = "offline",
    } = req.body || {};
    const isOnlinePaymentIntent = String(paymentMode || "offline").trim().toLowerCase() === "online";
    await releaseExpiredPendingPaymentBookings();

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

        const initialBookingStatus = isOnlinePaymentIntent ? "pending" : "confirmed";
        const initialPaymentStatus = isOnlinePaymentIntent ? "pending_online" : "pending_offline";
        const paymentExpiresAt = isOnlinePaymentIntent
          ? new Date(Date.now() + PENDING_PAYMENT_HOLD_MINUTES * 60 * 1000).toISOString()
          : null;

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
            whatsapp_message, status, payment_status, payment_expires_at
          ) VALUES (
            $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38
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
            paymentExpiresAt,
          ]
        );

        await client.query("COMMIT");

        const savedBooking = insertResult.rows[0];
        notifyBookingCreated(pool, { booking: savedBooking }).catch(() => {});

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
          message: isOnlinePaymentIntent
            ? "Reservation held for 20 minutes. Please complete online payment to confirm."
            : "Booking confirmed and saved. You may also share your reference on WhatsApp for handover coordination.",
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
    const allowedPayments = [
      "pending_offline",
      "pending_online",
      "paid_cash",
      "paid_transfer",
      "paid_online",
      "refund_pending",
      "refunded",
      "payment_failed",
      "payment_expired",
    ];

    if (status !== undefined && !allowedStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Allowed: ${allowedStatuses.join(", ")}` });
    }
    if (payment_status !== undefined && !allowedPayments.includes(payment_status)) {
      return res.status(400).json({ error: `Invalid payment_status. Allowed: ${allowedPayments.join(", ")}` });
    }
    if (status === undefined && payment_status === undefined) {
      return res.status(400).json({ error: "Provide status or payment_status to update." });
    }

    if (pool) {
      const existing = await pool.query(
        `SELECT id, booking_reference, status, payment_status
         FROM bookings
         WHERE id::text = $1 OR UPPER(booking_reference) = UPPER($1)
         LIMIT 1`,
        [id]
      );
      if (existing.rows.length === 0) {
        return res.status(404).json({ error: "Booking not found." });
      }
      const current = existing.rows[0];
      if (status !== undefined && status !== current.status) {
        const permitted = ALLOWED_BOOKING_TRANSITIONS[current.status] || [];
        if (!permitted.includes(status)) {
          return res.status(400).json({
            error: `Cannot transition booking from "${current.status}" to "${status}".`,
          });
        }
      }

      try {
        const result = await pool.query(
          `UPDATE bookings
           SET status = COALESCE($2, status),
               payment_status = COALESCE($3, payment_status),
               payment_expires_at = CASE WHEN $2 = 'cancelled' OR $3 IN ('paid_online','paid_cash','paid_transfer') THEN NULL ELSE payment_expires_at END,
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [current.id, status ?? null, payment_status ?? null]
        );
        if (status === "cancelled" && result.rows[0]) {
          notifyBookingCancelled(pool, { booking: result.rows[0] }).catch(() => {});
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
    if (status !== undefined && status !== found.status) {
      const permitted = ALLOWED_BOOKING_TRANSITIONS[found.status] || [];
      if (!permitted.includes(status)) {
        return res.status(400).json({
          error: `Cannot transition booking from "${found.status}" to "${status}".`,
        });
      }
      found.status = status;
    }
    if (payment_status !== undefined) found.payment_status = payment_status;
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
        clauses.push(`status = $${params.length}`);
      }
      if (search) {
        params.push(`%${search}%`);
        const p = `$${params.length}`;
        clauses.push(
          `(LOWER(booking_reference) LIKE ${p} OR LOWER(customer_name) LIKE ${p} OR LOWER(customer_email) LIKE ${p} OR LOWER(customer_phone) LIKE ${p} OR LOWER(vehicle_name) LIKE ${p})`
        );
      }
      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const result = await pool.query(
        `SELECT id, booking_reference, customer_id, vehicle_id, vehicle_slug,
                customer_name, customer_email, customer_phone, vehicle_name,
                pickup_location, drop_location, pickup_address, drop_address,
                pickup_date, return_date,
                pickup_time, return_time, pickup_at, return_at,
                rental_days, included_km, estimated_rental, extra_km_rate,
                base_rental, additional_charges, tax_rate_percent, tax_amount,
                total_rental_payable, security_deposit_amount, security_deposit_note,
                pricing_breakdown, whatsapp_message, status, payment_status, created_at
         FROM bookings ${whereSql} ORDER BY created_at DESC`,
        params
      );
      return res.json({ bookings: result.rows });
    }
    res.json({ bookings: fallbackBookings });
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
        notifyVendorStatusDecision(pool, { vendor }).catch(() => {});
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
    notifyVendorPayoutSettled(pool, { vendor: vn.rows[0], payout: result.rows[0] }).catch(() => {});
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
    notifyVendorApplication(pool, { vendor: savedVendor }).catch(() => {});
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

// POST /api/vendor/uploads (Approved vendor safe image/document upload — MIME + magic bytes + 5MB limit)
app.post("/api/vendor/uploads", requireApprovedVendor, async (req, res) => {
  try {
    const dataUrl = String(req.body?.dataUrl || "");
    const match = dataUrl.match(/^data:(image\/jpeg|image\/png|image\/webp|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      return res.status(400).json({ error: "Only JPG, PNG, WEBP images or PDF documents are permitted." });
    }
    const mime = match[1];
    const buffer = Buffer.from(match[2], "base64");
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
      return res.status(400).json({ error: "Uploaded file must be 5 MB or smaller." });
    }

    // Verify magic bytes match declared MIME type
    const isJpg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isWebp = buffer.slice(0, 4).toString("ascii") === "RIFF" && buffer.slice(8, 12).toString("ascii") === "WEBP";
    const isPdf = buffer.slice(0, 4).toString("ascii") === "%PDF";

    const extMap = {
      "image/jpeg": { ok: isJpg, ext: "jpg" },
      "image/png": { ok: isPng, ext: "png" },
      "image/webp": { ok: isWebp, ext: "webp" },
      "application/pdf": { ok: isPdf, ext: "pdf" },
    };
    const check = extMap[mime];
    if (!check || !check.ok) {
      return res.status(400).json({ error: "File contents do not match the declared file type." });
    }

    const vendorFolder = path.join(UPLOADS_DIR, "vendors", String(req.vendor.id));
    fs.mkdirSync(vendorFolder, { recursive: true });
    const fileName = `${uuidv4()}.${check.ext}`;
    fs.writeFileSync(path.join(vendorFolder, fileName), buffer);

    res.status(201).json({
      success: true,
      url: `/uploads/vendors/${req.vendor.id}/${fileName}`,
      mime,
      size: buffer.length,
    });
  } catch (err) {
    console.error("[POST /api/vendor/uploads]", err.message);
    res.status(503).json({ error: "Unable to process file upload." });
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
    const dailyPrice = Number(b.daily_price);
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
    const slug = `${baseSlug || "vendor-car"}-${uuidv4().slice(0, 6)}`;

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
         b.status,
         b.payment_status,
         b.created_at
       FROM bookings b
       INNER JOIN vehicles v ON (b.vehicle_id = v.id OR b.vehicle_slug = v.slug)
       WHERE v.vendor_id = $1
       ORDER BY b.created_at DESC`,
      [req.vendor.id]
    );

    const sanitized = result.rows.map((row) => {
      const gross = Number(row.total_rental_payable || 0);
      const commission = Math.round((gross * commissionRate) / 100);
      const vendorNet = Math.max(0, gross - commission);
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
        realizedRevenue: 0,
        platformCommission: 0,
        netVendorEarnings: 0,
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
           COALESCE(SUM(CASE WHEN b.status = 'completed' OR b.payment_status IN ('paid_cash', 'paid_transfer') THEN CASE WHEN b.status <> 'cancelled' THEN COALESCE(b.total_rental_payable, b.estimated_rental) ELSE 0 END ELSE 0 END), 0)::numeric AS realized_revenue
         FROM bookings b
         INNER JOIN vehicles v ON (b.vehicle_id = v.id OR b.vehicle_slug = v.slug)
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
           COALESCE(SUM(CASE WHEN b.status <> 'cancelled' THEN COALESCE(b.total_rental_payable, b.estimated_rental) ELSE 0 END), 0)::numeric AS gross_revenue
         FROM vehicles v
         LEFT JOIN bookings b ON (b.vehicle_id = v.id OR b.vehicle_slug = v.slug)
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
    const grossRentalRevenue = Number(agg.gross_revenue || 0);
    const realizedRevenue = Number(agg.realized_revenue || 0);
    const platformCommission = Math.round((grossRentalRevenue * commissionRate) / 100);
    const netVendorEarnings = Math.max(0, grossRentalRevenue - platformCommission);
    const realizedNetEarnings = Math.max(0, realizedRevenue - Math.round((realizedRevenue * commissionRate) / 100));

    const totalPaidOut = payoutsRes.rows
      .filter((p) => p.status === "paid")
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const pendingPayoutBalance = Math.max(0, realizedNetEarnings - totalPaidOut);

    const perVehicle = perVehicleRes.rows.map((v) => {
      const gross = Number(v.gross_revenue || 0);
      const net = Math.max(0, gross - Math.round((gross * commissionRate) / 100));
      return {
        id: v.id,
        slug: v.slug,
        name: v.name,
        registration_number: v.registration_number || "—",
        approval_status: v.approval_status,
        is_published: v.is_published,
        trips: v.trips || 0,
        gross_revenue: gross,
        net_earnings: net,
      };
    });

    res.json({
      commissionRatePercent: commissionRate,
      vendorSharePercent,
      grossRentalRevenue,
      realizedRevenue,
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
             COALESCE(SUM(CASE WHEN status <> 'cancelled' AND payment_status IN ('paid_cash', 'paid_transfer') THEN COALESCE(total_rental_payable, estimated_rental) ELSE 0 END), 0)::numeric AS paid_revenue,
             COALESCE(SUM(CASE WHEN status <> 'cancelled' AND payment_status = 'pending_offline' THEN COALESCE(total_rental_payable, estimated_rental) ELSE 0 END), 0)::numeric AS pending_revenue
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

      return res.json({
        totalBookings: b.total_bookings || 0,
        pendingBookings: b.pending_bookings || 0,
        confirmedBookings: b.confirmed_bookings || 0,
        completedBookings: b.completed_bookings || 0,
        cancelledBookings: b.cancelled_bookings || 0,
        totalRevenue: Number(b.total_revenue || 0),
        paidRevenue: Number(b.paid_revenue || 0),
        pendingRevenue: Number(b.pending_revenue || 0),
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
    const totalRevenue = validBookings.reduce(
      (sum, b) => sum + (Number(b.total_rental_payable ?? b.estimated_rental) || 0),
      0
    );
    res.json({
      totalBookings: fallbackBookings.length,
      pendingBookings: fallbackBookings.filter((b) => ["enquiry", "pending"].includes(b.status)).length,
      confirmedBookings: fallbackBookings.filter((b) => ["confirmed", "active"].includes(b.status)).length,
      completedBookings: fallbackBookings.filter((b) => b.status === "completed").length,
      cancelledBookings: fallbackBookings.filter((b) => b.status === "cancelled").length,
      totalRevenue,
      paidRevenue: 0,
      pendingRevenue: totalRevenue,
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

// POST /api/testimonials (Admin-only)
app.post("/api/testimonials", requireAdmin, async (req, res) => {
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
// PHASE 7 — RAZORPAY ONLINE PAYMENTS, REFUNDS & INTEGRATION HEALTH
// ============================================================================

// GET /api/payments/config (Safe public capabilities — never exposes secrets)
app.get("/api/payments/config", (req, res) => {
  const rzp = getRazorpayConfig();
  res.json({
    razorpayEnabled: rzp.enabled,
    keyId: rzp.enabled ? rzp.keyId : null,
    currency: "INR",
  });
});

// POST /api/payments/razorpay/create-order
// Authoritatively derives amount in paise from PostgreSQL bookings.total_rental_payable.
// Never trusts any client-supplied amount.
app.post("/api/payments/razorpay/create-order", async (req, res) => {
  try {
    await releaseExpiredPendingPaymentBookings();
    const rzp = getRazorpayConfig();
    if (!rzp.enabled) {
      return res.status(503).json({
        error: "Online payment gateway is not configured yet. Please reserve offline or pay via concierge.",
        code: "GATEWAY_NOT_CONFIGURED",
      });
    }
    if (!pool) {
      return res.status(503).json({ error: "Database connection required for online payments." });
    }

    const ref = String(req.body?.bookingReference || req.body?.bookingId || "").trim();
    const suppliedEmail = req.body?.customerEmail;
    if (!ref) {
      return res.status(400).json({ error: "bookingReference is required." });
    }

    const bRes = await pool.query(
      `SELECT * FROM bookings WHERE UPPER(booking_reference) = UPPER($1) OR id::text = $1 LIMIT 1`,
      [ref]
    );
    if (bRes.rows.length === 0) {
      return res.status(404).json({ error: "Booking not found." });
    }
    const booking = bRes.rows[0];

    const ownership = await verifyBookingPaymentOwnership(req, booking, suppliedEmail);
    if (!ownership.authorized) {
      return res.status(ownership.status || 403).json({ error: ownership.error });
    }

    if (booking.status === "cancelled" || booking.status === "completed") {
      return res.status(400).json({ error: `Cannot pay for a booking with status "${booking.status}".` });
    }
    if (["paid_online", "paid_cash", "paid_transfer", "refunded"].includes(booking.payment_status)) {
      return res.status(409).json({ error: "This booking has already been paid.", code: "ALREADY_PAID" });
    }

    const amountPaise = Math.round(Number(booking.total_rental_payable ?? booking.estimated_rental) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 100) {
      return res.status(400).json({ error: "Booking amount is invalid for online payment." });
    }

    // Reuse an existing open Razorpay order for the same booking & amount to prevent duplicates
    const openTx = await pool.query(
      `SELECT * FROM payment_transactions
       WHERE booking_id = $1 AND provider = 'razorpay' AND status = 'created' AND amount_paise = $2
       ORDER BY created_at DESC LIMIT 1`,
      [booking.id, amountPaise]
    );
    if (openTx.rows.length > 0) {
      return res.json({
        success: true,
        reused: true,
        keyId: rzp.keyId,
        orderId: openTx.rows[0].provider_order_id,
        amountPaise: openTx.rows[0].amount_paise,
        currency: openTx.rows[0].currency,
        bookingReference: booking.booking_reference,
      });
    }

    const order = await createRazorpayOrder({
      amountPaise,
      receipt: booking.booking_reference,
      notes: {
        booking_reference: booking.booking_reference,
        vehicle_slug: booking.vehicle_slug || "",
      },
    });

    await pool.query(
      `INSERT INTO payment_transactions (
         booking_id, booking_reference, provider, provider_order_id, amount_paise, currency, status, raw_payload
       ) VALUES ($1, $2, 'razorpay', $3, $4, 'INR', 'created', $5)`,
      [booking.id, booking.booking_reference, order.id, amountPaise, JSON.stringify(order)]
    );

    const nextExpiry = new Date(Date.now() + PENDING_PAYMENT_HOLD_MINUTES * 60 * 1000).toISOString();
    await pool.query(
      `UPDATE bookings
       SET payment_status = CASE WHEN payment_status IN ('paid_online','paid_cash','paid_transfer') THEN payment_status ELSE 'pending_online' END,
           payment_expires_at = CASE WHEN status = 'pending' THEN $2 ELSE payment_expires_at END,
           updated_at = NOW()
       WHERE id = $1`,
      [booking.id, nextExpiry]
    );

    res.status(201).json({
      success: true,
      keyId: rzp.keyId,
      orderId: order.id,
      amountPaise,
      currency: "INR",
      bookingReference: booking.booking_reference,
    });
  } catch (err) {
    console.error("[POST /api/payments/razorpay/create-order]", err.message);
    res.status(503).json({ error: err.message || "Unable to create Razorpay order right now." });
  }
});

// POST /api/payments/razorpay/verify
// Verifies Checkout HMAC-SHA256 signature and atomically marks booking paid_online + confirmed.
app.post("/api/payments/razorpay/verify", async (req, res) => {
  try {
    if (!pool) {
      return res.status(503).json({ error: "Database connection required for payment verification." });
    }
    const {
      bookingReference,
      customerEmail,
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
    } = req.body || {};

    if (!bookingReference || !orderId || !paymentId || !signature) {
      return res.status(400).json({ error: "bookingReference, razorpay_order_id, razorpay_payment_id, and razorpay_signature are required." });
    }

    const bRes = await pool.query(
      `SELECT * FROM bookings WHERE UPPER(booking_reference) = UPPER($1) LIMIT 1`,
      [String(bookingReference).trim()]
    );
    if (bRes.rows.length === 0) {
      return res.status(404).json({ error: "Booking not found." });
    }
    const booking = bRes.rows[0];

    const ownership = await verifyBookingPaymentOwnership(req, booking, customerEmail);
    if (!ownership.authorized) {
      return res.status(ownership.status || 403).json({ error: ownership.error });
    }

    // Constant-time HMAC-SHA256 verification
    const sigOk = verifyCheckoutSignature({ orderId, paymentId, signature });
    if (!sigOk) {
      return res.status(400).json({ error: "Invalid payment signature. Payment verification failed.", code: "INVALID_SIGNATURE" });
    }

    const client = await pool.connect();
    let updatedBooking = null;
    let amountPaise = 0;
    let alreadyCaptured = false;
    try {
      await client.query("BEGIN");
      const txRes = await client.query(
        `SELECT * FROM payment_transactions WHERE provider_order_id = $1 AND booking_id = $2 FOR UPDATE`,
        [orderId, booking.id]
      );
      if (txRes.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Payment order does not match this booking." });
      }
      const tx = txRes.rows[0];
      amountPaise = Number(tx.amount_paise);

      if (tx.status === "captured") {
        alreadyCaptured = true;
        await client.query("COMMIT");
        return res.json({ success: true, alreadyCaptured: true, booking });
      }

      await client.query(
        `UPDATE payment_transactions
         SET provider_payment_id = $2,
             status = 'captured',
             updated_at = NOW()
         WHERE id = $1`,
        [tx.id, paymentId]
      );

      const bUpd = await client.query(
        `UPDATE bookings
         SET status = CASE WHEN status IN ('enquiry','pending') THEN 'confirmed' ELSE status END,
             payment_status = 'paid_online',
             payment_expires_at = NULL,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [booking.id]
      );
      updatedBooking = bUpd.rows[0];
      await client.query("COMMIT");
    } catch (txErr) {
      await client.query("ROLLBACK").catch(() => {});
      if (txErr.code === "23505") {
        return res.status(409).json({ error: "This payment ID has already been recorded." });
      }
      throw txErr;
    } finally {
      client.release();
    }

    if (!alreadyCaptured && updatedBooking) {
      notifyOnlinePaymentCaptured(pool, { booking: updatedBooking, paymentId, amountPaise }).catch(() => {});
    }

    res.json({
      success: true,
      booking: updatedBooking,
      message: "Online payment verified and booking confirmed.",
    });
  } catch (err) {
    console.error("[POST /api/payments/razorpay/verify]", err.message);
    res.status(503).json({ error: "Unable to verify payment right now." });
  }
});

// POST /api/admin/bookings/:id/refund (Admin-only Razorpay refund initiation with duplicate & state guards)
app.post("/api/admin/bookings/:id/refund", requireAdmin, async (req, res) => {
  try {
    if (!pool) return res.status(503).json({ error: "Database connection required." });
    const bookingIdOrRef = req.params.id;
    const reason = String(req.body?.reason || "Admin-initiated refund").trim().slice(0, 300);

    const bRes = await pool.query(
      `SELECT * FROM bookings WHERE id::text = $1 OR UPPER(booking_reference) = UPPER($1) LIMIT 1`,
      [bookingIdOrRef]
    );
    if (bRes.rows.length === 0) {
      return res.status(404).json({ error: "Booking not found." });
    }
    const booking = bRes.rows[0];

    const txRes = await pool.query(
      `SELECT * FROM payment_transactions
       WHERE booking_id = $1 AND provider = 'razorpay'
       ORDER BY created_at DESC LIMIT 1`,
      [booking.id]
    );
    if (txRes.rows.length === 0) {
      return res.status(400).json({ error: "No online Razorpay payment transaction exists for this booking." });
    }
    const tx = txRes.rows[0];

    if (tx.status === "refund_pending" || tx.status === "refunded") {
      return res.status(409).json({ error: `Refund is already in "${tx.status}" state.`, code: "DUPLICATE_REFUND" });
    }
    if (tx.status !== "captured" || !tx.provider_payment_id) {
      return res.status(400).json({ error: `Cannot refund a transaction in "${tx.status}" state.` });
    }

    const rzp = getRazorpayConfig();
    if (!rzp.enabled) {
      return res.status(503).json({
        error: "Razorpay credentials are not configured on the server. Refund cannot be sent to gateway.",
        code: "GATEWAY_NOT_CONFIGURED",
      });
    }

    const refundAmountPaise =
      req.body?.amountPaise !== undefined ? Math.round(Number(req.body.amountPaise)) : Number(tx.amount_paise);
    if (!Number.isFinite(refundAmountPaise) || refundAmountPaise < 100 || refundAmountPaise > Number(tx.amount_paise)) {
      return res.status(400).json({ error: "Refund amount must be between ₹1 and the captured payment amount." });
    }

    const refundResp = await createRazorpayRefund({
      paymentId: tx.provider_payment_id,
      amountPaise: refundAmountPaise,
      notes: { booking_reference: booking.booking_reference, reason },
    });

    // Track refund initiation separately from gateway-verified completion
    const gatewayConfirmed = refundResp.status === "processed";
    const nextTxStatus = gatewayConfirmed ? "refunded" : "refund_pending";
    const nextBookingPaymentStatus = gatewayConfirmed ? "refunded" : "refund_pending";

    await pool.query(
      `UPDATE payment_transactions
       SET provider_refund_id = $2,
           refund_amount_paise = $3,
           status = $4,
           raw_payload = $5,
           updated_at = NOW()
       WHERE id = $1`,
      [tx.id, refundResp.id, refundAmountPaise, nextTxStatus, JSON.stringify(refundResp)]
    );

    const bUpd = await pool.query(
      `UPDATE bookings
       SET payment_status = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [booking.id, nextBookingPaymentStatus]
    );

    notifyRefundUpdate(pool, {
      booking: bUpd.rows[0] || booking,
      status: nextTxStatus,
      refundId: refundResp.id,
      amountPaise: refundAmountPaise,
    }).catch(() => {});

    res.json({
      success: true,
      refundId: refundResp.id,
      status: nextTxStatus,
      booking: bUpd.rows[0],
      message: gatewayConfirmed
        ? "Refund confirmed by Razorpay."
        : "Refund initiated with Razorpay. Status will move to 'refunded' upon webhook confirmation.",
    });
  } catch (err) {
    console.error("[POST /api/admin/bookings/:id/refund]", err.message);
    res.status(503).json({ error: err.message || "Unable to initiate refund." });
  }
});

// GET /api/admin/integrations/status (Admin-only integration health + recent payment & notification logs — zero secrets)
app.get("/api/admin/integrations/status", requireAdmin, async (req, res) => {
  try {
    const rzp = getRazorpayConfig();
    const email = getEmailConfig();
    const wa = getWhatsAppConfig();

    let recentPayments = [];
    let recentNotifications = [];
    let recentPayouts = [];

    if (pool) {
      const [payRes, notifRes, payoutRes] = await Promise.all([
        pool.query(
          `SELECT id, booking_reference, provider, provider_order_id, provider_payment_id, provider_refund_id,
                  amount_paise, refund_amount_paise, status, payment_method, failure_reason, created_at, updated_at
           FROM payment_transactions ORDER BY created_at DESC LIMIT 20`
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
        razorpay: {
          configured: rzp.enabled,
          webhookSecretConfigured: rzp.hasWebhookSecret,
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
