---
last_mapped: 2026-11-29
last_mapped_commit: 8282732
---
# Coding Conventions

**Analysis Date:** 2026-11-29

## TypeScript & JavaScript Style

- **Frontend (`src/`):** Strict TypeScript (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, `noFallthroughCasesInSwitch: true` in `tsconfig.json`). Functional React components with hooks; no class components.
- **Backend (`server.js`, `server/`):** Native ES Modules (`import`/`export`), `async`/`await` with `try`/`catch` per route handler, parameterized `pg` queries (`$1`, `$2`, ...) everywhere (zero SQL string interpolation of user inputs).
- **Formatting:** 2-space indentation, double quotes, trailing commas in multiline objects/arrays, semicolons consistently used.

## API & Security Patterns

- **Positive allowlist serialization:** Public responses explicitly construct allowlisted objects (e.g., `serializePublicVehicle()` in `server.js` lines 891–931, `formatBookingReferenceView()`, `sanitizeKycDocForClient()`).
- **Middleware role guards:** Express route middleware enforces authentication and authorization (`requireAuth`, `requireAdmin`, `requireVendorRecord`, `requireApprovedVendor`, `noStoreMiddleware`).
- **Safe numeric coercion:** Public serializers guard against `NaN`/`Infinity` (`toSafePublicNumber()` in `server.js`).
- **Privacy & logging:** Never log passwords, session tokens, full Aadhaar/DL/passport numbers, encryption keys, or raw document bytes. Error responses return safe generic messages on `503`/`500` while logging concise context server-side.
- **Database transactions:** Multi-step state mutations (booking creation with `FOR UPDATE`, payment ledger append + cached total recalculation, admin KYC review) wrap `BEGIN` / `COMMIT` / `ROLLBACK` around a dedicated `pool.connect()` client with `finally { client.release(); }`.

## Frontend & Motion Patterns

- **Animations:** Standardized exclusively on `motion/react` via `src/motion.tsx` (`Reveal`, `StaggerGroup`, `StaggerItem`, `ParallaxBackdrop`, `AnimatedCounter`, `LUXURY_EASE`, `FAST_EASE`, `SPRING_TACTILE`). Global `<MotionConfig reducedMotion="user">` wraps `src/App.tsx`.
- **Styling:** Centralized custom CSS variables and semantic class names in `src/styles.css` (luxury dark obsidian & warm gold theme).
- **API calls:** Native `fetch()` with `credentials: "include"` for authenticated portal routes and `AbortController` cleanup in `useEffect`.
- **Route lazy loading:** Heavy portals (`CustomerDashboard`, `VendorDashboard`, `AdminDashboard`, `WorkspaceDialog`) use `React.lazy()` + `<Suspense>` in `src/App.tsx`; homepage remains eager-loaded.

## SQL Migration Conventions

- Strictly additive and idempotent (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `DO $$ IF NOT EXISTS ... END $$`).
- Every new private table enables RLS (`ENABLE ROW LEVEL SECURITY`) with 0 public policies and executes `REVOKE ALL` from `PUBLIC`, `anon`, and `authenticated`.
- Trigger functions set explicit `SET search_path = pg_catalog, public`.
- Prefer non-destructive `IF NOT EXISTS (SELECT 1 FROM pg_trigger ...)` guards over top-level `DROP TRIGGER IF EXISTS` for smooth execution through Supabase MCP.
