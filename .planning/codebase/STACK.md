---
last_mapped: 2026-11-29
last_mapped_commit: 8282732
---
# Technology Stack

**Analysis Date:** 2026-11-29

## Languages

**Primary:**
- TypeScript 5.6.3 (`strict: true`, `ES2020`, `jsx: react-jsx`) — Frontend SPA in `src/` (`tsconfig.json`)
- JavaScript (ES Modules, `"type": "module"`) — Express backend in `server.js` and `server/`

**Secondary:**
- SQL (PostgreSQL 17 / Supabase) — Schema and numbered migrations in `database/`
- CSS — Custom design system in `src/styles.css` (238.4 KB, no Tailwind/SCSS preprocessor)

## Runtime

**Environment:**
- Node.js (v24.x verified locally) running ES Modules (`package.json`)
- Package Manager: `npm` (`package-lock.json` present)

## Frameworks

**Frontend:**
- React 18.3.1 + React DOM 18.3.1 — UI framework (`src/main.tsx`, `src/App.tsx`)
- React Router DOM 7.1.5 — Client-side routing across 5 portals (`src/App.tsx`)
- Motion (`motion/react` `^14.14.0`) — Primary animation library (`src/motion.tsx`, used across 11 components)
- Lucide React (`^1.77.0`) — Icon library
- Vite 6.0.0 (`@vitejs/plugin-react` `^4.3.4`) — Dev server with `/api` proxy to `localhost:3000` and production bundler with `manualChunks` (`vite.config.ts`)

**Backend:**
- Express 4.19.2 — Monolithic REST API + SPA static file server (`server.js`)
- Helmet 7.1.0 — HTTP security headers
- CORS 2.8.5 — Origin allowlist enforcement (`APP_ORIGIN`, `ALLOWED_ORIGINS`)
- Morgan 1.10.0 — HTTP request logging

## Key Dependencies

**Database & Storage:**
- `pg` `^8.11.5` — Direct PostgreSQL connection pool to Supabase (`server.js`)
- Native Node `fetch` + `crypto` — Supabase Storage REST API and AES-256-GCM document encryption (`server/kyc-storage.js`, `server/vendor-doc-storage.js`)

**Compliance / XML Verification:**
- `@xmldom/xmldom` `0.9.12` + `xml-crypto` `6.4.0` — DigiLocker XML digital signature verification (`server/xml-signature.js`, `server/digilocker.js`)

**Installed but Unused:**
- `aos` `^2.3.4` — Installed in `package.json` with zero imports in `src/`; project standardized on `motion/react`.

## Configuration

**Environment Variables (documented in `.env.example`, never committed in `.env`):**
- Core: `PORT`, `NODE_ENV`, `DATABASE_URL`, `SESSION_SECRET`, `APP_ORIGIN`, `ALLOWED_ORIGINS`
- Supabase & Encrypted Storage: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `KYC_STORAGE_BUCKET`, `VENDOR_DOCS_STORAGE_BUCKET`, `KYC_ENCRYPTION_KEY`
- Notifications: `EMAIL_PROVIDER`, `EMAIL_FROM`, `ADMIN_NOTIFICATION_EMAIL`, `RESEND_API_KEY`, `WHATSAPP_NUMBER`, `WHATSAPP_CLOUD_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_BOOKING`
- Optional / Runtime Tuning: `PGSSLMODE`, `DB_SSL_*`, `DIGILOCKER_*`, `RATE_LIMIT_*`, `DYD_CURRENCY`, `DYD_TAX_LABEL`, `VITE_PREVIEW_MODE`

**Build Configuration:**
- `vite.config.ts` — Splits vendor bundles (`vendor-react`, `vendor-motion`, `vendor-icons`); builds into `dist/`
- `tsconfig.json` — Strict TypeScript checking (`noEmit: true`)
- NPM scripts: `npm start` (`node server.js`), `npm run dev` (`node --watch server.js`), `npm run build` (`vite build`), `npm run preview` (`vite preview`)
