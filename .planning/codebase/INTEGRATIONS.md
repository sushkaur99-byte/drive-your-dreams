---
last_mapped: 2026-11-29
last_mapped_commit: 8282732
---
# External Integrations

**Analysis Date:** 2026-11-29

## Database & Storage

**Supabase PostgreSQL (Primary Datastore):**
- Direct PostgreSQL connection via `pg.Pool` using `DATABASE_URL` (`server.js`).
- Separate development (`vznpxbiqfmtsppfphewq`) and production (`wdqxgtxrwvobsjjutzff`) Supabase projects.
- Row-Level Security (RLS) enabled on all `public` tables; private tables (`vendor_payouts`, `vendor_vehicle_documents`, `customer_kyc_*`, `kyc_*`, `booking_payment_records`, `notification_logs`) have 0 public policies and `REVOKE ALL` from `PUBLIC`, `anon`, and `authenticated`.
- `public.vehicles` grants column-level `SELECT` on 25 public catalog columns to `anon`/`authenticated`, with RLS policy `vehicles_public_read` requiring `approval_status = 'approved' AND is_published = TRUE`.

**Supabase Private Storage (Encrypted Document Blobs):**
- Accessed strictly server-side via REST (`${SUPABASE_URL}/storage/v1/object/...`) using `SUPABASE_SERVICE_ROLE_KEY` (`server/kyc-storage.js`, `server/vendor-doc-storage.js`).
- Bucket: `KYC_STORAGE_BUCKET` (default `dyd-private-kyc`); vendor docs use `VENDOR_DOCS_STORAGE_BUCKET` with fallback to `KYC_STORAGE_BUCKET`.
- All files are AES-256-GCM encrypted (`[12B IV][16B AuthTag][Ciphertext]`) before upload as `application/octet-stream` under UUID `.enc` keys (`kyc/<uuid>/<uuid>.enc`, `vendor-docs/<uuid>/<uuid>.enc`).
- In `NODE_ENV=production`, local filesystem fallback (`private_storage/`) is strictly disabled.

## Payments Architecture (Manual / External Only)

- **No online payment gateway is active.** Razorpay (`server/integrations/razorpay.js`, `src/razorpay.ts`, Migration `006`) is excluded from production.
- Customers pay owners/vendors externally (cash, UPI, bank transfer, offline card).
- The platform maintains an append-only manual payment ledger (`booking_payment_records`, Migration `009`) tracking `pending`, `partially_paid`, `paid`, and `refunded` statuses.

## Notifications

**Email (`server/integrations/email.js`):**
- Resend API (`RESEND_API_KEY`, `EMAIL_PROVIDER`, `EMAIL_FROM`, `ADMIN_NOTIFICATION_EMAIL`).

**WhatsApp (`server/integrations/whatsapp.js`):**
- Meta WhatsApp Cloud API (`WHATSAPP_CLOUD_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_BOOKING`, `WHATSAPP_NUMBER`) plus `wa.me` coordination links on bookings.

**Deduplication & Delivery Orchestration (`server/integrations/notifications.js`):**
- Durable per-channel idempotency via `notification_logs` (`uq_notification_logs_idempotency` partial unique index from Migration `011`), atomic processing locks (`locked_at`), bounded transient retries (`attempt_count`/`max_attempts`, `next_retry_at`), and permanent-failure classification.

## Identity / Compliance

**DigiLocker OAuth 2.0 (Scaffolded / Feature-Flagged):**
- Implemented in `server/digilocker.js` and `server/xml-signature.js` with CSRF/PKCE state stored in `kyc_oauth_states` and XML signature verification.
- Gated behind `DIGILOCKER_*` environment variables; manual encrypted document upload (DL, Aadhaar, PAN, Passport, IDP) is the active primary KYC flow.

## Authentication

- Custom Express session-based authentication (`server/auth.js`, `auth_sessions`, `password_reset_tokens`) with role guards (`requireAuth`, `requireAdmin`, `requireVendorRecord`, `requireApprovedVendor`). Does not use Supabase Auth client SDK in `src/`.
