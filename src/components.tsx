import { forwardRef, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  calculateGstBreakdown,
  formatINR,
  GST_RATE_PERCENT,
  type Vehicle,
  type VehicleFuel,
  type VehicleTransmission,
} from "./data";
import { WhatsAppIcon } from "./icons";
import { useAuth } from "./auth";
import {
  CARD_LIFT_HOVER,
  LUXURY_EASE,
  Reveal,
  SPRING_TACTILE,
  StaggerGroup,
  StaggerItem,
  TACTILE_TAP,
  cinematicImageVariant,
  dropdownVariants,
  fadeUpVariant,
  staggerContainer,
} from "./motion";
import {
  Heart,
  Car,
  Fuel,
  Users,
  Gauge,
  Calendar,
  Clock,
  MapPin,
  Search,
  User,
  ChevronDown,
  ArrowRight,
  Filter,
  LayoutDashboard,
  LocateFixed,
  Loader2,
} from "lucide-react";

export function ArrowIcon({ diagonal = false }: { diagonal?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={diagonal ? "arrow-icon arrow-icon--diagonal" : "arrow-icon"}
      viewBox="0 0 20 20"
      fill="none"
    >
      <path d="M3.5 10h12m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function BrandMark() {
  return (
    <Link aria-label="Drive Your Dreams home" className="brand" to="/">
      <motion.span
        aria-hidden="true"
        className="brand-monogram"
        transition={{ duration: 0.2, ease: LUXURY_EASE }}
        whileHover={{ scale: 1.05 }}
        whileTap={TACTILE_TAP}
      >
        DYD
      </motion.span>
      <span className="brand-text-wrap">
        <span className="brand-caption">DRIVE YOUR DREAMS</span>
        <span className="brand-location">LUCKNOW · PREMIER FLEET</span>
      </span>
    </Link>
  );
}

function NavActiveIndicator() {
  return (
    <motion.span
      aria-hidden="true"
      className="nav-active-indicator"
      layoutId="header-active-indicator"
      transition={SPRING_TACTILE}
    />
  );
}

export function Header({ onOpenWorkspace }: { onOpenWorkspace: () => void }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<"fleet" | "portals" | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const mainNavRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  function closeNavigation() {
    setMenuOpen(false);
    setOpenDropdown(null);
  }

  function toggleDropdown(name: "fleet" | "portals") {
    setOpenDropdown((current) => (current === name ? null : name));
  }

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [menuOpen]);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !headerRef.current?.contains(event.target)) {
        closeNavigation();
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeNavigation();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const isHomeActive = pathname === "/";
  const isFleetActive = pathname.startsWith("/fleet");
  const isOffersActive = pathname.startsWith("/offers");
  const isAboutActive = pathname.startsWith("/about");
  const isContactActive = pathname.startsWith("/contact");

  return (
    <motion.header
      animate={{ y: 0, opacity: 1 }}
      className="site-header"
      initial={{ y: -8, opacity: 0.94 }}
      ref={headerRef}
      transition={{ duration: 0.42, ease: LUXURY_EASE }}
    >
      <div className="header-inner">
        <BrandMark />

        <nav
          aria-label="Main navigation"
          className={menuOpen ? "main-nav is-open" : "main-nav"}
          id="primary-nav"
          ref={mainNavRef}
        >
          <NavLink end onClick={closeNavigation} to="/">
            <span>Home</span>
            {isHomeActive && <NavActiveIndicator />}
          </NavLink>

          {/* Our Fleet Dropdown */}
          <div className={`nav-dropdown${isFleetActive ? " is-current" : ""}`}>
            <button
              aria-expanded={openDropdown === "fleet"}
              className="nav-dropdown-trigger"
              onClick={() => toggleDropdown("fleet")}
              type="button"
            >
              <span>Our Fleet</span>
              <motion.span
                animate={{ rotate: openDropdown === "fleet" ? 180 : 0 }}
                className="nav-chevron-wrap"
                transition={{ duration: 0.22, ease: LUXURY_EASE }}
              >
                <ChevronDown size={14} className="nav-chevron" />
              </motion.span>
              {isFleetActive && <NavActiveIndicator />}
            </button>
            <div className="nav-dropdown-anchor">
              <AnimatePresence>
                {openDropdown === "fleet" && (
                  <motion.div
                    animate="animate"
                    className="nav-dropdown-menu nav-dropdown-menu--fleet is-open"
                    exit="exit"
                    initial="initial"
                    variants={dropdownVariants}
                  >
                    <Link className="dropdown-feature" onClick={closeNavigation} to="/fleet">
                      View All 13 Cars <ArrowRight size={14} />
                    </Link>
                    <div className="dropdown-categories-list">
                      <Link onClick={closeNavigation} to="/fleet?category=Luxury">Luxury Sedans (BMW, Audi)</Link>
                      <Link onClick={closeNavigation} to="/fleet?category=SUV">SUVs (Scorpio N, Thar ROXX, XUV700)</Link>
                      <Link onClick={closeNavigation} to="/fleet?category=Sedan">Executive Sedans (Verna, City, Ciaz)</Link>
                      <Link onClick={closeNavigation} to="/fleet?category=MUV">Family MUVs (Kia Carens)</Link>
                      <Link onClick={closeNavigation} to="/fleet?category=Hatchback">Compact &amp; Hatchback (Kia Sonet)</Link>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <NavLink onClick={closeNavigation} to="/offers">
            <span>Offers</span>
            {isOffersActive && <NavActiveIndicator />}
          </NavLink>
          <NavLink onClick={closeNavigation} to="/about">
            <span>About</span>
            {isAboutActive && <NavActiveIndicator />}
          </NavLink>
          <NavLink onClick={closeNavigation} to="/contact">
            <span>Contact</span>
            {isContactActive && <NavActiveIndicator />}
          </NavLink>

          {/* Portals Dropdown for easy switching */}
          <div className="nav-dropdown portals-dropdown">
            <button
              aria-expanded={openDropdown === "portals"}
              className="nav-dropdown-trigger nav-portals-btn"
              onClick={() => toggleDropdown("portals")}
              type="button"
            >
              <LayoutDashboard size={15} /> Portals
              <motion.span
                animate={{ rotate: openDropdown === "portals" ? 180 : 0 }}
                className="nav-chevron-wrap"
                transition={{ duration: 0.22, ease: LUXURY_EASE }}
              >
                <ChevronDown size={14} />
              </motion.span>
            </button>
            <div className="nav-dropdown-anchor">
              <AnimatePresence>
                {openDropdown === "portals" && (
                  <motion.div
                    animate="animate"
                    className="nav-dropdown-menu nav-dropdown-menu--portals is-open"
                    exit="exit"
                    initial="initial"
                    variants={dropdownVariants}
                  >
                    {user?.role !== "admin" && (
                      <Link onClick={closeNavigation} to="/dashboard">Customer Portal</Link>
                    )}
                    <Link onClick={closeNavigation} to="/admin">Admin Dashboard</Link>
                    {user?.role !== "admin" && (
                      <Link onClick={closeNavigation} to="/vendor">Vendor Portal</Link>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {user ? (
            <>
              <Link
                className="nav-account-mobile"
                onClick={closeNavigation}
                to={user.role === "admin" ? "/admin" : user.role === "vendor" ? "/vendor" : "/dashboard"}
              >
                <User size={16} /> {user.fullName.split(" ")[0]} · Dashboard
              </Link>
              <button
                className="nav-account-mobile"
                onClick={async () => {
                  closeNavigation();
                  await logout();
                  navigate("/");
                }}
                type="button"
              >
                Sign Out
              </button>
            </>
          ) : (
            <button
              className="nav-account-mobile"
              onClick={() => {
                closeNavigation();
                onOpenWorkspace();
              }}
              type="button"
            >
              <User size={16} /> Login / Sign Up
            </button>
          )}
          <Link className="button button--primary nav-book-mobile" onClick={closeNavigation} to="/#booking">
            Book Now <ArrowIcon diagonal />
          </Link>
        </nav>

        <div className="header-actions">
          {user ? (
            <>
              <Link
                className="account-link"
                to={user.role === "admin" ? "/admin" : user.role === "vendor" ? "/vendor" : "/dashboard"}
              >
                <User size={16} /> <span>{user.fullName.split(" ")[0]}</span>
              </Link>
              <motion.button
                className="account-link"
                onClick={async () => {
                  await logout();
                  navigate("/");
                }}
                type="button"
                whileHover={{ y: -1 }}
                whileTap={TACTILE_TAP}
              >
                <span>Logout</span>
              </motion.button>
            </>
          ) : (
            <motion.button
              className="account-link"
              onClick={onOpenWorkspace}
              type="button"
              whileHover={{ y: -1 }}
              whileTap={TACTILE_TAP}
            >
              <User size={16} /> <span>Login / Sign Up</span>
            </motion.button>
          )}
          <motion.span
            className="header-book-motion"
            whileHover={{ y: -1 }}
            whileTap={TACTILE_TAP}
          >
            <Link className="button button--primary header-book" to="/#booking">
              Book Now <ArrowIcon diagonal />
            </Link>
          </motion.span>
        </div>

        <button
          aria-expanded={menuOpen}
          aria-controls="primary-nav"
          aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          className={`menu-toggle${menuOpen ? " is-open" : ""}`}
          onClick={() => setMenuOpen(!menuOpen)}
          ref={menuButtonRef}
          type="button"
        >
          <span />
          <span />
          <span />
        </button>
      </div>
    </motion.header>
  );
}

export function Footer({ onOpenPartnership }: { onOpenPartnership: () => void }) {
  return (
    <footer className="site-footer">
      <StaggerGroup className="footer-main" delayChildren={0} stagger={0.04}>
        <StaggerItem className="footer-brand-block" distance={14} duration={0.36}>
          <BrandMark />
          <p className="footer-tagline">
            Premium Car Rental &amp; Fleet Management · Lucknow, Uttar Pradesh.
          </p>
          <p className="footer-description">
            Curated self-drive and chauffeur-driven automotive rentals in Lucknow. Serving CCS International Airport (Amausi), Hazratganj, Gomti Nagar, and expressway outstation journeys.
          </p>
        </StaggerItem>
        <div className="footer-links">
          <StaggerItem distance={14} duration={0.36}>
            <span className="eyebrow">Explore</span>
            <Link to="/fleet">Our Fleet (13 Cars)</Link>
            <Link to="/services">Services &amp; Chauffeur</Link>
            <Link to="/offers">Promotions &amp; Coupons</Link>
            <Link to="/about">About DYD Lucknow</Link>
          </StaggerItem>
          <StaggerItem distance={14} duration={0.36}>
            <span className="eyebrow">Portals &amp; Workspaces</span>
            <Link to="/dashboard">Customer Dashboard</Link>
            <Link to="/admin">Admin Dashboard</Link>
            <Link to="/vendor">Vendor Fleet Portal</Link>
            <button className="footer-link-button" onClick={onOpenPartnership} type="button">
              Partner with us
            </button>
          </StaggerItem>
          <StaggerItem distance={14} duration={0.36}>
            <span className="eyebrow">Get in Touch</span>
            <Link to="/contact">Make an Enquiry</Link>
            <a
              href="https://wa.me/916390000439?text=Hello%20DRIVE%20YOUR%20DREAMS%2C%20I%20would%20like%20to%20enquire%20about%20your%20car%20rental%20services."
              rel="noreferrer"
              target="_blank"
            >
              WhatsApp Concierge
            </a>
            <span className="footer-phone">+91 6390000439</span>
            <span>Amausi Airport · Hazratganj · Gomti Nagar</span>
          </StaggerItem>
        </div>
      </StaggerGroup>
      <Reveal className="footer-bottom" delay={0.08} direction="none" duration={0.36}>
        <span>© {new Date().getFullYear()} DRIVE YOUR DREAMS (DYD). All rights reserved. Lucknow, India.</span>
        <span>Premium Automotive Excellence &amp; Fleet Mobility.</span>
      </Reveal>
    </footer>
  );
}

export function PageIntro({
  eyebrow,
  title,
  copy,
  image,
  accentArtwork,
  theme = "dark",
  className,
}: {
  eyebrow: string;
  title: ReactNode;
  copy?: string;
  image?: string;
  accentArtwork?: ReactNode;
  theme?: "dark" | "cream";
  className?: string;
}) {
  return (
    <section
      className={`page-intro${image ? " page-intro--image" : ""}${accentArtwork ? " page-intro--with-artwork" : ""}${theme === "cream" ? " page-intro--cream" : ""}${className ? ` ${className}` : ""}`}
    >
      {image && (
        <motion.div
          animate="visible"
          className="page-intro-image-wrap"
          initial="hidden"
          variants={cinematicImageVariant}
        >
          <Photo alt="" className="page-intro-image" loading="eager" src={image} />
        </motion.div>
      )}
      {accentArtwork ? (
        <div className="page-intro-split">
          <div className="page-intro-content">
            <motion.div
              animate={{ opacity: 1, y: 0 }}
              initial={{ opacity: 0, y: 10 }}
              transition={{ duration: 0.3, delay: 0, ease: LUXURY_EASE }}
            >
              <span className="eyebrow">{eyebrow}</span>
            </motion.div>
            <motion.div
              animate={{ opacity: 1, y: 0 }}
              initial={{ opacity: 0, y: 14 }}
              transition={{ duration: 0.34, delay: 0.05, ease: LUXURY_EASE }}
            >
              <h1>{title}</h1>
            </motion.div>
            {copy && (
              <motion.div
                animate={{ opacity: 1, y: 0 }}
                initial={{ opacity: 0, y: 10 }}
                transition={{ duration: 0.3, delay: 0.1, ease: LUXURY_EASE }}
              >
                <p>{copy}</p>
              </motion.div>
            )}
          </div>
          <div aria-hidden="true" className="page-intro-artwork">
            {accentArtwork}
          </div>
        </div>
      ) : (
        <div className="page-intro-content">
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            initial={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.3, delay: 0, ease: LUXURY_EASE }}
          >
            <span className="eyebrow">{eyebrow}</span>
          </motion.div>
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            initial={{ opacity: 0, y: 14 }}
            transition={{ duration: 0.34, delay: 0.05, ease: LUXURY_EASE }}
          >
            <h1>{title}</h1>
          </motion.div>
          {copy && (
            <motion.div
              animate={{ opacity: 1, y: 0 }}
              initial={{ opacity: 0, y: 10 }}
              transition={{ duration: 0.3, delay: 0.1, ease: LUXURY_EASE }}
            >
              <p>{copy}</p>
            </motion.div>
          )}
        </div>
      )}
    </section>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  copy,
  light = false,
}: {
  eyebrow: string;
  title: ReactNode;
  copy?: string;
  light?: boolean;
}) {
  return (
    <StaggerGroup className={`section-heading${light ? " section-heading--light" : ""}`} stagger={0.08}>
      <StaggerItem distance={12}>
        <span className="eyebrow">{eyebrow}</span>
      </StaggerItem>
      <StaggerItem distance={18}>
        <h2>{title}</h2>
      </StaggerItem>
      {copy && (
        <StaggerItem distance={14}>
          <p>{copy}</p>
        </StaggerItem>
      )}
    </StaggerGroup>
  );
}

export const VehicleCard = forwardRef<
  HTMLElement,
  {
    vehicle: Vehicle;
    compact?: boolean;
    querySuffix?: string;
  }
>(function VehicleCard({ vehicle, compact = false, querySuffix = "" }, ref) {
  const primaryPhoto = vehicle.photos?.find((photo) => photo.view === "primary");
  const [isFavorite, setIsFavorite] = useState(false);

  return (
    <motion.article
      ref={ref}
      animate="visible"
      className={`vehicle-card${compact ? " vehicle-card--compact" : ""}`}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.2 } }}
      initial="hidden"
      layout="position"
      variants={fadeUpVariant(20, 0.48)}
      viewport={{ once: true, amount: 0.04 }}
      whileHover={CARD_LIFT_HOVER}
      whileInView="visible"
    >
      <div className="vehicle-image-link-wrap">
        <Link
          aria-label={`View ${vehicle.name}`}
          className="vehicle-image-link"
          to={`/fleet/${vehicle.slug}${querySuffix}`}
        >
          <Photo
            alt={`${vehicle.name} exterior`}
            height={primaryPhoto?.height}
            placeholderName={vehicle.name}
            src={primaryPhoto?.src}
            width={primaryPhoto?.width}
          />
        </Link>
        <span className="vehicle-card-badge">{vehicle.bodyType || vehicle.category}</span>
        <motion.button
          aria-label="Add to favourites"
          className={`vehicle-card-fav ${isFavorite ? "is-active" : ""}`}
          onClick={(e) => {
            e.preventDefault();
            setIsFavorite(!isFavorite);
          }}
          type="button"
          whileTap={{ scale: 0.85 }}
        >
          <motion.span
            animate={isFavorite ? { scale: [1, 1.35, 0.95, 1] } : { scale: 1 }}
            style={{ display: "inline-flex" }}
            transition={{ duration: 0.35, ease: LUXURY_EASE }}
          >
            <Heart size={16} fill={isFavorite ? "#78634D" : "none"} color={isFavorite ? "#78634D" : "#29231E"} />
          </motion.span>
        </motion.button>
      </div>

      <div className="vehicle-card-body">
        <div className="vehicle-card-title">
          <div>
            <span className="vehicle-year">
              {vehicle.variant} · {vehicle.year}
            </span>
            <h3>{vehicle.name}</h3>
          </div>
          <div className="vehicle-price-stack">
            <p className="vehicle-price">
              <strong>{formatINR(vehicle.dailyPrice)}</strong>
              <span> / 24 hrs</span>
            </p>
            <span className="price-gst-subline">
              + {GST_RATE_PERCENT}% GST · {formatINR(calculateGstBreakdown(vehicle.dailyPrice).totalWithGst)} incl. GST
            </span>
          </div>
        </div>

        <div className="vehicle-meta-grid">
          <span title="Fuel Type">
            <Fuel size={14} /> {vehicle.fuel}
          </span>
          <span title="Transmission">
            <Gauge size={14} /> {vehicle.transmission}
          </span>
          <span title="Seating Capacity">
            <Users size={14} /> {vehicle.seats} seats
          </span>
          <span title="Daily Allowance">
            <Car size={14} /> {vehicle.kmPerDay} km/day
          </span>
        </div>

        {compact ? (
          <Link aria-label={`View ${vehicle.name}`} className="vehicle-card-arrow" to={`/fleet/${vehicle.slug}${querySuffix}`}>
            <ArrowIcon diagonal />
          </Link>
        ) : (
          <div className="vehicle-card-actions">
            <Link className="button button--outline button--sm" to={`/fleet/${vehicle.slug}${querySuffix}`}>
              View Details
            </Link>
            <Link
              className="button button--navy button--sm"
              to={`/fleet/${vehicle.slug}${querySuffix}#booking-form`}
            >
              Book Now
            </Link>
          </div>
        )}
      </div>
    </motion.article>
  );
});

export function TextLink({ to, children }: { to: string; children: string }) {
  return (
    <Link className="text-link" to={to}>
      {children} <ArrowIcon />
    </Link>
  );
}

export type FleetFilterValues = {
  query: string;
  category: "All" | string;
  fuel: "All" | VehicleFuel;
  transmission: "All" | VehicleTransmission;
  seats: "All" | "5" | "7";
  minPrice: number;
  maxPrice: number;
  sort: "default" | "price-asc" | "price-desc";
};

export function FleetFilterControls({
  values,
  minimumPrice,
  maximumPrice,
  resultCount,
  onChange,
  onClear,
}: {
  values: FleetFilterValues;
  minimumPrice: number;
  maximumPrice: number;
  resultCount: number;
  onChange: (values: Partial<FleetFilterValues>) => void;
  onClear: () => void;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const categories = ["All Cars", "Luxury", "SUV", "Sedan", "MUV", "Hatchback"];

  return (
    <section aria-label="Filter the vehicle fleet" className={`fleet-controls${mobileOpen ? " is-expanded" : ""}`}>
      {/* Category Tabs with sliding active indicator */}
      <div className="fleet-category-tabs" role="tablist">
        {categories.map((cat) => {
          const isActive = values.category === cat || (cat === "All Cars" && values.category === "All");
          return (
            <button
              key={cat}
              role="tab"
              aria-selected={isActive}
              className={`fleet-cat-tab ${isActive ? "is-active" : ""}`}
              onClick={() => onChange({ category: cat === "All Cars" ? "All" : cat })}
              type="button"
            >
              {isActive && (
                <motion.span
                  aria-hidden="true"
                  className="fleet-cat-tab-pill"
                  layoutId="fleet-active-tab-pill"
                  transition={SPRING_TACTILE}
                />
              )}
              <span className="fleet-cat-tab-label">{cat}</span>
            </button>
          );
        })}
      </div>

      <div className="fleet-search-bar-row">
        <label className="fleet-search-field">
          <Search size={18} className="search-icon" />
          <input
            autoComplete="off"
            onChange={(event) => onChange({ query: event.target.value })}
            placeholder="Search by vehicle name, model, fuel or specification..."
            type="search"
            value={values.query}
          />
        </label>
        <motion.button
          aria-controls="fleet-filter-panel"
          aria-expanded={mobileOpen}
          className="fleet-controls-toggle"
          onClick={() => setMobileOpen(!mobileOpen)}
          type="button"
          whileTap={TACTILE_TAP}
        >
          <Filter size={16} /> Filters
        </motion.button>
      </div>

      <div className={`fleet-filter-panel ${mobileOpen ? "is-open" : ""}`} id="fleet-filter-panel">
        <div className="fleet-filter-fields">
          <label>
            Fuel
            <select
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value === "All" || value === "Petrol" || value === "Diesel") onChange({ fuel: value });
              }}
              value={values.fuel}
            >
              <option value="All">All Fuels</option>
              <option value="Diesel">Diesel</option>
              <option value="Petrol">Petrol</option>
            </select>
          </label>
          <label>
            Transmission
            <select
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value === "All" || value === "Manual" || value === "Automatic") onChange({ transmission: value });
              }}
              value={values.transmission}
            >
              <option value="All">All Transmissions</option>
              <option value="Automatic">Automatic</option>
              <option value="Manual">Manual</option>
            </select>
          </label>
          <label>
            Seats
            <select
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value === "All" || value === "5" || value === "7") onChange({ seats: value });
              }}
              value={values.seats}
            >
              <option value="All">Any Seating</option>
              <option value="5">5 Seats</option>
              <option value="7">7 Seats</option>
            </select>
          </label>
          <fieldset className="fleet-price-range">
            <legend>Daily Price (₹)</legend>
            <label>
              <span>From</span>
              <input
                max={values.maxPrice}
                min={minimumPrice}
                onChange={(event) => {
                  const val = Number(event.target.value);
                  if (Number.isFinite(val)) onChange({ minPrice: val });
                }}
                step={500}
                type="number"
                value={values.minPrice}
              />
            </label>
            <label>
              <span>To</span>
              <input
                max={maximumPrice}
                min={values.minPrice}
                onChange={(event) => {
                  const val = Number(event.target.value);
                  if (Number.isFinite(val)) onChange({ maxPrice: val });
                }}
                step={500}
                type="number"
                value={values.maxPrice}
              />
            </label>
          </fieldset>
          <label>
            Sort By
            <select
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value === "default" || value === "price-asc" || value === "price-desc") onChange({ sort: value });
              }}
              value={values.sort}
            >
              <option value="default">Recommended</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
            </select>
          </label>
        </div>

        <div className="fleet-filter-footer">
          <p aria-live="polite">
            Showing{" "}
            <motion.strong
              animate={{ opacity: 1, y: 0 }}
              initial={{ opacity: 0.4, y: -4 }}
              key={resultCount}
              style={{ display: "inline-block" }}
              transition={{ duration: 0.2, ease: LUXURY_EASE }}
            >
              {resultCount}
            </motion.strong>{" "}
            {resultCount === 1 ? "car" : "cars"}
          </p>
          <button className="text-link" onClick={onClear} type="button">
            Reset Filters
          </button>
        </div>
      </div>
    </section>
  );
}

