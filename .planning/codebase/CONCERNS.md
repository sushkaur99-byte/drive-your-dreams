---
last_mapped: 2026-11-29
last_mapped_commit: 8282732
---
# Technical Concerns & Open Items

**Analysis Date:** 2026-11-29

## Production Go-Live Prerequisites (Not Yet Completed)

1. **Private Storage Bucket (`S1`) Absent in Production:**
   - Production Supabase (`wdqxgtxrwvobsjjutzff`) currently has **0 storage buckets**.
   - `dyd-private-kyc` (`public = false`, `file_size_limit >= 5,242,908` B, `allowed_mime_types = ['application/octet-stream']`, 0 `storage.objects` policies) must be created before live KYC or vendor compliance document uploads will work (`server/kyc-storage.js` throws in `NODE_ENV=production` when storage is unconfigured).
2. **Production Hosting Environment Variables Unverified from Workspace:**
   - Must verify directly in production hosting: `NODE_ENV=production`, `DATABASE_URL` (pointing to `wdqxgtxrwvobsjjutzff` and confirming PostgreSQL role privileges), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `KYC_STORAGE_BUCKET=dyd-private-kyc`, backed-up 64-hex `KYC_ENCRYPTION_KEY`, `SESSION_SECRET`, `APP_ORIGIN`, `ALLOWED_ORIGINS`, and email/WhatsApp credentials.
   - `.env.example` does not yet document `VENDOR_DOCS_STORAGE_BUCKET`, `APP_ORIGIN`, `ALLOWED_ORIGINS`, `DB_SSL_*`, `PGSSLMODE`, `DIGILOCKER_*`, or `RATE_LIMIT_*`.

## Database & Environment Parity Debt

1. **Development `vendor_payouts` Grants Looser Than Production:**
   - In production (after P1), `vendor_payouts` has 0 grants for `PUBLIC`/`anon`/`authenticated`.
   - In development (`vznpxbiqfmtsppfphewq`), `vendor_payouts` still retains default `REFERENCES, TRIGGER, TRUNCATE` grants for `anon` and `authenticated` (original `005` lacked `REVOKE ALL`).
2. **Unused Migration 006 Tables in Development:**
   - Development retains `payment_transactions`, `webhook_events`, and `bookings.payment_expires_at` from excluded Migration `006` (Razorpay). Production cleanly excludes them.
3. **Migration History Tracking Drift:**
   - Production records P1–P6 (`001`–`004` and `008` were applied prior to MCP migration tracking). Development records only `010_kyc_document_types`.

## Codebase & Maintainability Debt

1. **Monolithic Files:**
   - `server.js` (~5,640 lines) contains all Express routes, DB helpers, and fallback data in a single file.
   - `src/styles.css` (238.4 KB), `src/AdminDashboard.tsx` (130.8 KB), `src/VendorDashboard.tsx` (92.6 KB), `src/dashboards.tsx` (89.7 KB), and `src/pages.tsx` (80.9 KB) are large monoliths; splitting `pages.tsx` by route would further reduce initial public JS (`233.03 kB`).
2. **Unused Dependency & Backup Clutter:**
   - `aos` `^2.3.4` is installed in `package.json` with zero imports (project standardized on `motion/react`).
   - Several `.bak-redesign`, `.backup-safety-*`, and root verification PNG screenshots (`popup-*.png`, `test-screenshot.png`) remain in `src/` and repo root.
3. **Legacy Vehicle Compliance URL Columns:**
   - `vehicles.rc_document_url`, `insurance_document_url`, and `permit_document_url` are still written by `server.js` alongside the newer encrypted `vendor_vehicle_documents` table (`008`). Consolidating fully onto `vendor_vehicle_documents` is a future cleanup candidate.
4. **No Unified `npm test` Command:**
   - The 10 `scripts/test-*.mjs` unit test scripts must currently be invoked individually.
