const fs = require('fs');

let css = fs.readFileSync('src/styles.css', 'utf8');

// Replace the :root block with Light Luxury Palette
const oldRootMatch = css.match(/:root\s*\{[\s\S]*?--motion-base:\s*250ms;/);
if (oldRootMatch) {
  const newRoot = `:root {
  color-scheme: light;
  /* ── Light Luxury Colour System ── */
  --color-page: #F7F3EB;           /* Warm Ivory */
  --color-section: #FFFFFF;        /* Pure White */
  --color-section-ivory: #F7F3EB;  /* Warm Ivory */
  --color-section-sand: #E9E0D1;   /* Sand Beige */
  --color-card: #FFFFFF;           /* Pure White */
  --color-card-raised: #FFFFFF;
  --color-border: #E9E0D1;         /* Sand Beige */
  --color-border-strong: #C5A46D;  /* Champagne Gold */
  --color-navy: #10213D;           /* Midnight Navy */
  --color-navy-hover: #172d52;
  --color-gold: #C5A46D;           /* Champagne Gold */
  --color-gold-hover: #b89356;
  --color-burgundy: #7C2638;       /* Soft Burgundy */
  --color-burgundy-hover: #651e2d;
  --color-blue: #10213D;
  --color-blue-ink: #10213D;
  --color-peach: #C5A46D;
  --color-card-dark: #FFFFFF;
  --color-card-raised-dark: #F7F3EB;
  --color-focus: #10213D;
  --color-text: #10213D;           /* Midnight Navy text */
  --color-muted: #737373;          /* Secondary Text */
  --color-soft: #737373;
  --color-lavender: #F7F3EB;
  --color-dark-muted: #737373;
  --color-dark-border: #E9E0D1;
  --color-dark-border-strong: #C5A46D;
  --color-glass: rgb(255 255 255 / 0.96);
  --color-glass-border: rgb(16 33 61 / 0.12);
  --color-blue-wash-soft: rgb(197 164 109 / 0.12);
  --color-lavender-wash: rgb(247 243 235 / 0.80);
  --color-pattern-line: rgb(16 33 61 / 0.05);
  --color-dark-pattern-line: rgb(16 33 61 / 0.05);
  --color-modal-backdrop: rgb(16 33 61 / 0.70);
  --overlay-navy-94: rgb(16 33 61 / 0.94);
  --overlay-navy-93: rgb(16 33 61 / 0.93);
  --overlay-navy-88: rgb(16 33 61 / 0.88);
  --overlay-navy-82: rgb(16 33 61 / 0.82);
  --overlay-navy-80: rgb(16 33 61 / 0.80);
  --overlay-navy-78: rgb(16 33 61 / 0.78);
  --overlay-navy-72: rgb(16 33 61 / 0.72);
  --overlay-navy-58: rgb(16 33 61 / 0.58);
  --overlay-navy-55: rgb(16 33 61 / 0.55);
  --overlay-navy-38: rgb(16 33 61 / 0.38);
  --overlay-navy-32: rgb(16 33 61 / 0.32);
  --overlay-navy-20: rgb(16 33 61 / 0.20);
  --overlay-navy-10: rgb(16 33 61 / 0.10);
  --overlay-navy-08: rgb(16 33 61 / 0.08);
  --overlay-navy-04: rgb(16 33 61 / 0.04);
  --overlay-navy-02: rgb(16 33 61 / 0.02);
  --font-display: "Playfair Display", "Cormorant Garamond", "Times New Roman", serif;
  --font-body: "Inter", "Segoe UI", sans-serif;
  --type-xs: 0.75rem;
  --type-sm: 0.875rem;
  --type-base: 1rem;
  --type-lg: 1.125rem;
  --type-xl: 1.5rem;
  --type-2xl: clamp(2rem, 3.8vw, 3.5rem);
  --type-hero: clamp(3.5rem, 7vw, 6rem);
  --space-1: 0.25rem;
  --space-2: 0.5rem;
  --space-3: 0.75rem;
  --space-4: 1rem;
  --space-5: 1.25rem;
  --space-6: 1.5rem;
  --space-8: 2rem;
  --space-10: 2.5rem;
  --space-12: 3rem;
  --space-16: 4rem;
  --space-20: 5rem;
  --space-24: 6rem;
  --space-32: 8rem;
  --radius-sm: 0.375rem;
  --radius-control: 0.5rem;
  --radius-card: 0.875rem;
  --radius-panel: 1.25rem;
  --radius-pill: 100vmax;
  --shadow-card: 0 4px 20px rgb(16 33 61 / 0.06);
  --shadow-menu: 0 10px 30px rgb(16 33 61 / 0.12);
  --container-width: 78rem;
  --page-gutter: clamp(1.25rem, 4vw, 3rem);
  --section-padding: clamp(4rem, 6vw, 6.5rem);
  --header-height: 5.25rem;
  --button-height: 2.875rem;
  --icon-size: 1.25rem;
  --ratio-hero: 16 / 9;
  --ratio-detail: 16 / 9;
  --ratio-card: 4 / 3;
  --ratio-banner: 21 / 9;
  --motion-fast: 150ms;
  --motion-base: 250ms;`;
  css = css.replace(oldRootMatch[0], newRoot);
}

// Global color replacements for older palettes
css = css.replaceAll('#49372D', '#10213D');
css = css.replaceAll('#211C18', '#10213D');
css = css.replaceAll('#A88958', '#C5A46D');
css = css.replaceAll('#D8C3A5', '#E9E0D1');
css = css.replaceAll('#F5F0E7', '#F7F3EB');
css = css.replaceAll('#FDFBF7', '#F7F3EB');
css = css.replaceAll('#0F4C3A', '#10213D');
css = css.replaceAll('#092F26', '#10213D');

// Additional Light Luxury comprehensive CSS
const lightLuxuryStyles = `
/* ============================================================================
   LIGHT LUXURY THEME ENHANCEMENTS & DASHBOARDS
   ============================================================================ */

body {
  background-color: var(--color-page);
  color: var(--color-text);
  font-family: var(--font-body);
}

/* Site Header */
.site-header {
  background-color: #10213D !important;
  border-bottom: 1px solid rgba(197, 164, 109, 0.25);
  box-shadow: 0 4px 20px rgba(16, 33, 61, 0.15);
  color: #FFFFFF;
}

.brand-monogram {
  background: linear-gradient(135deg, #C5A46D, #E9E0D1);
  color: #10213D !important;
  font-weight: 800;
  border-radius: 4px;
}

.brand-caption {
  color: #FFFFFF !important;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.brand-location {
  color: #C5A46D !important;
  font-size: 0.65rem;
  letter-spacing: 0.15em;
  font-weight: 600;
}

.main-nav a {
  color: rgba(255, 255, 255, 0.88);
  font-weight: 500;
  transition: color 0.2s ease;
}

.main-nav a:hover,
.main-nav a.active {
  color: #C5A46D !important;
}

.nav-dropdown-trigger {
  color: rgba(255, 255, 255, 0.88);
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}

.nav-dropdown-trigger:hover {
  color: #C5A46D;
}

.nav-portals-btn {
  background: rgba(197, 164, 109, 0.15);
  border: 1px solid rgba(197, 164, 109, 0.4);
  padding: 0.4rem 0.8rem;
  border-radius: 4px;
  color: #C5A46D;
}

.nav-dropdown-menu {
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  box-shadow: 0 10px 30px rgba(16, 33, 61, 0.12);
  border-radius: 8px;
  padding: 0.75rem 0;
}

.nav-dropdown-menu a {
  color: #10213D !important;
  padding: 0.6rem 1.25rem;
}

.nav-dropdown-menu a:hover {
  background: #F7F3EB;
  color: #7C2638 !important;
}

.account-link {
  color: #FFFFFF;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  font-weight: 500;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.25);
  padding: 0.5rem 1rem;
  border-radius: 4px;
  transition: all 0.2s ease;
}

.account-link:hover {
  border-color: #C5A46D;
  color: #C5A46D;
}

/* Hero Section */
.home-hero {
  position: relative;
  min-height: 82vh;
  display: flex;
  align-items: center;
  overflow: hidden;
}

.home-hero-video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 65%;
  filter: brightness(0.92) contrast(1.02);
}

.home-hero-shade-light {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    to right,
    rgba(16, 33, 61, 0.85) 0%,
    rgba(16, 33, 61, 0.55) 55%,
    rgba(16, 33, 61, 0.25) 100%
  );
}

.home-hero-content {
  position: relative;
  z-index: 2;
  max-width: 48rem;
  padding: 5rem var(--page-gutter);
  color: #FFFFFF;
}

.home-hero-content h1 {
  color: #FFFFFF;
  font-family: var(--font-display);
  font-size: clamp(2.8rem, 6vw, 4.5rem);
  line-height: 1.1;
  margin: 1.25rem 0;
}

.home-hero-content h1 em {
  color: #C5A46D;
  font-style: italic;
}

.home-hero-content p {
  color: rgba(255, 255, 255, 0.9);
  font-size: 1.2rem;
  line-height: 1.6;
  margin-bottom: 2rem;
  max-width: 38rem;
}

.hero-location-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  background: rgba(197, 164, 109, 0.2);
  border: 1px solid rgba(197, 164, 109, 0.6);
  padding: 0.35rem 0.85rem;
  border-radius: 100px;
  color: #C5A46D;
  font-size: 0.78rem;
  font-weight: 600;
  letter-spacing: 0.1em;
}

.hero-actions {
  display: flex;
  gap: 1rem;
  flex-wrap: wrap;
}

/* Buttons */
.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.75rem 1.6rem;
  font-weight: 600;
  font-size: 0.95rem;
  border-radius: 6px;
  cursor: pointer;
  text-decoration: none;
  transition: all 0.2s ease;
}

.button--navy {
  background-color: #10213D;
  color: #FFFFFF;
  border: 1px solid #10213D;
}

.button--navy:hover {
  background-color: #172d52;
  border-color: #C5A46D;
  color: #C5A46D;
}

.button--gold {
  background-color: #C5A46D;
  color: #10213D;
  border: 1px solid #C5A46D;
}

.button--gold:hover {
  background-color: #b89356;
  color: #FFFFFF;
}

.button--burgundy {
  background-color: #7C2638;
  color: #FFFFFF;
  border: 1px solid #7C2638;
}

.button--burgundy:hover {
  background-color: #651e2d;
}

.button--outline {
  background-color: transparent;
  color: #FFFFFF;
  border: 1px solid rgba(255, 255, 255, 0.6);
}

.button--outline:hover {
  border-color: #C5A46D;
  color: #C5A46D;
  background: rgba(255, 255, 255, 0.08);
}

.button--sm {
  padding: 0.45rem 1rem;
  font-size: 0.85rem;
}

.button--xs {
  padding: 0.25rem 0.6rem;
  font-size: 0.75rem;
}

.button--full {
  width: 100%;
}

/* Booking Search Panel Below Hero */
.booking-shell {
  margin-top: -3.5rem;
  position: relative;
  z-index: 10;
  padding: 0 var(--page-gutter);
}

.booking-panel {
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  border-radius: 12px;
  box-shadow: 0 10px 35px rgba(16, 33, 61, 0.08);
  padding: 1.75rem 2rem;
}

.booking-panel-title {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin-bottom: 1.25rem;
}

.panel-badge {
  background: #F7F3EB;
  color: #7C2638;
  border: 1px solid #E9E0D1;
  padding: 0.25rem 0.75rem;
  border-radius: 4px;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.booking-search-grid-light {
  display: grid;
  grid-template-columns: 1.2fr 1.2fr 1fr 1fr auto;
  gap: 1rem;
  align-items: flex-end;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.field-label {
  font-size: 0.8rem;
  font-weight: 600;
  color: #10213D;
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.field-icon {
  color: #C5A46D;
}

.field-input {
  background: #F7F3EB;
  border: 1px solid #E9E0D1;
  border-radius: 6px;
  padding: 0.65rem 0.85rem;
  font-size: 0.9rem;
  color: #10213D;
  font-weight: 500;
  width: 100%;
}

.field-input:focus {
  outline: none;
  border-color: #C5A46D;
  background: #FFFFFF;
}

.field-row-split {
  display: grid;
  grid-template-columns: 1.3fr 1fr;
  gap: 0.5rem;
}

.booking-submit-btn {
  height: 2.85rem;
  align-self: flex-end;
  white-space: nowrap;
}

/* Sections */
.section {
  padding: var(--section-padding) 0;
}

.section--ivory {
  background-color: #F7F3EB;
}

.section--sand {
  background-color: #FFFFFF;
  border-top: 1px solid #E9E0D1;
  border-bottom: 1px solid #E9E0D1;
}

.section-title h2 {
  font-family: var(--font-display);
  font-size: clamp(2rem, 3.5vw, 3rem);
  color: #10213D;
  margin: 0.5rem 0 0.75rem;
}

.section-subtitle {
  color: #737373;
  font-size: 1.05rem;
  max-width: 40rem;
  margin: 0 auto;
}

.section-overline {
  color: #C5A46D;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.15em;
  text-transform: uppercase;
}

/* Vehicle Cards */
.vehicle-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(20rem, 1fr));
  gap: 1.75rem;
  margin-top: 2rem;
}

.vehicle-card {
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 4px 16px rgba(16, 33, 61, 0.04);
  transition: transform 0.25s ease, box-shadow 0.25s ease;
  display: flex;
  flex-direction: column;
}

.vehicle-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 12px 30px rgba(16, 33, 61, 0.1);
  border-color: #C5A46D;
}

.vehicle-image-link-wrap {
  position: relative;
  aspect-ratio: 16 / 10;
  background: #F7F3EB;
  overflow: hidden;
}

.vehicle-image-link img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.4s ease;
}

.vehicle-card:hover .vehicle-image-link img {
  transform: scale(1.04);
}

.vehicle-card-badge {
  position: absolute;
  top: 0.85rem;
  left: 0.85rem;
  background: rgba(16, 33, 61, 0.85);
  color: #FFFFFF;
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  padding: 0.25rem 0.65rem;
  border-radius: 4px;
}

.vehicle-card-fav {
  position: absolute;
  top: 0.85rem;
  right: 0.85rem;
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  border-radius: 50%;
  width: 2rem;
  height: 2rem;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.vehicle-card-body {
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  flex-grow: 1;
}

.vehicle-card-title {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 0.85rem;
}

.vehicle-year {
  font-size: 0.75rem;
  color: #737373;
  font-weight: 500;
}

.vehicle-card-title h3 {
  font-family: var(--font-display);
  font-size: 1.25rem;
  color: #10213D;
  margin: 0.15rem 0 0;
}

.vehicle-price {
  text-align: right;
  line-height: 1.2;
}

.vehicle-price strong {
  font-size: 1.25rem;
  color: #7C2638;
}

.vehicle-price span {
  font-size: 0.75rem;
  color: #737373;
}

.vehicle-meta-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.5rem;
  padding: 0.75rem 0;
  border-top: 1px solid #F7F3EB;
  border-bottom: 1px solid #F7F3EB;
  margin-bottom: 1rem;
}

.vehicle-meta-grid span {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.78rem;
  color: #737373;
}

.vehicle-meta-grid svg {
  color: #C5A46D;
}

.vehicle-card-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.65rem;
  margin-top: auto;
}

/* Fleet Controls & Category Tabs */
.fleet-category-tabs {
  display: flex;
  gap: 0.5rem;
  overflow-x: auto;
  padding-bottom: 0.75rem;
  margin-bottom: 1.25rem;
  border-bottom: 1px solid #E9E0D1;
}

.fleet-cat-tab {
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  color: #10213D;
  padding: 0.5rem 1.25rem;
  border-radius: 100px;
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.2s ease;
}

.fleet-cat-tab:hover {
  border-color: #C5A46D;
  color: #7C2638;
}

.fleet-cat-tab.is-active {
  background: #10213D;
  color: #FFFFFF;
  border-color: #10213D;
}

.fleet-search-bar-row {
  display: flex;
  gap: 1rem;
  margin-bottom: 1.5rem;
}

.fleet-search-field {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  border-radius: 8px;
  padding: 0.65rem 1rem;
  flex-grow: 1;
}

.fleet-search-field input {
  border: none;
  outline: none;
  width: 100%;
  font-size: 0.95rem;
  color: #10213D;
}

/* Vehicle Details Split Layout */
.detail-split-layout {
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  gap: 2.5rem;
  margin-top: 1.5rem;
  align-items: flex-start;
}

.detail-gallery-main-frame {
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 4px 20px rgba(16, 33, 61, 0.05);
}

.detail-gallery-main-frame img {
  width: 100%;
  height: auto;
  display: block;
}

.detail-gallery-thumbnails {
  display: flex;
  gap: 0.75rem;
  margin-top: 1rem;
  overflow-x: auto;
}

.detail-gallery-thumbnail {
  border: 2px solid #E9E0D1;
  border-radius: 6px;
  overflow: hidden;
  width: 5rem;
  height: 3.5rem;
  cursor: pointer;
  padding: 0;
  background: #FFFFFF;
}

.detail-gallery-thumbnail.is-active {
  border-color: #C5A46D;
}

.detail-specs-card {
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  border-radius: 12px;
  padding: 2rem;
  margin-top: 2rem;
}

.detail-specs-card h2 {
  font-family: var(--font-display);
  font-size: 1.6rem;
  color: #10213D;
  margin: 0.35rem 0 1.5rem;
}

.spec-grid-rich {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
  gap: 1.25rem;
}

.spec-rich-item {
  display: flex;
  gap: 0.75rem;
  align-items: center;
}

.spec-icon-wrap {
  width: 2.5rem;
  height: 2.5rem;
  background: #F7F3EB;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #C5A46D;
}

.spec-label {
  font-size: 0.75rem;
  color: #737373;
  display: block;
}

.spec-val {
  font-size: 0.9rem;
  color: #10213D;
}

/* Right Col: Booking Form Card */
.booking-form-card {
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  border-radius: 12px;
  box-shadow: 0 10px 30px rgba(16, 33, 61, 0.08);
  padding: 2rem;
  position: sticky;
  top: 6.5rem;
}

.booking-card-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 1.25rem;
  border-bottom: 1px solid #E9E0D1;
  margin-bottom: 1.25rem;
}

.badge-navy {
  background: #10213D;
  color: #FFFFFF;
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  padding: 0.25rem 0.65rem;
  border-radius: 4px;
}

.booking-card-price strong {
  font-size: 1.6rem;
  color: #7C2638;
}

.vehicle-booking-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.form-field label {
  font-size: 0.8rem;
  font-weight: 600;
  color: #10213D;
}

.form-field input,
.form-field select {
  background: #F7F3EB;
  border: 1px solid #E9E0D1;
  border-radius: 6px;
  padding: 0.65rem 0.85rem;
  font-size: 0.9rem;
  color: #10213D;
}

.form-field input:focus,
.form-field select:focus {
  outline: none;
  border-color: #C5A46D;
  background: #FFFFFF;
}

.form-field-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
}

.booking-price-breakdown {
  background: #F7F3EB;
  border: 1px solid #E9E0D1;
  border-radius: 8px;
  padding: 1.25rem;
  margin: 0.5rem 0;
}

.booking-price-breakdown h4 {
  font-size: 0.9rem;
  color: #10213D;
  margin: 0 0 0.75rem;
  font-weight: 700;
}

.breakdown-row {
  display: flex;
  justify-content: space-between;
  font-size: 0.85rem;
  margin-bottom: 0.35rem;
  color: #737373;
}

.breakdown-total {
  display: flex;
  justify-content: space-between;
  font-size: 1.1rem;
  color: #10213D;
  border-top: 1px dashed #E9E0D1;
  padding-top: 0.75rem;
  margin-top: 0.5rem;
}

.breakdown-total strong {
  color: #7C2638;
}

/* Dashboards (Customer, Admin, Vendor) */
.site-shell--dashboard {
  background: #F7F3EB;
}

.dash-container {
  display: grid;
  grid-template-columns: 17rem 1fr;
  min-height: 100vh;
  background: #F7F3EB;
}

.dash-sidebar {
  background: #10213D;
  color: #FFFFFF;
  padding: 1.5rem 1rem;
  display: flex;
  flex-direction: column;
  position: sticky;
  top: 0;
  height: 100vh;
  overflow-y: auto;
}

.dash-brand-link {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  text-decoration: none;
  color: #FFFFFF;
  padding-bottom: 1.5rem;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

.dash-brand-name {
  font-size: 0.95rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #FFFFFF;
}

.dash-brand-sub {
  font-size: 0.7rem;
  color: #C5A46D;
  display: block;
}

.dash-user-card {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem 0.5rem;
  margin: 1rem 0;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.05);
}

.dash-avatar {
  width: 2.4rem;
  height: 2.4rem;
  border-radius: 50%;
  background: #C5A46D;
  color: #10213D;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 0.9rem;
}

.dash-user-info strong {
  display: block;
  font-size: 0.85rem;
  color: #FFFFFF;
}

.dash-verified-badge {
  font-size: 0.7rem;
  color: #10b981;
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}

.dash-nav {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  margin-top: 0.5rem;
  flex-grow: 1;
}

.dash-nav-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border-radius: 6px;
  color: rgba(255, 255, 255, 0.8);
  font-size: 0.9rem;
  font-weight: 500;
  background: transparent;
  border: none;
  cursor: pointer;
  text-align: left;
  transition: all 0.15s ease;
  width: 100%;
}

.dash-nav-item:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #FFFFFF;
}

.dash-nav-item.is-active {
  background: #7C2638 !important; /* Soft Burgundy for selected state */
  color: #FFFFFF !important;
  font-weight: 600;
}

.dash-sidebar-bottom {
  margin-top: auto;
  padding-top: 1rem;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}

.dash-logout-btn {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: rgba(255, 255, 255, 0.6);
  font-size: 0.85rem;
  text-decoration: none;
  padding: 0.5rem;
}

.dash-logout-btn:hover {
  color: #C5A46D;
}

.dash-main {
  padding: 2rem 2.5rem;
  background: #F7F3EB;
}

.dash-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 2rem;
  padding-bottom: 1.5rem;
  border-bottom: 1px solid #E9E0D1;
}

.dash-eyebrow {
  font-size: 0.75rem;
  font-weight: 700;
  color: #C5A46D;
  letter-spacing: 0.1em;
}

.dash-title {
  font-family: var(--font-display);
  font-size: 1.85rem;
  color: #10213D;
  margin: 0.25rem 0 0;
}

.dash-top-actions {
  display: flex;
  gap: 0.75rem;
}

.dash-metrics-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 1.25rem;
  margin-bottom: 2rem;
}

.dash-metric-card {
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  border-radius: 10px;
  padding: 1.25rem;
  display: flex;
  gap: 1rem;
  align-items: center;
  box-shadow: 0 2px 12px rgba(16, 33, 61, 0.04);
}

.dash-metric-icon {
  width: 3.2rem;
  height: 3.2rem;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.bg-navy-light { background: rgba(16, 33, 61, 0.08); }
.bg-gold-light { background: rgba(197, 164, 109, 0.15); }
.bg-burgundy-light { background: rgba(124, 38, 56, 0.1); }
.bg-green-light { background: rgba(16, 185, 129, 0.1); }

.text-navy { color: #10213D; }
.text-gold { color: #C5A46D; }
.text-burgundy { color: #7C2638; }
.text-green { color: #10b981; }
.text-success { color: #10b981; }

.dash-metric-label {
  font-size: 0.8rem;
  color: #737373;
  display: block;
}

.dash-metric-val {
  font-size: 1.5rem;
  color: #10213D;
  display: block;
  line-height: 1.2;
}

.dash-metric-hint {
  font-size: 0.72rem;
  display: block;
  margin-top: 0.2rem;
}

.dash-card {
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  border-radius: 12px;
  padding: 1.75rem;
  box-shadow: 0 4px 16px rgba(16, 33, 61, 0.04);
  margin-bottom: 2rem;
}

.dash-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1.5rem;
}

.dash-card-header h3 {
  font-family: var(--font-display);
  font-size: 1.35rem;
  color: #10213D;
  margin: 0;
}

.dash-featured-booking {
  border-left: 4px solid #C5A46D;
}

.dash-pickup-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1.5rem;
  padding: 1rem 0;
}

.dash-pickup-point {
  display: flex;
  gap: 0.75rem;
}

.dash-pickup-point strong {
  display: block;
  font-size: 0.95rem;
  color: #10213D;
  margin: 0.2rem 0;
}

.dash-pickup-point .time-label {
  font-size: 0.8rem;
  color: #737373;
}

.dash-pickup-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-top: 1px solid #F7F3EB;
  padding-top: 1rem;
  margin-top: 0.75rem;
}

.dash-pickup-specs {
  font-size: 0.82rem;
  color: #737373;
}

/* Tables */
.dash-table-wrap {
  overflow-x: auto;
}

.dash-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}

.dash-table th {
  background: #F7F3EB;
  color: #10213D;
  font-weight: 600;
  text-align: left;
  padding: 0.85rem 1rem;
  border-bottom: 1px solid #E9E0D1;
}

.dash-table td {
  padding: 1rem;
  border-bottom: 1px solid #F7F3EB;
  color: #10213D;
}

.dash-table tr:hover td {
  background: #FDFBF7;
}

.status-badge {
  padding: 0.25rem 0.65rem;
  border-radius: 100px;
  font-size: 0.75rem;
  font-weight: 600;
  display: inline-block;
  text-transform: capitalize;
}

.status-confirmed {
  background: rgba(16, 185, 129, 0.12);
  color: #065f46;
}

.status-completed {
  background: rgba(16, 33, 61, 0.08);
  color: #10213D;
}

.status-enquiry {
  background: rgba(197, 164, 109, 0.2);
  color: #785a28;
}

/* Offers Showcase */
.offers-showcase-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(22rem, 1fr));
  gap: 1.75rem;
}

.offer-showcase-card {
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  border-radius: 12px;
  padding: 1.75rem;
  position: relative;
  box-shadow: 0 4px 16px rgba(16, 33, 61, 0.04);
}

.offer-showcase-badge {
  position: absolute;
  top: 1rem;
  right: 1rem;
  background: #F7F3EB;
  color: #7C2638;
  font-size: 0.72rem;
  font-weight: 700;
  padding: 0.2rem 0.6rem;
  border-radius: 4px;
}

.offer-showcase-header {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  margin-bottom: 0.75rem;
}

.offer-discount {
  font-size: 1.5rem;
  font-weight: 800;
  color: #7C2638;
}

.offer-code-pill {
  background: #10213D;
  color: #FFFFFF;
  padding: 0.25rem 0.65rem;
  border-radius: 4px;
  font-weight: 700;
  font-size: 0.85rem;
  letter-spacing: 0.08em;
}

.offer-showcase-card h3 {
  font-family: var(--font-display);
  font-size: 1.25rem;
  color: #10213D;
  margin: 0 0 0.5rem;
}

.offer-showcase-card p {
  color: #737373;
  font-size: 0.9rem;
  line-height: 1.5;
  margin-bottom: 1.25rem;
}

.offer-showcase-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-top: 1px solid #F7F3EB;
  padding-top: 1rem;
}

.offer-validity-text {
  font-size: 0.75rem;
  color: #737373;
}

/* Service feature cards on Homepage */
.service-cards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr));
  gap: 1.5rem;
  margin-top: 2rem;
}

.service-feature-card {
  background: #FFFFFF;
  border: 1px solid #E9E0D1;
  border-radius: 12px;
  padding: 1.75rem;
  text-decoration: none;
  display: flex;
  flex-direction: column;
  transition: all 0.25s ease;
}

.service-feature-card:hover {
  transform: translateY(-4px);
  border-color: #C5A46D;
  box-shadow: 0 8px 24px rgba(16, 33, 61, 0.08);
}

.service-feature-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
}

.service-feature-num {
  font-size: 0.85rem;
  font-weight: 700;
  color: #C5A46D;
}

.service-feature-icon {
  width: 2.8rem;
  height: 2.8rem;
  border-radius: 8px;
  background: #F7F3EB;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #10213D;
}

.service-feature-card h3 {
  font-family: var(--font-display);
  font-size: 1.2rem;
  color: #10213D;
  margin: 0 0 0.5rem;
}

.service-feature-card p {
  color: #737373;
  font-size: 0.88rem;
  line-height: 1.5;
  margin-bottom: 1.25rem;
}

.service-feature-link {
  color: #10213D;
  font-weight: 600;
  font-size: 0.85rem;
  display: flex;
  align-items: center;
  gap: 0.35rem;
  margin-top: auto;
}

/* Mobile Responsive Adjustments */
@media (max-width: 1024px) {
  .booking-search-grid-light {
    grid-template-columns: 1fr 1fr;
  }
  .booking-submit-btn {
    grid-column: span 2;
  }
  .detail-split-layout {
    grid-template-columns: 1fr;
  }
  .dash-container {
    grid-template-columns: 1fr;
  }
  .dash-sidebar {
    position: relative;
    height: auto;
  }
  .dash-metrics-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 640px) {
  .booking-search-grid-light {
    grid-template-columns: 1fr;
  }
  .field-row-split {
    grid-template-columns: 1fr;
  }
  .booking-submit-btn {
    grid-column: span 1;
  }
  .dash-metrics-grid {
    grid-template-columns: 1fr;
  }
  .dash-pickup-grid {
    grid-template-columns: 1fr;
  }
  .dash-main {
    padding: 1.25rem;
  }
}
`;

css += lightLuxuryStyles;
fs.writeFileSync('src/styles.css', css, 'utf8');
console.log('src/styles.css updated with Light Luxury system');