export const DOORSTEP_LOCATION_VALUE = "Doorstep Delivery (Hotel / Residence)";
export const SAME_AS_PICKUP_VALUE = "Same as Pickup Location";

export function isDoorstepLocation(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return normalized === DOORSTEP_LOCATION_VALUE.toLowerCase() || normalized.includes("doorstep delivery");
}

export const PICKUP_LOCATION_OPTIONS = [
  { value: "CCS International Airport (Amausi), Lucknow", label: "CCS International Airport (Amausi)" },
  { value: "Hazratganj Downtown, Lucknow", label: "Hazratganj Downtown" },
  { value: "Gomti Nagar, Lucknow", label: "Gomti Nagar & Shaheed Path" },
  { value: "Charbagh Railway Station, Lucknow", label: "Charbagh Railway Station" },
  { value: DOORSTEP_LOCATION_VALUE, label: "Doorstep Delivery (Hotel / Home)" },
] as const;

export const DROP_LOCATION_OPTIONS = [
  { value: SAME_AS_PICKUP_VALUE, label: "Same as Pickup Location" },
  { value: "CCS International Airport (Amausi), Lucknow", label: "CCS Airport (Amausi)" },
  { value: "Hazratganj Downtown, Lucknow", label: "Hazratganj Downtown" },
  { value: "Gomti Nagar, Lucknow", label: "Gomti Nagar" },
  { value: "Ayodhya Dham Outstation Drop", label: "Ayodhya Dham Outstation Drop" },
  { value: DOORSTEP_LOCATION_VALUE, label: "Doorstep Delivery (Hotel / Home)" },
] as const;

