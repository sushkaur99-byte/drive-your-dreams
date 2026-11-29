---
last_mapped: 2026-11-29
last_mapped_commit: 8282732
---
# Architecture

**Analysis Date:** 2026-11-29

## Pattern Overview

**Overall:** Full-stack monorepo with a React 18 SPA frontend (`src/`) served by a monolithic Express REST API (`server.js`) backed by Supabase PostgreSQL (`pg.Pool`) and private encrypted object storage.

**Key Characteristics:**
- Five distinct user-facing portals/surfaces unified in one SPA with route-level lazy loading (`src/App.tsx`).
- Strict server-enforced authorization and data sanitization (positive allowlists for public vehicle responses, role-scoped queries for customers/vendors/admins).
- Defense-in-depth database security: PostgreSQL RLS + `REVOKE ALL` on private tables + append-only triggers on financial ledger + application-level AES-256-GCM encryption for documents.
- Graceful local memory fallback (`fallbackVehicles`, `fallbackTestimonials`, etc.) when `DATABASE_URL` is absent in local development.

## Layers

**Presentation Layer (`src/`):**
- Purpose: Renders the 5 portals, booking/quote flows, KYC submission, vendor fleet management, and admin operations.
- Entry: `src/main.tsx` → `src/App.tsx` (wraps app in `MotionConfig reducedMotion="user"` and `AnimatePresence`).
- State & Auth: React hooks + `src/auth.tsx` (`AuthProvider` / `useAuth` backed by `/api/auth/me`).
- Code Splitting: Homepage and public routes eager in `index-*.js`; `CustomerDashboard`, `VendorDashboard`, `AdminDashboard`, and `WorkspaceDialog` lazy-loaded into separate chunks.

**API & Domain Layer (`server.js` + `server/`):**
- Purpose: REST endpoints (`/api/*`), session auth, pricing calculation, booking overlap prevention, manual payment ledger recalculation, KYC lifecycle & handover gating, vendor onboarding, and idempotent notifications.
- Modules:
  - `server/auth.js` — Password hashing, session tokens, cookie helpers
  - `server/pricing.js` — Authoritative server-side rental & tax pricing engine
  - `server/security.js` — Rate limiting, CORS/origin checks, input validation
  - `server/kyc-storage.js` — Magic-byte upload validation, AES-256-GCM crypto, Supabase private storage, handover eligibility evaluation
  - `server/vendor-doc-storage.js` — Private encrypted RC/Insurance/Permit storage
  - `server/digilocker.js` & `server/xml-signature.js` — DigiLocker OAuth/PKCE & XML signature checks
  - `server/integrations/notifications.js`, `email.js`, `whatsapp.js` — Deduplicated email/WhatsApp dispatch

**Data Layer (`database/`):**
- Base schema (`database/schema.sql`) + 10 active numbered migrations (`001`–`005`, `007`–`011`; `006` Razorpay excluded from production).
- Exclusion constraint (`excl_bookings_no_overlap` using `btree_gist`) prevents double-booking a vehicle for overlapping time windows at the database level.
- Append-only immutability trigger (`trg_booking_payment_records_immutable`) blocks `UPDATE`/`DELETE` on `booking_payment_records`.

## Key Data Flows

1. **Public Catalog & Booking Flow:**
   `FleetPage` / `VehicleDetailsPage` → `GET /api/vehicles` / `GET /api/vehicles/:slug` (`serializePublicVehicle()` 25-field allowlist) → `POST /api/pricing/quote` → `POST /api/bookings` (transactional overlap check + `bookings` insert + idempotent `notifyBookingCreated`).
2. **Post-Booking Customer KYC & Handover Gate:**
   Customer uploads DL/Aadhaar/PAN or Passport/IDP via `POST /api/kyc/documents` → magic-byte validated → AES-256-GCM encrypted → stored in `dyd-private-kyc` (`kyc/<uuid>/<uuid>.enc`) → Admin views decrypted stream via `GET /api/admin/kyc/documents/:id/view` (`requireAdmin`, logged to `kyc_audit_logs`) → Admin approves via `PATCH /api/admin/kyc/:profileId/review` → Booking handover checks `evaluateBookingHandoverKycEligibility()` before transitioning to `active`.
3. **Manual Payment Ledger:**
   Admin or owning Vendor records offline payment/refund via `POST /api/admin/bookings/:id/payments` or `POST /api/vendor/bookings/:id/payments` → appends to `booking_payment_records` → transactionally recalculates `bookings.total_paid`, `total_refunded`, and derived `payment_status`.

## Five Portals

| Portal | Routes | Chunk |
|---|---|---|
| Public Marketing & Fleet | `/`, `/fleet`, `/fleet/:slug`, `/services`, `/offers`, `/about`, `/contact` | Eager (`index-*.js`) |
| Customer Portal | `/dashboard`, `/customer/dashboard` | Lazy (`dashboards-*.js`) |
| Vendor Partner Portal | `/vendor`, `/vendor/dashboard` | Lazy (`VendorDashboard-*.js`) |
| Admin Operations Portal | `/admin`, `/admin/dashboard` | Lazy (`AdminDashboard-*.js`) |
| Workspace Dialog Modal | Login / Booking / Partnership overlay (`WorkspaceDialog`) | Lazy (`workspaces-*.js`) |
