---
last_mapped: 2026-11-29
last_mapped_commit: 8282732
---
# Codebase Structure

**Analysis Date:** 2026-11-29

## Directory Layout

```
drive your dreams/
├── src/                        # React 18 + TypeScript SPA frontend
│   ├── main.tsx                # React root & BrowserRouter mount
│   ├── App.tsx                 # Route table, lazy portal loading, AnimatePresence, Welcome popup
│   ├── pages.tsx               # Public pages (Home, Fleet, VehicleDetails, Services, Offers, About, Contact, NotFound)
│   ├── dashboards.tsx          # Shared PortalShell, CustomerDashboard, AdminAnalyticsCharts
│   ├── AdminDashboard.tsx      # Admin Operations Portal (fleet, bookings, KYC review + audit timeline, vendors, payouts, payments)
│   ├── VendorDashboard.tsx     # Vendor Partner Portal (onboarding, fleet submission, compliance docs, bookings, payouts)
│   ├── workspaces.tsx          # WorkspaceDialog modal (login, booking, vendor partnership)
│   ├── components.tsx          # Shared UI (Header, Footer, FloatingWhatsApp, VehicleCard, etc.)
│   ├── motion.tsx              # Reusable Motion primitives (Reveal, StaggerGroup, StaggerItem, ParallaxBackdrop, AnimatedCounter)
│   ├── auth.tsx                # AuthContext & session hooks
│   ├── data.ts                 # Static fallback catalog & Vehicle types
│   ├── kycAuditTimeline.ts     # Safe formatting/mapping for Admin KYC Audit Timeline
│   ├── previewMode.ts          # Frontend preview mode constants & sample data
│   ├── icons.tsx               # Custom SVG icons
│   ├── HeroCarousel.tsx        # Homepage hero carousel
│   ├── HeroServicesWidget.tsx  # Homepage hero service widget
│   ├── EditorialCarousel.tsx   # Editorial fleet showcase carousel
│   ├── AboutMarquee.tsx        # About page marquee
│   └── styles.css              # Complete custom CSS design system
├── server.js                   # Express API server, all REST routes, DB pool & SPA static serving (~5,640 lines)
├── server/                     # Modular backend helpers & integrations
│   ├── auth.js                 # Password hashing, sessions, cookies
│   ├── pricing.js              # Rental pricing & tax calculation
│   ├── security.js             # Rate limiting, CORS, input sanitization
│   ├── kyc-storage.js          # KYC encryption, validation, private storage, handover eligibility
│   ├── vendor-doc-storage.js   # Vendor RC/Insurance/Permit encrypted storage
│   ├── digilocker.js           # DigiLocker OAuth 2.0 / PKCE integration
│   ├── xml-signature.js        # XML digital signature verification
│   └── integrations/
│       ├── notifications.js    # Idempotent notification dispatcher & retry lock manager
│       ├── email.js            # Resend email sender
│       └── whatsapp.js         # WhatsApp Cloud API sender
├── database/
│   ├── schema.sql              # Base PostgreSQL schema
│   ├── seed.sql                # Initial catalog seed
│   └── migrations/             # Numbered SQL migrations (001–011; 006 excluded in production)
├── scripts/                    # Standalone Node unit/verification tests & asset utility scripts
├── public/                     # Static images and public assets served by Vite/Express
├── dist/                       # Production Vite build output (served by server.js)
├── private_storage/            # Local dev-only encrypted document directory (gitignored)
├── .planning/                  # GSD planning & codebase documentation
├── vite.config.ts              # Vite build & vendor manualChunks configuration
├── tsconfig.json               # TypeScript compiler configuration
└── package.json                # Dependencies & npm scripts
```

## Key File Locations

- **Backend Entry:** `server.js`
- **Frontend Entry:** `src/main.tsx` and `src/App.tsx`
- **Public Vehicle Serializer:** `serializePublicVehicle()` in `server.js` (lines 891–931)
- **KYC Security Core:** `server/kyc-storage.js`
- **Notification Idempotency:** `server/integrations/notifications.js`
- **Database Migrations:** `database/migrations/001_*.sql` through `011_*.sql`

## Naming Conventions

- **Frontend components:** PascalCase for single-component files (`AdminDashboard.tsx`, `VendorDashboard.tsx`, `HeroCarousel.tsx`), lowercase plural for grouped modules (`pages.tsx`, `dashboards.tsx`, `components.tsx`, `workspaces.tsx`).
- **Backend modules:** kebab-case (`kyc-storage.js`, `vendor-doc-storage.js`, `xml-signature.js`).
- **SQL migrations:** Zero-padded 3-digit prefix + snake_case description (`010_kyc_document_types.sql`, `011_notification_idempotency.sql`).
- **Test scripts:** `scripts/test-<feature>.mjs` (ES modules using `node:assert/strict`).