export type DoorstepCoordinates = {
  latitude: number | null;
  longitude: number | null;
};

export function DoorstepAddressField({
  id,
  label,
  value,
  onChange,
  onCoordinatesChange,
  placeholder = "House / Flat / Hotel name, Street, Locality, Lucknow, PIN code",
  required = true,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (nextAddress: string) => void;
  onCoordinatesChange?: (coords: DoorstepCoordinates) => void;
  placeholder?: string;
  required?: boolean;
}) {
  const [locating, setLocating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<"info" | "success" | "error">("info");

  function handleUseCurrentLocation() {
    if (locating) return;

    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setStatusTone("error");
      setStatusMessage("Location detection is not supported by this browser. Please enter your address manually.");
      return;
    }

    setLocating(true);
    setStatusTone("info");
    setStatusMessage("Detecting your current location...");

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        try {
          const res = await fetch(
            `/api/locations/reverse-geocode?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`
          );
          const data = await res.json().catch(() => null);
          if (!res.ok || !data?.address) {
            setStatusTone("error");
            setStatusMessage(
              data?.error || "Could not convert your location into a street address. Please enter your address manually."
            );
            onCoordinatesChange?.({ latitude: null, longitude: null });
            return;
          }
          onChange(String(data.address));
          onCoordinatesChange?.({
            latitude: typeof data.latitude === "number" ? data.latitude : lat,
            longitude: typeof data.longitude === "number" ? data.longitude : lng,
          });
          setStatusTone("success");
          setStatusMessage("Current location detected. You can edit the address below if needed.");
        } catch {
          setStatusTone("error");
          setStatusMessage("Unable to reach location lookup service. Please enter your address manually.");
          onCoordinatesChange?.({ latitude: null, longitude: null });
        } finally {
          setLocating(false);
        }
      },
      (geoError) => {
        setLocating(false);
        onCoordinatesChange?.({ latitude: null, longitude: null });
        setStatusTone("error");
        if (geoError.code === 1) {
          setStatusMessage("Location permission was denied. Please allow location access or type your address manually.");
        } else if (geoError.code === 2) {
          setStatusMessage("Your current location is unavailable right now. Please enter your address manually.");
        } else if (geoError.code === 3) {
          setStatusMessage("Location request timed out. Please try again or enter your address manually.");
        } else {
          setStatusMessage("Unable to detect your location. Please enter your address manually.");
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  }

  return (
    <div className="doorstep-address-box">
      <div className="doorstep-address-header">
        <label className="doorstep-address-label" htmlFor={id}>
          <MapPin size={14} className="field-icon" /> {label}
        </label>
      </div>
      <textarea
        className="doorstep-address-input"
        id={id}
        maxLength={500}
        onChange={(e) => {
          onChange(e.target.value);
          if (statusTone === "error") setStatusMessage(null);
        }}
        placeholder={placeholder}
        required={required}
        rows={2}
        value={value}
      />
      <div className="doorstep-actions-row">
        <button
          className="doorstep-locate-btn"
          disabled={locating}
          onClick={handleUseCurrentLocation}
          type="button"
        >
          {locating ? (
            <>
              <Loader2 size={13} className="heritage-spin" /> Locating...
            </>
          ) : (
            <>
              <LocateFixed size={13} /> Use My Current Location
            </>
          )}
        </button>
      </div>
      {statusMessage && (
        <p
          className={`doorstep-status doorstep-status--${statusTone}`}
          role={statusTone === "error" ? "alert" : "status"}
        >
          {statusMessage}
        </p>
      )}
    </div>
  );
}

export const TIME_SLOT_OPTIONS = [
  "08:00 AM",
  "10:00 AM",
  "12:00 PM",
  "02:00 PM",
  "05:00 PM",
  "06:00 PM",
  "08:00 PM",
] as const;

export function isPresetTimeSlot(value: string): boolean {
  return (TIME_SLOT_OPTIONS as readonly string[]).includes(value);
}

export function parseTimeToMinutes(slot: string): number | null {
  const trimmed = String(slot || "").trim().toUpperCase();
  const match12 = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/);
  if (match12) {
    let hours = Number(match12[1]);
    const minutes = Number(match12[2]);
    if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59) return null;
    if (match12[3] === "AM") {
      hours = hours === 12 ? 0 : hours;
    } else {
      hours = hours === 12 ? 12 : hours + 12;
    }
    return hours * 60 + minutes;
  }
  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (match24) {
    const hours = Number(match24[1]);
    const minutes = Number(match24[2]);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
    return hours * 60 + minutes;
  }
  return null;
}

