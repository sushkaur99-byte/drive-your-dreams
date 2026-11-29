---
last_mapped: 2026-11-29
last_mapped_commit: 8282732
---
# Testing & Verification

**Analysis Date:** 2026-11-29

## Test Framework & Strategy

- **Runner:** Standalone Node.js ES module test scripts using built-in `node:assert/strict` (no Jest/Vitest/Playwright config in `package.json`).
- **Execution:** Run individual scripts directly with `node scripts/test-<name>.mjs`, plus static verification via `node --check server.js`, `npx tsc --noEmit`, and `npm run build`.
- **Design:** Tests are primarily fast, in-memory unit and security-contract tests with zero production database access.

## Existing Test Suite (`scripts/`)

| Script | Coverage Area |
|---|---|
| `scripts/test-kyc-phase-a.mjs` | KYC AES-256-GCM encryption/decryption, handover eligibility gating, Indian/International expiry checks, DigiLocker config status |
| `scripts/test-digilocker-phase-b.mjs` | DigiLocker OAuth 2.0 state/PKCE flow and callback validation |
| `scripts/test-digilocker-phase-b-remediation.mjs` | DigiLocker security remediation edge cases |
| `scripts/test-xml-signature.mjs` | XML digital signature verification (`server/xml-signature.js`) |
| `scripts/test-vendor-doc-storage.mjs` | Vendor compliance document encryption, magic-byte validation, private key regex |
| `scripts/test-booking-privacy-ratelimit.mjs` | Booking reference privacy masking and auth/booking rate limiters |
| `scripts/test-notification-idempotency.mjs` | Per-channel notification deduplication, atomic processing locks, transient retry bounds, permanent failure handling |
| `scripts/test-admin-kyc-audit-timeline.mjs` | Admin KYC audit timeline safe field formatting (`src/kycAuditTimeline.ts`) |
| `scripts/test-h2-rewards-cleanup.mjs` | Rewards/offers cleanup verification |
| `scripts/test-h4-m1-m3-hardening.mjs` | Security hardening checks (CORS, headers, validation) |

## Verification Commands

```bash
# Backend syntax check
node --check server.js

# Frontend strict TypeScript check
npx tsc --noEmit

# Production bundle build & chunk size verification
npm run build

# Run a targeted unit test
node scripts/test-kyc-phase-a.mjs
```

## Gaps & Opportunities

- No unified `npm test` script in `package.json` to run all `scripts/test-*.mjs` files together.
- No automated frontend component/E2E test runner (browser verification is performed manually or via browser subagent against localhost).
- Live authenticated HTTP integration tests for DB-backed routes (e.g. `GET /api/admin/vehicles`, `GET /api/vendor/vehicles`) are not yet automated against a test database fixture.