export function format24HourTo12Hour(hhmm: string): string {
  const match = String(hhmm || "").trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return "";
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return "";
  const period = hours >= 12 ? "PM" : "AM";
  const displayHour = hours % 12 === 0 ? 12 : hours % 12;
  return `${String(displayHour).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${period}`;
}

export function format12HourTo24Hour(display: string): string {
  const mins = parseTimeToMinutes(display);
  if (mins === null) return "10:00";
  const hours = Math.floor(mins / 60);
  const minutes = mins % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export const MANUAL_TIME_OPTION = "__manual__";

export function TimeSlotPicker({
  value,
  onChange,
  ariaLabel,
  selectClassName,
  inputClassName,
}: {
  value: string;
  onChange: (nextTime: string) => void;
  ariaLabel: string;
  selectClassName?: string;
  inputClassName?: string;
}) {
  const initialIsManual = Boolean(value) && !isPresetTimeSlot(value);
  const [isManualMode, setIsManualMode] = useState<boolean>(initialIsManual);
  const [manual24, setManual24] = useState<string>(() =>
    initialIsManual ? format12HourTo24Hour(value) : ""
  );

  useEffect(() => {
    if (!value) return;
    if (isPresetTimeSlot(value)) {
      setIsManualMode((prevManual) => {
        if (prevManual && manual24 && format24HourTo12Hour(manual24) === value) {
          return true;
        }
        return false;
      });
    } else {
      setIsManualMode(true);
      setManual24(format12HourTo24Hour(value));
    }
  }, [value]);

  const selectValue = isManualMode
    ? MANUAL_TIME_OPTION
    : isPresetTimeSlot(value)
      ? value
      : TIME_SLOT_OPTIONS[1];

  return (
    <div className="custom-time-picker">
      <select
        aria-label={ariaLabel}
        className={selectClassName}
        onChange={(e) => {
          const next = e.target.value;
          if (next === MANUAL_TIME_OPTION) {
            setIsManualMode(true);
            setManual24("");
            onChange("");
            return;
          }
          setIsManualMode(false);
          setManual24("");
          onChange(next);
        }}
        value={selectValue}
      >
        {TIME_SLOT_OPTIONS.map((slot) => (
          <option key={slot} value={slot}>
            {slot}
          </option>
        ))}
        <option value={MANUAL_TIME_OPTION}>Manual Time</option>
      </select>
      {isManualMode && (
        <input
          aria-label={`${ariaLabel} manual time`}
          className={inputClassName ? `${inputClassName} custom-time-input` : "custom-time-input"}
          onChange={(e) => {
            const raw = e.target.value;
            setManual24(raw);
            if (!raw) {
              onChange("");
              return;
            }
            const formatted = format24HourTo12Hour(raw);
            if (formatted) {
              onChange(formatted);
            }
          }}
          required
          type="time"
          value={manual24}
        />
      )}
    </div>
  );
}

export function formatLocalIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function BookingSearchPanel({ onOpenBooking }: { onOpenBooking?: () => void }) {
  const navigate = useNavigate();
  const todayIso = formatLocalIsoDate(0);
  const [pickupLocation, setPickupLocation] = useState<string>(PICKUP_LOCATION_OPTIONS[0].value);
  const [dropLocation, setDropLocation] = useState<string>(DROP_LOCATION_OPTIONS[0].value);
  const [pickupAddress, setPickupAddress] = useState("");
  const [dropAddress, setDropAddress] = useState("");
  const [pickupCoords, setPickupCoords] = useState<DoorstepCoordinates>({ latitude: null, longitude: null });
  const [dropCoords, setDropCoords] = useState<DoorstepCoordinates>({ latitude: null, longitude: null });
  const [pickupDate, setPickupDate] = useState(() => formatLocalIsoDate(1));
  const [pickupTime, setPickupTime] = useState("10:00 AM");
  const [returnDate, setReturnDate] = useState(() => formatLocalIsoDate(3));
  const [returnTime, setReturnTime] = useState("10:00 AM");
  const [searchError, setSearchError] = useState<string | null>(null);

  const pickupIsDoorstep = isDoorstepLocation(pickupLocation);
  const dropIsDoorstep = isDoorstepLocation(dropLocation);
  const dropSameAsPickup = dropLocation === SAME_AS_PICKUP_VALUE;

  function handlePickupDateChange(nextDate: string) {
    setPickupDate(nextDate);
    setSearchError(null);
    if (nextDate && returnDate && nextDate > returnDate) {
      setReturnDate(nextDate);
    }
  }

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    setSearchError(null);

    if (!pickupDate || !returnDate) {
      setSearchError("Please select both pickup and return dates.");
      return;
    }
    if (pickupDate < todayIso) {
      setSearchError("Pickup date cannot be in the past.");
      return;
    }
    if (returnDate < pickupDate) {
      setSearchError("Return date must be on or after the pickup date.");
      return;
    }
    const pMins = parseTimeToMinutes(pickupTime);
    const rMins = parseTimeToMinutes(returnTime);
    if (pMins === null || rMins === null) {
      setSearchError("Please select valid pickup and return times.");
      return;
    }
    if (returnDate === pickupDate) {
      if (rMins <= pMins) {
        setSearchError("Return time must be later than pickup time for same-day rentals.");
        return;
      }
      if (rMins - pMins < 240) {
        setSearchError("Minimum rental duration is 4 hours.");
        return;
      }
    }

    if (pickupIsDoorstep && pickupAddress.trim().length < 10) {
      setSearchError("Please enter your complete pickup doorstep address (house/building, street, locality, city, and PIN code).");
      return;
    }
    if (dropIsDoorstep && dropAddress.trim().length < 10) {
      setSearchError("Please enter your complete drop doorstep address (house/building, street, locality, city, and PIN code).");
      return;
    }

    const params = new URLSearchParams({
      pickup: pickupLocation,
      drop: dropLocation,
      from: pickupDate,
      to: returnDate,
      pickupTime,
      returnTime,
    });
    if (pickupIsDoorstep && pickupAddress.trim()) {
      params.set("pickupAddress", pickupAddress.trim());
      if (pickupCoords.latitude != null && pickupCoords.longitude != null) {
        params.set("pickupLat", String(pickupCoords.latitude));
        params.set("pickupLng", String(pickupCoords.longitude));
      }
    }
    if (dropIsDoorstep && dropAddress.trim()) {
      params.set("dropAddress", dropAddress.trim());
      if (dropCoords.latitude != null && dropCoords.longitude != null) {
        params.set("dropLat", String(dropCoords.latitude));
        params.set("dropLng", String(dropCoords.longitude));
      }
    } else if (dropSameAsPickup && pickupIsDoorstep && pickupAddress.trim()) {
      params.set("dropAddress", pickupAddress.trim());
      if (pickupCoords.latitude != null && pickupCoords.longitude != null) {
        params.set("dropLat", String(pickupCoords.latitude));
        params.set("dropLng", String(pickupCoords.longitude));
      }
    }
    navigate(`/fleet?${params.toString()}`);
  }

  return (
    <section className="booking-shell container" id="booking">
      <motion.div
        animate={{ opacity: 1, y: 0 }}
        className="booking-panel"
        initial={{ opacity: 0, y: 18 }}
        transition={{ duration: 0.42, delay: 0.08, ease: LUXURY_EASE }}
      >
        <div className="booking-panel-title">
          <span className="panel-badge">BOOK A LUXURY DRIVE</span>
          <h3>Select Your Itinerary</h3>
          {onOpenBooking && (
            <button className="text-link booking-panel-assist" onClick={onOpenBooking} type="button">
              Need assistance? <ArrowIcon />
            </button>
          )}
        </div>

        <motion.form
          animate="visible"
          className="booking-search-grid-light"
          initial="hidden"
          onSubmit={handleSearch}
          variants={staggerContainer(0.03, 0.08)}
        >
          <motion.label className="field-group" variants={fadeUpVariant(12, 0.42)}>
            <span className="field-label">
              <MapPin size={15} className="field-icon" /> Pickup Location
            </span>
            <select
              value={pickupLocation}
              onChange={(e) => setPickupLocation(e.target.value)}
              className="field-input"
            >
              {PICKUP_LOCATION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </motion.label>

          <motion.label className="field-group" variants={fadeUpVariant(12, 0.42)}>
            <span className="field-label">
              <MapPin size={15} className="field-icon" /> Drop Location
            </span>
            <select
              value={dropLocation}
              onChange={(e) => setDropLocation(e.target.value)}
              className="field-input"
            >
              {DROP_LOCATION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </motion.label>

          <motion.div className="field-row-split" variants={fadeUpVariant(12, 0.42)}>
            <label className="field-group">
              <span className="field-label">
                <Calendar size={15} className="field-icon" /> Pickup Date
              </span>
              <input
                type="date"
                min={todayIso}
                value={pickupDate}
                onChange={(e) => handlePickupDateChange(e.target.value)}
                className="field-input"
                required
              />
            </label>
            <div className="field-group">
              <span className="field-label">
                <Clock size={15} className="field-icon" /> Time
              </span>
              <TimeSlotPicker
                ariaLabel="Pickup Time"
                inputClassName="field-input"
                onChange={(next) => {
                  setPickupTime(next);
                  setSearchError(null);
                }}
                selectClassName="field-input"
                value={pickupTime}
              />
            </div>
          </motion.div>

          <motion.div className="field-row-split" variants={fadeUpVariant(12, 0.42)}>
            <label className="field-group">
              <span className="field-label">
                <Calendar size={15} className="field-icon" /> Return Date
              </span>
              <input
                type="date"
                min={pickupDate || todayIso}
                value={returnDate}
                onChange={(e) => {
                  setReturnDate(e.target.value);
                  setSearchError(null);
                }}
                className="field-input"
                required
              />
            </label>
            <div className="field-group">
              <span className="field-label">
                <Clock size={15} className="field-icon" /> Time
              </span>
              <TimeSlotPicker
                ariaLabel="Return Time"
                inputClassName="field-input"
                onChange={(next) => {
                  setReturnTime(next);
                  setSearchError(null);
                }}
                selectClassName="field-input"
                value={returnTime}
              />
            </div>
          </motion.div>

          <motion.button
            className="button button--navy booking-submit-btn"
            type="submit"
            variants={fadeUpVariant(12, 0.42)}
            whileHover={{ y: -2 }}
            whileTap={TACTILE_TAP}
          >
            <Search size={18} /> Search Available Cars
          </motion.button>

          {(pickupIsDoorstep || dropIsDoorstep) && (
            <div className="booking-doorstep-row">
              {pickupIsDoorstep && (
                <DoorstepAddressField
                  id="search-pickup-doorstep"
                  label="Pickup Doorstep Address"
                  onChange={(val) => {
                    setPickupAddress(val);
                    setSearchError(null);
                  }}
                  onCoordinatesChange={setPickupCoords}
                  value={pickupAddress}
                />
              )}
              {dropIsDoorstep && (
                <DoorstepAddressField
                  id="search-drop-doorstep"
                  label="Drop Doorstep Address"
                  onChange={(val) => {
                    setDropAddress(val);
                    setSearchError(null);
                  }}
                  onCoordinatesChange={setDropCoords}
                  value={dropAddress}
                />
              )}
              {dropSameAsPickup && pickupIsDoorstep && pickupAddress.trim() && (
                <div className="doorstep-mirror-note" role="status">
                  <strong>Drop Address (Same as Pickup):</strong> {pickupAddress.trim()}
                </div>
              )}
            </div>
          )}
        </motion.form>
        {searchError && (
          <p className="booking-inline-error" role="alert">
            {searchError}
          </p>
        )}
      </motion.div>
    </section>
  );
}

export function Photo({
  src,
  alt,
  className = "",
  loading = "lazy",
  placeholderLabel = "Photography pending",
  placeholderName,
  srcSet,
  sizes,
  width,
  height,
}: {
  src?: string;
  alt: string;
  className?: string;
  loading?: "lazy" | "eager";
  placeholderLabel?: string;
  placeholderName?: string;
  srcSet?: string;
  sizes?: string;
  width?: number;
  height?: number;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div className={`photo-frame ${className}`}>
      {src && !failed ? (
        <img
          alt={alt}
          height={height}
          loading={loading}
          onError={() => setFailed(true)}
          src={src}
          srcSet={srcSet}
          sizes={sizes}
          width={width}
        />
      ) : (
        <div
          aria-label={placeholderName ? `Photo coming soon: ${placeholderName}` : placeholderLabel}
          className="photo-placeholder"
          role="img"
        >
          <span>{placeholderName ? "Photo coming soon" : placeholderLabel}</span>
          <small>{placeholderName ?? "IMAGE ASSET PENDING"}</small>
        </div>
      )}
    </div>
  );
}

export function FloatingWhatsApp() {
  const whatsappUrl =
    "https://wa.me/916390000439?text=Hello%20DRIVE%20YOUR%20DREAMS%2C%20I%20would%20like%20to%20enquire%20about%20your%20car%20rental%20services.";

  return (
    <motion.a
      animate={{ opacity: 1, y: 0, scale: 1 }}
      aria-label="Chat with us on WhatsApp"
      className="floating-whatsapp"
      href={whatsappUrl}
      initial={{ opacity: 0, y: 20, scale: 0.92 }}
      rel="noreferrer"
      target="_blank"
      transition={{ duration: 0.45, delay: 0.5, ease: LUXURY_EASE }}
      whileHover={{ y: -3, scale: 1.03 }}
      whileTap={{ scale: 0.97 }}
    >
      <span className="floating-whatsapp-icon" aria-hidden="true">
        <WhatsAppIcon className="floating-whatsapp-svg" />
      </span>
      <span className="floating-whatsapp-content">
        <span className="floating-whatsapp-eyebrow">Direct Contact</span>
        <span className="floating-whatsapp-text">Chat on WhatsApp</span>
      </span>
    </motion.a>
  );
}
