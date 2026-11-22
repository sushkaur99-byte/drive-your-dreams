import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { useAuth } from "./auth";
import {
  LayoutDashboard,
  CalendarDays,
  FileCheck2,
  Gift,
  Wallet,
  User,
  Headphones,
  LogOut,
  Car,
  Users,
  CreditCard,
  BarChart3,
  Settings,
  Plus,
  Edit2,
  Trash2,
  CheckCircle2,
  MapPin,
  ShieldCheck,
  AlertCircle,
  ExternalLink,
  Phone,
  Sparkles,
  Star,
  Menu,
  X,
} from "lucide-react";
import { sampleTestimonials, vehicles as defaultVehicles, type Testimonial, type Vehicle } from "./data";
import {
  AnimatedCounter,
  LUXURY_EASE,
  SPRING_TACTILE,
  TACTILE_TAP,
  fadeUpVariant,
  modalBackdropVariants,
  modalPanelVariants,
  scaleRevealVariant,
  staggerContainer,
  tabContentVariants,
} from "./motion";

function SidebarActivePill({ layoutId }: { layoutId: string }) {
  return (
    <motion.span
      aria-hidden="true"
      className="dash-nav-active-pill"
      layoutId={layoutId}
      transition={SPRING_TACTILE}
    />
  );
}

type PortalNavItem = {
  id: string;
  label: string;
  icon: ReactNode;
};

function PortalShell({
  portalSubtitle,
  avatarText,
  avatarClassName = "",
  userCardClassName = "",
  userTitle,
  userBadge,
  navItems,
  activeTab,
  onSelectTab,
  pillLayoutId,
  sidebarFooter,
  children,
}: {
  portalSubtitle: string;
  avatarText: string;
  avatarClassName?: string;
  userCardClassName?: string;
  userTitle: string;
  userBadge: ReactNode;
  navItems: PortalNavItem[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  pillLayoutId: string;
  sidebarFooter: ReactNode;
  children: ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [drawerOpen]);

  return (
    <div className="dash-container">
      {/* Mobile Sticky Portal Header (<= 1024px only; hidden on desktop) */}
      <div className="dash-mobile-bar">
        <button
          aria-controls={`${pillLayoutId}-drawer`}
          aria-expanded={drawerOpen}
          aria-label={drawerOpen ? "Close navigation menu" : "Open navigation menu"}
          className="dash-mobile-menu-btn"
          onClick={() => setDrawerOpen((open) => !open)}
          type="button"
        >
          {drawerOpen ? <X size={20} /> : <Menu size={20} />}
        </button>

        <Link className="dash-mobile-brand" to="/">
          <span className="brand-monogram">DYD</span>
          <div className="dash-mobile-brand-text">
            <span className="dash-brand-name">DRIVE YOUR DREAMS</span>
            <span className="dash-brand-sub">{portalSubtitle}</span>
          </div>
        </Link>

        <button
          aria-label="Open account & navigation menu"
          className={`dash-avatar dash-mobile-avatar-btn ${avatarClassName}`}
          onClick={() => setDrawerOpen(true)}
          type="button"
        >
          {avatarText}
        </button>
      </div>

      {/* Backdrop for Mobile Collapsible Drawer */}
      {drawerOpen && (
        <div
          aria-hidden="true"
          className="dash-drawer-backdrop"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      {/* Desktop Permanent Sidebar / Mobile Collapsible Drawer */}
      <aside
        aria-label={portalSubtitle}
        className={`dash-sidebar ${drawerOpen ? "is-drawer-open" : ""}`}
        id={`${pillLayoutId}-drawer`}
      >
        <div className="dash-brand dash-brand--with-close">
          <Link className="dash-brand-link" onClick={() => setDrawerOpen(false)} to="/">
            <span className="brand-monogram">DYD</span>
            <div className="dash-brand-info">
              <span className="dash-brand-name">DRIVE YOUR DREAMS</span>
              <span className="dash-brand-sub">{portalSubtitle}</span>
            </div>
          </Link>
          <button
            aria-label="Close navigation drawer"
            className="dash-drawer-close"
            onClick={() => setDrawerOpen(false)}
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        <div className={`dash-user-card ${userCardClassName}`}>
          <div className={`dash-avatar ${avatarClassName}`}>{avatarText}</div>
          <div className="dash-user-info">
            <strong>{userTitle}</strong>
            {userBadge}
          </div>
        </div>

        <nav className="dash-nav">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                className={`dash-nav-item ${isActive ? "is-active" : ""}`}
                key={item.id}
                onClick={() => {
                  onSelectTab(item.id);
                  setDrawerOpen(false);
                }}
                type="button"
              >
                {isActive && <SidebarActivePill layoutId={pillLayoutId} />}
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="dash-sidebar-bottom">{sidebarFooter}</div>
      </aside>

      {/* Main Content Area (100% width on mobile when drawer is closed) */}
      <main className="dash-main">{children}</main>
    </div>
  );
}

// ============================================================================
// 1. CUSTOMER DASHBOARD
// ============================================================================

export function CustomerDashboard({
  onOpenBooking: _onOpenBooking,
  onOpenLogin,
}: {
  onOpenBooking?: () => void;
  onOpenLogin?: () => void;
}) {
  const navigate = useNavigate();
  const { user, loading: authLoading, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<
    "dashboard" | "bookings" | "kyc" | "rewards" | "wallet" | "profile" | "support"
  >("dashboard");
  const [bookings, setBookings] = useState<any[]>([]);

  useEffect(() => {
    if (!user) {
      setBookings([]);
      return;
    }
    const controller = new AbortController();
    fetch("/api/auth/my-bookings", { credentials: "include", signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.bookings && Array.isArray(data.bookings)) {
          setBookings(data.bookings);
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError") console.warn("Fetch bookings error:", err);
      });
    return () => controller.abort();
  }, [user]);

  if (authLoading) {
    return (
      <div className="dash-auth-gate">
        <div className="dash-auth-gate-card">
          <span className="eyebrow">Drive Your Dreams · Lucknow</span>
          <h1>Verifying Session</h1>
          <p>Checking your authenticated account session...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="dash-auth-gate">
        <div className="dash-auth-gate-card">
          <span className="eyebrow">Customer Portal · Protected Access</span>
          <h1>Sign In Required</h1>
          <p>
            Please log in or create an account to view your reservations, booking references, and account details.
          </p>
          <div className="dash-auth-gate-actions">
            {onOpenLogin && (
              <button className="button button--navy" onClick={onOpenLogin} type="button">
                Login / Sign Up
              </button>
            )}
            <Link className="button button--outline" to="/">
              Return to Homepage
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const customerName = user.fullName;
  const customerEmail = user.email;
  const customerPhone = user.phone || "Not provided";
  const customerInitials = customerName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase() || "DY";
  const totalSpent = bookings.reduce(
    (sum, b) => sum + (Number(b.total_rental_payable ?? b.estimated_rental) || 0),
    0
  );

  return (
    <PortalShell
      activeTab={activeTab}
      avatarText={customerInitials}
      navItems={[
        { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard size={18} /> },
        { id: "bookings", label: "My Bookings", icon: <CalendarDays size={18} /> },
        { id: "kyc", label: "KYC & Documents", icon: <FileCheck2 size={18} /> },
        { id: "rewards", label: "Offers & Rewards", icon: <Gift size={18} /> },
        { id: "wallet", label: "Wallet & Payments", icon: <Wallet size={18} /> },
        { id: "profile", label: "Profile", icon: <User size={18} /> },
        { id: "support", label: "Support", icon: <Headphones size={18} /> },
      ]}
      onSelectTab={(id) => setActiveTab(id as typeof activeTab)}
      pillLayoutId="customer-sidebar-pill"
      portalSubtitle="Customer Portal"
      sidebarFooter={
        <button
          className="dash-logout-btn"
          onClick={async () => {
            await logout();
            navigate("/");
          }}
          type="button"
        >
          <LogOut size={16} /> <span>Sign Out</span>
        </button>
      }
      userBadge={
        <span className="dash-verified-badge">
          <ShieldCheck size={12} /> {user.kycVerified ? "KYC Verified" : "Registered Member"}
        </span>
      }
      userTitle={customerName}
    >
        {/* Top Header */}
        <header className="dash-topbar">
          <div>
            <span className="dash-eyebrow">LUCKNOW CHAUFFEUR &amp; SELF-DRIVE</span>
            <AnimatePresence mode="wait">
              <motion.h1
                animate={{ opacity: 1, y: 0 }}
                className="dash-title"
                exit={{ opacity: 0, y: -4 }}
                initial={{ opacity: 0, y: 6 }}
                key={activeTab}
                transition={{ duration: 0.2, ease: LUXURY_EASE }}
              >
                {activeTab === "dashboard" && `Welcome back, ${customerName}`}
                {activeTab === "bookings" && "My Rental Bookings"}
                {activeTab === "kyc" && "KYC & Verification Documents"}
                {activeTab === "rewards" && "Offers & Loyalty Rewards"}
                {activeTab === "wallet" && "Wallet & Payment Accounts"}
                {activeTab === "profile" && "Account & Contact Profile"}
                {activeTab === "support" && "Lucknow Priority Concierge Support"}
              </motion.h1>
            </AnimatePresence>
          </div>
          <div className="dash-top-actions">
            <motion.div whileHover={{ y: -1 }} whileTap={TACTILE_TAP}>
              <Link to="/fleet" className="button button--navy button--sm">
                <Car size={16} /> Browse Fleet
              </Link>
            </motion.div>
            <motion.a
              href="https://wa.me/916390000439?text=Hello%20DRIVE%20YOUR%20DREAMS%2C%20I%20need%20assistance%20with%20my%20booking."
              target="_blank"
              rel="noreferrer"
              className="button button--gold button--sm"
              whileHover={{ y: -1 }}
              whileTap={TACTILE_TAP}
            >
              <Phone size={15} /> 24/7 Concierge
            </motion.a>
          </div>
        </header>

        <AnimatePresence initial={false} mode="wait">
          {/* Tab 1: Dashboard Overview */}
          {activeTab === "dashboard" && (
            <motion.div
              animate={{ opacity: 1, y: 0 }}
              className="dash-view-content"
              exit={{ opacity: 0, y: -6 }}
              initial={{ opacity: 0, y: 8 }}
              key="customer-dashboard"
              transition={{ duration: 0.2, ease: LUXURY_EASE }}
            >
              {/* Quick Metrics */}
              <div className="dash-metrics-grid">
                <motion.div
                  animate={{ opacity: 1, y: 0 }}
                  className="dash-metric-card"
                  initial={{ opacity: 0, y: 12 }}
                  transition={{ duration: 0.28, delay: 0, ease: LUXURY_EASE }}
                  whileHover={{ y: -3, transition: { duration: 0.2 } }}
                >
                  <div className="dash-metric-icon bg-navy-light">
                    <CalendarDays size={22} className="text-navy" />
                  </div>
                  <div>
                    <span className="dash-metric-label">Total Bookings</span>
                    <strong className="dash-metric-val">
                      <AnimatedCounter immediate value={bookings.length} />
                    </strong>
                    <span className="dash-metric-hint text-success">Active &amp; Past</span>
                  </div>
                </motion.div>

                <motion.div
                  animate={{ opacity: 1, y: 0 }}
                  className="dash-metric-card"
                  initial={{ opacity: 0, y: 12 }}
                  transition={{ duration: 0.28, delay: 0.04, ease: LUXURY_EASE }}
                  whileHover={{ y: -3, transition: { duration: 0.2 } }}
                >
                  <div className="dash-metric-icon bg-gold-light">
                    <CreditCard size={22} className="text-gold" />
                  </div>
                  <div>
                    <span className="dash-metric-label">Total Spending</span>
                    <strong className="dash-metric-val">
                      <AnimatedCounter formatIndian immediate prefix="₹" value={totalSpent} />
                    </strong>
                    <span className="dash-metric-hint text-muted">
                      Across {bookings.length} {bookings.length === 1 ? "journey" : "journeys"}
                    </span>
                  </div>
                </motion.div>

                <motion.div
                  animate={{ opacity: 1, y: 0 }}
                  className="dash-metric-card"
                  initial={{ opacity: 0, y: 12 }}
                  transition={{ duration: 0.28, delay: 0.08, ease: LUXURY_EASE }}
                  whileHover={{ y: -3, transition: { duration: 0.2 } }}
                >
                  <div className="dash-metric-icon bg-burgundy-light">
                    <Gift size={22} className="text-burgundy" />
                  </div>
                  <div>
                    <span className="dash-metric-label">Rewards Available</span>
                    <strong className="dash-metric-val">
                      <AnimatedCounter formatIndian immediate suffix=" Pts" value={1250} />
                    </strong>
                    <span className="dash-metric-hint text-gold">Worth ₹1,250 on rentals</span>
                  </div>
                </motion.div>

                <motion.div
                  animate={{ opacity: 1, y: 0 }}
                  className="dash-metric-card"
                  initial={{ opacity: 0, y: 12 }}
                  transition={{ duration: 0.28, delay: 0.12, ease: LUXURY_EASE }}
                  whileHover={{ y: -3, transition: { duration: 0.2 } }}
                >
                  <div className="dash-metric-icon bg-green-light">
                    <ShieldCheck size={22} className="text-green" />
                  </div>
                  <div>
                    <span className="dash-metric-label">KYC Verification</span>
                    <strong className="dash-metric-val text-success">
                      <AnimatedCounter immediate suffix="%" value={100} />
                    </strong>
                    <span className="dash-metric-hint text-success">Verified &amp; Approved</span>
                  </div>
                </motion.div>
              </div>

              {/* Upcoming Pickup Details Card */}
              <motion.div
                animate="visible"
                className="dash-card dash-featured-booking"
                initial="hidden"
                variants={fadeUpVariant(18, 0.46)}
              >
                <div className="dash-card-header">
                  <div>
                    <span className="badge-gold">Upcoming Reserved Journey</span>
                    <h3>BMW 520d Luxury Sedan</h3>
                  </div>
                  <span className="booking-status-tag status-confirmed">Confirmed</span>
                </div>
                <div className="dash-pickup-grid">
                  <div className="dash-pickup-point">
                    <MapPin size={18} className="text-gold" />
                    <div>
                      <span className="sub-label">Pickup Location</span>
                      <strong>Chaudhary Charan Singh International Airport (Amausi), Lucknow</strong>
                      <span className="time-label">Pickup Date: 24 Nov 2026 · 10:00 AM</span>
                    </div>
                  </div>
                  <div className="dash-pickup-point">
                    <MapPin size={18} className="text-burgundy" />
                    <div>
                      <span className="sub-label">Return Location</span>
                      <strong>Hazratganj Downtown Handover, Lucknow</strong>
                      <span className="time-label">Return Date: 26 Nov 2026 · 10:00 AM (2 Days)</span>
                    </div>
                  </div>
                </div>
                <div className="dash-pickup-footer">
                  <div className="dash-pickup-specs">
                    <span>Automatic</span> · <span>Diesel</span> · <span>Includes 400 km</span> · <span>Security Deposit: Handover Manual</span>
                  </div>
                  <a
                    href="https://wa.me/916390000439?text=Hello%20DRIVE%20YOUR%20DREAMS%2C%20regarding%20my%20booking%20DYDLKO101."
                    target="_blank"
                    rel="noreferrer"
                    className="button button--outline button--sm"
                  >
                    Contact Handover Executive <ExternalLink size={14} />
                  </a>
                </div>
              </motion.div>

              {/* Recent Booking History Table */}
              <motion.div
                animate="visible"
                className="dash-card"
                initial="hidden"
                variants={fadeUpVariant(18, 0.5)}
              >
                <div className="dash-card-header">
                  <h3>Recent Booking History</h3>
                  <button className="text-link" onClick={() => setActiveTab("bookings")} type="button">
                    View all bookings →
                  </button>
                </div>
                <div className="dash-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Reference</th>
                        <th>Vehicle</th>
                        <th>Dates</th>
                        <th>Pickup Point</th>
                        <th>Estimated Amount</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td><strong>DYDLKO101</strong></td>
                        <td>BMW 520d (Luxury Sedan)</td>
                        <td>24 Nov - 26 Nov 2026</td>
                        <td>Lucknow Airport (Amausi)</td>
                        <td><strong>₹51,998</strong></td>
                        <td><span className="status-badge status-confirmed">Confirmed</span></td>
                      </tr>
                      <tr>
                        <td><strong>DYDLKO102</strong></td>
                        <td>Mahindra Scorpio N (7-Seater)</td>
                        <td>28 Nov - 30 Nov 2026</td>
                        <td>Gomti Nagar, Lucknow</td>
                        <td><strong>₹16,500</strong></td>
                        <td><span className="status-badge status-confirmed">Confirmed</span></td>
                      </tr>
                      <tr>
                        <td><strong>DYDLKO099</strong></td>
                        <td>Audi A6 Matrix</td>
                        <td>12 Oct - 14 Oct 2026</td>
                        <td>Taj Mahal Hotel, Gomti Nagar</td>
                        <td><strong>₹59,998</strong></td>
                        <td><span className="status-badge status-completed">Completed</span></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </motion.div>
            </motion.div>
          )}

          {/* Tab 2: My Bookings */}
          {activeTab === "bookings" && (
            <motion.div
              animate="animate"
              className="dash-view-content"
              exit="exit"
              initial="initial"
              key="customer-bookings"
              variants={tabContentVariants}
            >
              <div className="dash-card">
                <div className="dash-card-header">
                  <div>
                    <h3>All Reservations &amp; Enquiries</h3>
                    <p className="text-muted">Review your verified journeys, dates, and WhatsApp confirmation receipts.</p>
                  </div>
                  <Link to="/fleet" className="button button--navy button--sm">
                    + New Booking
                  </Link>
                </div>
                <div className="dash-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Booking Ref</th>
                        <th>Vehicle</th>
                        <th>Pickup Location</th>
                        <th>Dates &amp; Time</th>
                        <th>Duration</th>
                        <th>Total Amount</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bookings.map((b) => (
                        <tr key={b.id || b.booking_reference}>
                          <td><strong>{b.booking_reference}</strong></td>
                          <td>{b.vehicle_name}</td>
                          <td>{b.pickup_location}</td>
                          <td>{b.pickup_date} {b.pickup_time}</td>
                          <td>{b.rental_days || 1} day(s)</td>
                          <td><strong>₹{new Intl.NumberFormat("en-IN").format(b.estimated_rental || 5000)}</strong></td>
                          <td>
                            <span className={`status-badge status-${b.status || "confirmed"}`}>
                              {b.status || "confirmed"}
                            </span>
                          </td>
                          <td>
                            <a
                              href={b.whatsapp_message || "https://wa.me/916390000439"}
                              target="_blank"
                              rel="noreferrer"
                              className="dash-action-btn"
                            >
                              WhatsApp Dispatch
                            </a>
                          </td>
                        </tr>
                      ))}
                      {bookings.length === 0 && (
                        <tr>
                          <td><strong>DYDLKO101</strong></td>
                          <td>BMW 520d</td>
                          <td>CCS Airport Amausi</td>
                          <td>24 Nov 2026 10:00 AM</td>
                          <td>2 days</td>
                          <td><strong>₹51,998</strong></td>
                          <td><span className="status-badge status-confirmed">Confirmed</span></td>
                          <td>
                            <a href="https://wa.me/916390000439" target="_blank" rel="noreferrer" className="dash-action-btn">
                              View Receipt
                            </a>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}

          {/* Tab 3: KYC & Documents */}
          {activeTab === "kyc" && (
            <motion.div
              animate="animate"
              className="dash-view-content"
              exit="exit"
              initial="initial"
              key="customer-kyc"
              variants={tabContentVariants}
            >
              <div className="dash-card">
                <div className="dash-card-header">
                  <div>
                    <h3>Identity &amp; Driver Licence Verification</h3>
                    <p className="text-muted">
                      Required for seamless self-drive car handovers in Lucknow. All documents are stored under encrypted reference.
                    </p>
                  </div>
                  <span className="dash-verified-badge">
                    <ShieldCheck size={16} /> Fully Verified
                  </span>
                </div>

                <motion.div
                  animate="visible"
                  className="kyc-items-grid"
                  initial="hidden"
                  variants={staggerContainer(0.08, 0.04)}
                >
                  <motion.div className="kyc-item-card verified" variants={fadeUpVariant(14, 0.42)}>
                    <div className="kyc-icon">
                      <CheckCircle2 size={24} className="text-green" />
                    </div>
                    <div className="kyc-info">
                      <strong>Indian Driving Licence</strong>
                      <span>DL No: UP32 20180098765</span>
                      <small>Valid till: 14 Aug 2038 · Transport Authority Lucknow</small>
                    </div>
                    <span className="kyc-status-pill verified">Verified</span>
                  </motion.div>

                  <motion.div className="kyc-item-card verified" variants={fadeUpVariant(14, 0.42)}>
                    <div className="kyc-icon">
                      <CheckCircle2 size={24} className="text-green" />
                    </div>
                    <div className="kyc-info">
                      <strong>Aadhaar / Passport ID</strong>
                      <span>UID No: XXXX-XXXX-9482</span>
                      <small>Masked government identity record verified</small>
                    </div>
                    <span className="kyc-status-pill verified">Verified</span>
                  </motion.div>
                </motion.div>

                <div className="dash-note-box">
                  <AlertCircle size={18} className="text-gold" />
                  <p>
                    Your documentation is 100% verified. You enjoy zero-waiting instant curbside key handovers at Lucknow Amausi Airport and our Hazratganj and Gomti Nagar fleet centers.
                  </p>
                </div>
              </div>
            </motion.div>
          )}

          {/* Tab 4: Offers & Rewards */}
          {activeTab === "rewards" && (
            <motion.div
              animate="animate"
              className="dash-view-content"
              exit="exit"
              initial="initial"
              key="customer-rewards"
              variants={tabContentVariants}
            >
              <div className="dash-card">
                <div className="dash-card-header">
                  <div>
                    <h3>Awadh Royal Rewards &amp; Available Coupons</h3>
                    <p className="text-muted">Apply during booking for instant savings on premium sedans and SUVs.</p>
                  </div>
                  <div className="rewards-pill">
                    <Sparkles size={16} /> 1,250 Points Available
                  </div>
                </div>

                <motion.div
                  animate="visible"
                  className="offers-grid"
                  initial="hidden"
                  variants={staggerContainer(0.08, 0.04)}
                >
                  <motion.div className="offer-voucher-card" variants={scaleRevealVariant(0.96, 0.44)} whileHover={{ y: -3 }}>
                    <span className="offer-code">NAWABI15</span>
                    <h4>15% Off Luxury Sedans</h4>
                    <p>Valid on Audi A6 Matrix and BMW 520d rentals in Lucknow for 2+ days.</p>
                    <span className="offer-validity">Valid till: 31 Dec 2026</span>
                  </motion.div>
                  <motion.div className="offer-voucher-card" variants={scaleRevealVariant(0.96, 0.44)} whileHover={{ y: -3 }}>
                    <span className="offer-code">AIRPORT10</span>
                    <h4>10% Off Airport Concierge</h4>
                    <p>Complimentary curbside handover at Amausi Airport Lucknow.</p>
                    <span className="offer-validity">Always Active</span>
                  </motion.div>
                  <motion.div className="offer-voucher-card" variants={scaleRevealVariant(0.96, 0.44)} whileHover={{ y: -3 }}>
                    <span className="offer-code">WEEKEND20</span>
                    <h4>20% Off Weekend SUVs</h4>
                    <p>Rent any 7-seater SUV (Scorpio N, XUV700) for 3-day regional trips.</p>
                    <span className="offer-validity">Fri - Mon Booking</span>
                  </motion.div>
                </motion.div>
              </div>
            </motion.div>
          )}

          {/* Tab 5: Wallet & Payments */}
          {activeTab === "wallet" && (
            <motion.div
              animate="animate"
              className="dash-view-content"
              exit="exit"
              initial="initial"
              key="customer-wallet"
              variants={tabContentVariants}
            >
              <div className="dash-card">
                <div className="dash-card-header">
                  <div>
                    <h3>Wallet &amp; Payment Accounts</h3>
                    <p className="text-muted">Security deposit refunds and rental credits.</p>
                  </div>
                  <strong className="wallet-balance-amount">₹4,500.00</strong>
                </div>

                <div className="wallet-transactions">
                  <h4>Recent Transaction Statements</h4>
                  <div className="trans-row">
                    <div>
                      <strong>Deposit Refund - Audi A6 Matrix</strong>
                      <span className="text-muted">14 Oct 2026 · UPI Reference Ref: UPI/6290881</span>
                    </div>
                    <strong className="text-success">+ ₹15,000.00</strong>
                  </div>
                  <div className="trans-row">
                    <div>
                      <strong>Rental Payment - BMW 520d Handover</strong>
                      <span className="text-muted">24 Nov 2026 · Bank Transfer</span>
                    </div>
                    <strong className="text-navy">- ₹51,998.00</strong>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {/* Tab 6: Profile */}
          {activeTab === "profile" && (
            <motion.div
              animate="animate"
              className="dash-view-content"
              exit="exit"
              initial="initial"
              key="customer-profile"
              variants={tabContentVariants}
            >
              <div className="dash-card">
                <div className="dash-card-header">
                  <h3>Personal &amp; Contact Details</h3>
                </div>
                <form className="dash-form" onSubmit={(e) => { e.preventDefault(); alert("Profile updated successfully!"); }}>
                  <div className="dash-form-row">
                    <label>
                      <span>Full Name</span>
                      <input defaultValue={customerName} required />
                    </label>
                    <label>
                      <span>Email Address</span>
                      <input defaultValue={customerEmail} type="email" required />
                    </label>
                  </div>
                  <div className="dash-form-row">
                    <label>
                      <span>Mobile Phone</span>
                      <input defaultValue={customerPhone} required />
                    </label>
                    <label>
                      <span>City of Residence</span>
                      <input defaultValue="Lucknow, Uttar Pradesh" required />
                    </label>
                  </div>
                  <motion.button type="submit" className="button button--navy" whileTap={TACTILE_TAP}>
                    Save Changes
                  </motion.button>
                </form>
              </div>
            </motion.div>
          )}

          {/* Tab 7: Support */}
          {activeTab === "support" && (
            <motion.div
              animate="animate"
              className="dash-view-content"
              exit="exit"
              initial="initial"
              key="customer-support"
              variants={tabContentVariants}
            >
              <div className="dash-card">
                <div className="dash-card-header">
                  <h3>24/7 Dedicated Lucknow Travel Desk</h3>
                  <p className="text-muted">Direct assistance for road issues, extension of bookings, or chauffeur requests.</p>
                </div>
                <div className="support-boxes-grid">
                  <div className="support-box">
                    <Phone size={24} className="text-navy" />
                    <h4>Phone Hotline</h4>
                    <p>Immediate dispatch &amp; road assistance in Lucknow</p>
                    <a href="tel:6390000439" className="dash-phone-link">+91 6390000439</a>
                  </div>
                  <div className="support-box">
                    <Headphones size={24} className="text-gold" />
                    <h4>WhatsApp Concierge</h4>
                    <p>Send location, request fuel delivery or extensions</p>
                    <a
                      href="https://wa.me/916390000439?text=Hello%20DRIVE%20YOUR%20DREAMS%20Concierge."
                      target="_blank"
                      rel="noreferrer"
                      className="button button--gold button--sm"
                    >
                      Start Chat
                    </a>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
    </PortalShell>
  );
}

// ============================================================================
// ADMIN ANALYTICS CHARTS (Live Fleet & Operations Visualization)
// ============================================================================

function AdminAnalyticsCharts({
  vehicles,
  totalRevenue,
  totalBookings,
}: {
  vehicles: Vehicle[];
  totalRevenue: number;
  totalBookings: number;
}) {
  const categoryBreakdown = useMemo(() => {
    const groups = [
      {
        label: "Luxury",
        count: vehicles.filter((v) => v.category === "Luxury" || v.bodyType === "Luxury").length,
        color: "#2B1A12",
      },
      {
        label: "SUV",
        count: vehicles.filter((v) => v.bodyType === "SUV").length,
        color: "#C9A15B",
      },
      {
        label: "Sedan",
        count: vehicles.filter((v) => v.bodyType === "Sedan").length,
        color: "#7A2330",
      },
      {
        label: "MUV",
        count: vehicles.filter((v) => v.bodyType === "MUV").length,
        color: "#5A3A28",
      },
      {
        label: "Hatch",
        count: vehicles.filter((v) => v.bodyType === "Hatchback").length,
        color: "#A8803A",
      },
    ];
    const maxCount = Math.max(1, ...groups.map((g) => g.count));
    return { groups, maxCount };
  }, [vehicles]);

  const operationalRatios = useMemo(() => {
    const total = Math.max(1, vehicles.length);
    const availableCount = vehicles.filter((v) => (v as any).is_available !== false).length;
    const readyPct = Math.round((availableCount / total) * 100);
    const automaticCount = vehicles.filter((v) => v.transmission === "Automatic").length;
    const autoPct = Math.round((automaticCount / total) * 100);
    const maintenanceCost = 64200;
    const netMarginPct = totalRevenue > 0 ? Math.max(0, Math.min(100, Math.round(((totalRevenue - maintenanceCost) / totalRevenue) * 100))) : 92;

    return [
      {
        label: "Active Fleet Readiness",
        detail: `${availableCount} of ${vehicles.length} vehicles available (${readyPct}%)`,
        pct: readyPct,
        color: "#3E2518",
      },
      {
        label: "Automatic Flagship Composition",
        detail: `${automaticCount} of ${vehicles.length} cars (${autoPct}%) · ${totalBookings} bookings`,
        pct: autoPct,
        color: "#C9A15B",
      },
      {
        label: "Net Operating Ratio",
        detail: `Revenue ledger efficiency (${netMarginPct}%)`,
        pct: netMarginPct,
        color: "#7A2330",
      },
    ];
  }, [vehicles, totalRevenue, totalBookings]);

  return (
    <div className="admin-charts-grid">
      <div className="dash-card admin-chart-card">
        <div className="dash-card-header">
          <div>
            <h3>Fleet Mix by Body Type</h3>
            <p className="text-muted">Live breakdown across {vehicles.length} registered vehicles</p>
          </div>
          <span className="badge-tag">{vehicles.length} Cars</span>
        </div>
        <div className="chart-bars-vertical">
          {categoryBreakdown.groups.map((item, idx) => {
            const heightPct = Math.max(8, Math.round((item.count / categoryBreakdown.maxCount) * 100));
            return (
              <div className="chart-vbar-col" key={item.label}>
                <span className="chart-vbar-count">{item.count}</span>
                <div className="chart-vbar-track">
                  <motion.div
                    animate={{ scaleY: 1 }}
                    className="chart-vbar-fill"
                    initial={{ scaleY: 0 }}
                    style={{
                      height: `${heightPct}%`,
                      background: item.color,
                      originY: 1,
                    }}
                    transition={{ duration: 0.45, delay: 0.04 * idx, ease: LUXURY_EASE }}
                  />
                </div>
                <span className="chart-vbar-label">{item.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="dash-card admin-chart-card">
        <div className="dash-card-header">
          <div>
            <h3>Fleet Readiness &amp; Operations</h3>
            <p className="text-muted">Availability, transmission mix, and ledger margin</p>
          </div>
        </div>
        <div className="chart-bars-horizontal">
          {operationalRatios.map((metric, idx) => (
            <div className="chart-hbar-row" key={metric.label}>
              <div className="chart-hbar-meta">
                <strong>{metric.label}</strong>
                <span>{metric.detail}</span>
              </div>
              <div className="chart-hbar-track">
                <motion.div
                  animate={{ scaleX: 1 }}
                  className="chart-hbar-fill"
                  initial={{ scaleX: 0 }}
                  style={{
                    width: `${metric.pct}%`,
                    background: metric.color,
                    originX: 0,
                  }}
                  transition={{ duration: 0.48, delay: 0.05 * idx, ease: LUXURY_EASE }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 2. ADMIN DASHBOARD
// ============================================================================

export function AdminDashboard() {
  const [activeTab, setActiveTab] = useState<
    "dashboard" | "bookings" | "fleet" | "testimonials" | "customers" | "payments" | "reports" | "settings"
  >("dashboard");
  const [vehicles, setVehicles] = useState<Vehicle[]>(defaultVehicles);
  const [bookings, setBookings] = useState<any[]>([]);
  const [testimonials, setTestimonials] = useState<Testimonial[]>(sampleTestimonials);
  const [stats, setStats] = useState({
    totalBookings: 128,
    totalRevenue: 842500,
    activeFleet: 13,
    totalCustomers: 94,
  });
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [newVehiclePrice, setNewVehiclePrice] = useState<number>(0);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingTestimonial, setEditingTestimonial] = useState<Testimonial | null>(null);
  const [showTestimonialModal, setShowTestimonialModal] = useState(false);

  useEffect(() => {
    fetch("/api/stats")
      .then((r) => r.json())
      .then((data) => {
        if (data) setStats(data);
      })
      .catch(() => {});

    fetch("/api/bookings")
      .then((r) => r.json())
      .then((data) => {
        if (data.bookings) setBookings(data.bookings);
      })
      .catch(() => {});

    fetch("/api/testimonials")
      .then((r) => r.json())
      .then((data) => {
        if (data?.testimonials && Array.isArray(data.testimonials)) {
          setTestimonials(
            data.testimonials.map((row: any) => ({
              id: String(row.id),
              customerName: String(row.customer_name ?? row.customerName),
              initials: String(row.initials ?? "DY"),
              quote: String(row.quote),
              serviceCategory: String(row.service_category ?? row.serviceCategory),
              location: String(row.location),
              rating: Number(row.rating) || 5,
              verifiedBooking: Boolean(row.verified_booking ?? row.verifiedBooking),
              isSample: Boolean(row.is_sample ?? row.isSample),
            }))
          );
        }
      })
      .catch(() => {});

    fetch("/api/vehicles")
      .then((r) => r.json())
      .then((data) => {
        if (data.vehicles && data.vehicles.length > 0) {
          const mapped = data.vehicles.map((v: any) => ({
            ...v,
            dailyPrice: v.daily_price || v.dailyPrice || 5000,
            kmPerDay: v.km_per_day || v.kmPerDay || 220,
            extraKm: v.extra_km_rate || v.extraKm || 20,
            bodyType: v.body_type || v.bodyType,
          }));
          setVehicles(mapped);
        }
      })
      .catch(() => {});
  }, []);

  const handleUpdatePrice = async (slug: string) => {
    try {
      await fetch(`/api/vehicles/${slug}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ daily_price: newVehiclePrice }),
      });
      setVehicles((prev) =>
        prev.map((v) => (v.slug === slug ? { ...v, dailyPrice: newVehiclePrice } : v))
      );
      setEditingVehicle(null);
    } catch {
      alert("Updated in local interface");
    }
  };

  const handleToggleAvailability = async (slug: string, current: boolean) => {
    try {
      await fetch(`/api/vehicles/${slug}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_available: !current }),
      });
      setVehicles((prev) =>
        prev.map((v) => (v.slug === slug ? { ...v, is_available: !current } as any : v))
      );
    } catch {}
  };

  const handleDeleteVehicle = async (slug: string) => {
    if (confirm(`Remove vehicle ${slug} from active fleet catalog?`)) {
      try {
        await fetch(`/api/vehicles/${slug}`, { method: "DELETE" });
        setVehicles((prev) => prev.filter((v) => v.slug !== slug));
      } catch {
        setVehicles((prev) => prev.filter((v) => v.slug !== slug));
      }
    }
  };

  const readyVehicleCount = vehicles.filter((v) => (v as any).is_available !== false).length;

  return (
    <PortalShell
      activeTab={activeTab}
      avatarClassName="bg-burgundy text-white"
      avatarText="AD"
      navItems={[
        { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard size={18} /> },
        { id: "bookings", label: "Bookings", icon: <CalendarDays size={18} /> },
        { id: "fleet", label: "Fleet Management", icon: <Car size={18} /> },
        { id: "testimonials", label: "Testimonials", icon: <Star size={18} /> },
        { id: "customers", label: "Customers", icon: <Users size={18} /> },
        { id: "payments", label: "Payments & Accounts", icon: <CreditCard size={18} /> },
        { id: "reports", label: "Reports & Analytics", icon: <BarChart3 size={18} /> },
        { id: "settings", label: "Settings", icon: <Settings size={18} /> },
      ]}
      onSelectTab={(id) => setActiveTab(id as typeof activeTab)}
      pillLayoutId="admin-sidebar-pill"
      portalSubtitle="Admin Operations"
      sidebarFooter={
        <Link to="/" className="dash-logout-btn">
          <LogOut size={16} /> <span>Exit to Website</span>
        </Link>
      }
      userBadge={<span className="dash-role-badge">Super Admin</span>}
      userCardClassName="admin-user"
      userTitle="Fleet Administrator"
    >
        <header className="dash-topbar">
          <div>
            <span className="dash-eyebrow">OPERATIONS CONTROL · LUCKNOW HQ</span>
            <AnimatePresence mode="wait">
              <motion.h1
                animate={{ opacity: 1, y: 0 }}
                className="dash-title"
                exit={{ opacity: 0, y: -4 }}
                initial={{ opacity: 0, y: 6 }}
                key={activeTab}
                transition={{ duration: 0.2, ease: LUXURY_EASE }}
              >
                {activeTab === "dashboard" && "Fleet Executive Overview"}
                {activeTab === "bookings" && "Dispatch & Booking Management"}
                {activeTab === "fleet" && `Fleet Inventory Management (${vehicles.length} Vehicles)`}
                {activeTab === "testimonials" && `Guest Testimonials & Reviews (${testimonials.length})`}
                {activeTab === "customers" && "Customer Directory & KYC Approvals"}
                {activeTab === "payments" && "Revenue & Settlement Ledger"}
                {activeTab === "reports" && "Quarterly Revenue & Utilization"}
                {activeTab === "settings" && "Platform Configuration"}
              </motion.h1>
            </AnimatePresence>
          </div>
          <div className="dash-top-actions">
            {activeTab === "fleet" && (
              <motion.button
                className="button button--navy button--sm"
                onClick={() => setShowAddModal(true)}
                type="button"
                whileHover={{ y: -1 }}
                whileTap={TACTILE_TAP}
              >
                <Plus size={16} /> Add New Vehicle
              </motion.button>
            )}
            {activeTab === "testimonials" && (
              <motion.button
                className="button button--navy button--sm"
                onClick={() => {
                  setEditingTestimonial(null);
                  setShowTestimonialModal(true);
                }}
                type="button"
                whileHover={{ y: -1 }}
                whileTap={TACTILE_TAP}
              >
                <Plus size={16} /> Add Review
              </motion.button>
            )}
            <Link to="/fleet" className="button button--outline button--sm">
              Live Website View
            </Link>
          </div>
        </header>

        <AnimatePresence initial={false} mode="wait">
          {/* Admin Tab 1: Dashboard Overview */}
          {activeTab === "dashboard" && (
            <motion.div
              animate={{ opacity: 1, y: 0 }}
              className="dash-view-content"
              exit={{ opacity: 0, y: -6 }}
              initial={{ opacity: 0, y: 8 }}
              key="admin-dashboard"
              transition={{ duration: 0.2, ease: LUXURY_EASE }}
            >
              {/* Overview Stats Cards */}
              <div className="dash-metrics-grid">
                <motion.div
                  animate={{ opacity: 1, y: 0 }}
                  className="dash-metric-card"
                  initial={{ opacity: 0, y: 12 }}
                  transition={{ duration: 0.28, delay: 0, ease: LUXURY_EASE }}
                  whileHover={{ y: -3, transition: { duration: 0.2 } }}
                >
                  <div className="dash-metric-icon bg-navy-light">
                    <CalendarDays size={22} className="text-navy" />
                  </div>
                  <div>
                    <span className="dash-metric-label">Total Bookings</span>
                    <strong className="dash-metric-val">
                      <AnimatedCounter immediate value={stats.totalBookings} />
                    </strong>
                    <span className="dash-metric-hint text-success">↑ 14% this month</span>
                  </div>
                </motion.div>

                <motion.div
                  animate={{ opacity: 1, y: 0 }}
                  className="dash-metric-card"
                  initial={{ opacity: 0, y: 12 }}
                  transition={{ duration: 0.28, delay: 0.04, ease: LUXURY_EASE }}
                  whileHover={{ y: -3, transition: { duration: 0.2 } }}
                >
                  <div className="dash-metric-icon bg-gold-light">
                    <CreditCard size={22} className="text-gold" />
                  </div>
                  <div>
                    <span className="dash-metric-label">Total Revenue</span>
                    <strong className="dash-metric-val">
                      <AnimatedCounter formatIndian immediate prefix="₹" value={stats.totalRevenue} />
                    </strong>
                    <span className="dash-metric-hint text-success">↑ 18.2% YoY</span>
                  </div>
                </motion.div>

                <motion.div
                  animate={{ opacity: 1, y: 0 }}
                  className="dash-metric-card"
                  initial={{ opacity: 0, y: 12 }}
                  transition={{ duration: 0.28, delay: 0.08, ease: LUXURY_EASE }}
                  whileHover={{ y: -3, transition: { duration: 0.2 } }}
                >
                  <div className="dash-metric-icon bg-burgundy-light">
                    <Car size={22} className="text-burgundy" />
                  </div>
                  <div>
                    <span className="dash-metric-label">Active Fleet</span>
                    <strong className="dash-metric-val">
                      <AnimatedCounter immediate value={vehicles.length} />
                    </strong>
                    <span className="dash-metric-hint text-gold">
                      {readyVehicleCount} ready, {Math.max(0, vehicles.length - readyVehicleCount)} standby
                    </span>
                  </div>
                </motion.div>

                <motion.div
                  animate={{ opacity: 1, y: 0 }}
                  className="dash-metric-card"
                  initial={{ opacity: 0, y: 12 }}
                  transition={{ duration: 0.28, delay: 0.12, ease: LUXURY_EASE }}
                  whileHover={{ y: -3, transition: { duration: 0.2 } }}
                >
                  <div className="dash-metric-icon bg-green-light">
                    <Users size={22} className="text-green" />
                  </div>
                  <div>
                    <span className="dash-metric-label">Registered Customers</span>
                    <strong className="dash-metric-val">
                      <AnimatedCounter immediate value={stats.totalCustomers} />
                    </strong>
                    <span className="dash-metric-hint text-success">98% verified KYC</span>
                  </div>
                </motion.div>
              </div>

              {/* Live Animated Analytics Charts */}
              <AdminAnalyticsCharts
                totalBookings={stats.totalBookings}
                totalRevenue={stats.totalRevenue}
                vehicles={vehicles}
              />

              {/* Quick Actions & Recent Bookings */}
              <div className="dash-card">
                <div className="dash-card-header">
                  <h3>Dispatch &amp; Recent Bookings Overview</h3>
                  <button className="text-link" onClick={() => setActiveTab("bookings")} type="button">
                    Manage all bookings →
                  </button>
                </div>
                <div className="dash-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Ref ID</th>
                        <th>Customer Name</th>
                        <th>Vehicle</th>
                        <th>Pickup Date</th>
                        <th>Rental Amount</th>
                        <th>Payment</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td><strong>DYDLKO101</strong></td>
                        <td>Aditya Mehrotra</td>
                        <td>BMW 520d</td>
                        <td>24 Nov 2026</td>
                        <td>₹51,998</td>
                        <td><span className="badge-paid">Paid</span></td>
                        <td><span className="status-badge status-confirmed">Confirmed</span></td>
                      </tr>
                      <tr>
                        <td><strong>DYDLKO102</strong></td>
                        <td>Dr. Farah Naqvi</td>
                        <td>Mahindra Scorpio N</td>
                        <td>28 Nov 2026</td>
                        <td>₹16,500</td>
                        <td><span className="badge-pending">Pending</span></td>
                        <td><span className="status-badge status-confirmed">Confirmed</span></td>
                      </tr>
                      <tr>
                        <td><strong>DYDLKO103</strong></td>
                        <td>Rajesh Singhania</td>
                        <td>Audi A6 Matrix</td>
                        <td>21 Nov 2026</td>
                        <td>₹29,999</td>
                        <td><span className="badge-paid">Paid</span></td>
                        <td><span className="status-badge status-completed">Completed</span></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}

          {/* Admin Tab 2: Bookings */}
          {activeTab === "bookings" && (
            <motion.div
              animate="animate"
              className="dash-view-content"
              exit="exit"
              initial="initial"
              key="admin-bookings"
              variants={tabContentVariants}
            >
              <div className="dash-card">
                <div className="dash-card-header">
                  <div>
                    <h3>All Fleet Bookings &amp; Inquiries</h3>
                    <p className="text-muted">Real-time booking records from database and WhatsApp concierge.</p>
                  </div>
                </div>
                <div className="dash-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Booking Ref</th>
                        <th>Customer</th>
                        <th>Phone</th>
                        <th>Vehicle</th>
                        <th>Pickup Point</th>
                        <th>Dates</th>
                        <th>Amount</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bookings.map((b) => (
                        <tr key={b.id || b.booking_reference}>
                          <td><strong>{b.booking_reference}</strong></td>
                          <td>{b.customer_name}</td>
                          <td>{b.customer_phone}</td>
                          <td>{b.vehicle_name}</td>
                          <td>{b.pickup_location}</td>
                          <td>{b.pickup_date}</td>
                          <td><strong>₹{new Intl.NumberFormat("en-IN").format(b.estimated_rental || 5000)}</strong></td>
                          <td>
                            <span className={`status-badge status-${b.status || "confirmed"}`}>
                              {b.status || "confirmed"}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {bookings.length === 0 && (
                        <tr>
                          <td><strong>DYDLKO101</strong></td>
                          <td>Aditya Mehrotra</td>
                          <td>+91 98765 43210</td>
                          <td>BMW 520d</td>
                          <td>Amausi Airport</td>
                          <td>24 Nov - 26 Nov 2026</td>
                          <td>₹51,998</td>
                          <td><span className="status-badge status-confirmed">Confirmed</span></td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}

          {/* Admin Tab 3: Fleet Management */}
          {activeTab === "fleet" && (
            <motion.div
              animate="animate"
              className="dash-view-content"
              exit="exit"
              initial="initial"
              key="admin-fleet"
              variants={tabContentVariants}
            >
              <div className="dash-card">
                <div className="dash-card-header">
                  <div>
                    <h3>Complete Vehicle Fleet Inventory ({vehicles.length} Cars)</h3>
                    <p className="text-muted">Live vehicle pricing, active status, and fleet specification control.</p>
                  </div>
                </div>

                <div className="dash-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Car Model</th>
                        <th>Variant &amp; Year</th>
                        <th>Category</th>
                        <th>Fuel / Gear</th>
                        <th>Seats</th>
                        <th>Daily Price (₹)</th>
                        <th>Availability</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vehicles.map((v) => (
                        <tr key={v.slug}>
                          <td>
                            <strong>{v.name}</strong>
                          </td>
                          <td>{v.variant} ({v.year})</td>
                          <td><span className="badge-tag">{v.category}</span></td>
                          <td>{v.fuel} · {v.transmission}</td>
                          <td>{v.seats} seats</td>
                          <td>
                            {editingVehicle?.slug === v.slug ? (
                              <div className="price-edit-group">
                                <input
                                  type="number"
                                  defaultValue={v.dailyPrice}
                                  onChange={(e) => setNewVehiclePrice(Number(e.target.value))}
                                  className="price-input-sm"
                                />
                                <button
                                  className="button button--navy button--xs"
                                  onClick={() => handleUpdatePrice(v.slug)}
                                  type="button"
                                >
                                  Save
                                </button>
                              </div>
                            ) : (
                              <div className="price-display-group">
                                <strong>₹{new Intl.NumberFormat("en-IN").format(v.dailyPrice)}</strong>
                                <button
                                  className="icon-action-btn"
                                  onClick={() => {
                                    setEditingVehicle(v);
                                    setNewVehiclePrice(v.dailyPrice);
                                  }}
                                  title="Edit Price"
                                  type="button"
                                >
                                  <Edit2 size={14} />
                                </button>
                              </div>
                            )}
                          </td>
                          <td>
                            <button
                              className={`status-toggle-btn ${(v as any).is_available !== false ? "is-active" : "is-inactive"}`}
                              onClick={() => handleToggleAvailability(v.slug, (v as any).is_available !== false)}
                              type="button"
                            >
                              {(v as any).is_available !== false ? "Active (Available)" : "Maintenance"}
                            </button>
                          </td>
                          <td>
                            <button
                              className="icon-action-btn text-danger"
                              onClick={() => handleDeleteVehicle(v.slug)}
                              title="Remove Vehicle"
                              type="button"
                            >
                              <Trash2 size={16} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}

          {/* Admin Tab 3b: Testimonials Management */}
          {activeTab === "testimonials" && (
            <motion.div
              animate="animate"
              className="dash-view-content"
              exit="exit"
              initial="initial"
              key="admin-testimonials"
              variants={tabContentVariants}
            >
              <div className="dash-card">
                <div className="dash-card-header">
                  <div>
                    <h3>Homepage "Journeys Remembered" Reviews</h3>
                    <p className="text-muted">
                      Replace sample preview placeholders with genuine verified guest reviews synced to the database.
                    </p>
                  </div>
                </div>
                <div className="dash-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Customer</th>
                        <th>Quote Preview</th>
                        <th>Service &amp; Location</th>
                        <th>Rating</th>
                        <th>Badge / State</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {testimonials.map((t) => (
                        <tr key={t.id}>
                          <td>
                            <strong>{t.customerName}</strong>
                            <br />
                            <small className="text-muted">Initials: {t.initials}</small>
                          </td>
                          <td className="dash-testimonial-quote-cell">{t.quote}</td>
                          <td>
                            {t.serviceCategory}
                            <br />
                            <small className="text-muted">{t.location}</small>
                          </td>
                          <td>{t.rating} / 5 ★</td>
                          <td>
                            {t.isSample ? (
                              <span className="testimonial-sample-pill">Sample Preview</span>
                            ) : t.verifiedBooking ? (
                              <span className="testimonial-verified">Verified Booking</span>
                            ) : (
                              <span className="status-badge status-completed">Published</span>
                            )}
                          </td>
                          <td>
                            <div className="price-display-group">
                              <button
                                className="icon-action-btn"
                                onClick={() => {
                                  setEditingTestimonial(t);
                                  setShowTestimonialModal(true);
                                }}
                                title="Edit / Replace Review"
                                type="button"
                              >
                                <Edit2 size={15} />
                              </button>
                              <button
                                className="icon-action-btn text-danger"
                                onClick={async () => {
                                  try {
                                    await fetch(`/api/testimonials/${t.id}`, { method: "DELETE" });
                                  } catch {}
                                  setTestimonials((prev) => prev.filter((item) => item.id !== t.id));
                                }}
                                title="Remove Review"
                                type="button"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}

          {/* Admin Tab 4: Customers */}
          {activeTab === "customers" && (
            <motion.div
              animate="animate"
              className="dash-view-content"
              exit="exit"
              initial="initial"
              key="admin-customers"
              variants={tabContentVariants}
            >
              <div className="dash-card">
                <div className="dash-card-header">
                  <h3>Registered Customers Directory</h3>
                  <p className="text-muted">Verified renters in Lucknow and outstation guests.</p>
                </div>
                <div className="dash-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Customer Name</th>
                        <th>Email</th>
                        <th>Phone</th>
                        <th>City</th>
                        <th>KYC Status</th>
                        <th>Total Bookings</th>
                        <th>Total Spend</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td><strong>Aditya Mehrotra</strong></td>
                        <td>aditya.mehrotra@example.com</td>
                        <td>+91 98765 43210</td>
                        <td>Lucknow, UP</td>
                        <td><span className="badge-verified">Verified</span></td>
                        <td>4 bookings</td>
                        <td><strong>₹48,500</strong></td>
                      </tr>
                      <tr>
                        <td><strong>Dr. Farah Naqvi</strong></td>
                        <td>farah.naqvi@example.com</td>
                        <td>+91 94150 12345</td>
                        <td>Lucknow, UP</td>
                        <td><span className="badge-verified">Verified</span></td>
                        <td>2 bookings</td>
                        <td><strong>₹23,500</strong></td>
                      </tr>
                      <tr>
                        <td><strong>Rajesh Singhania</strong></td>
                        <td>rajesh.singhania@corp.com</td>
                        <td>+91 99887 76655</td>
                        <td>New Delhi</td>
                        <td><span className="badge-verified">Verified</span></td>
                        <td>5 bookings</td>
                        <td><strong>₹1,15,000</strong></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}

          {/* Admin Tab 5: Payments, Reports & Settings */}
          {(activeTab === "payments" || activeTab === "reports" || activeTab === "settings") && (
            <motion.div
              animate="animate"
              className="dash-view-content"
              exit="exit"
              initial="initial"
              key={`admin-${activeTab}`}
              variants={tabContentVariants}
            >
              <AdminAnalyticsCharts
                totalBookings={stats.totalBookings}
                totalRevenue={stats.totalRevenue}
                vehicles={vehicles}
              />
              <div className="dash-card">
                <div className="dash-card-header">
                  <h3>Financial Ledger &amp; Revenue Reports</h3>
                  <p className="text-muted">Total Gross Billings: ₹8,42,500 · Active Deposit Escrow: ₹95,000</p>
                </div>
                <div className="dash-stats-summary-box">
                  <div className="summary-col">
                    <span>Gross Rental Revenue</span>
                    <strong>
                      <AnimatedCounter formatIndian immediate prefix="₹" value={842500} />
                    </strong>
                  </div>
                  <div className="summary-col">
                    <span>Fleet Maintenance Spend</span>
                    <strong>
                      <AnimatedCounter formatIndian immediate prefix="₹" value={64200} />
                    </strong>
                  </div>
                  <div className="summary-col">
                    <span>Net Operating Income</span>
                    <strong className="text-success">
                      <AnimatedCounter formatIndian immediate prefix="₹" value={778300} />
                    </strong>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

      {/* Add Vehicle Modal */}
      <AnimatePresence>
        {showAddModal && (
          <motion.div
            animate="animate"
            className="modal-backdrop"
            exit="exit"
            initial="initial"
            onClick={() => setShowAddModal(false)}
            variants={modalBackdropVariants}
          >
            <motion.div
              animate="animate"
              className="modal-dialog"
              exit="exit"
              initial="initial"
              onClick={(e) => e.stopPropagation()}
              variants={modalPanelVariants}
            >
              <div className="modal-header">
                <h3>Add New Fleet Vehicle</h3>
                <button className="modal-close-btn" onClick={() => setShowAddModal(false)} type="button">×</button>
              </div>
              <form
                className="dash-modal-form"
                onSubmit={async (e: FormEvent<HTMLFormElement>) => {
                  e.preventDefault();
                  const formData = new FormData(e.currentTarget);
                  const vehicleObj = {
                    name: formData.get("name") as string,
                    variant: formData.get("variant") as string,
                    year: Number(formData.get("year")),
                    category: formData.get("category") as any,
                    fuel: formData.get("fuel") as any,
                    transmission: formData.get("transmission") as any,
                    seats: Number(formData.get("seats")) as any,
                    daily_price: Number(formData.get("daily_price")),
                    km_per_day: 220,
                    extra_km_rate: 20,
                    deposit: "To be discussed manually" as const,
                  };
                  try {
                    const res = await fetch("/api/vehicles", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(vehicleObj),
                    });
                    const json = await res.json();
                    if (json.vehicle) {
                      setVehicles([
                        {
                          ...json.vehicle,
                          dailyPrice: json.vehicle.daily_price,
                          kmPerDay: json.vehicle.km_per_day,
                          extraKm: json.vehicle.extra_km_rate,
                        },
                        ...vehicles,
                      ]);
                    }
                  } catch {
                    setVehicles([
                      {
                        ...vehicleObj,
                        slug: vehicleObj.name.toLowerCase().replace(/\s+/g, "-"),
                        dailyPrice: vehicleObj.daily_price,
                        kmPerDay: 220,
                        extraKm: 20,
                      },
                      ...vehicles,
                    ]);
                  }
                  setShowAddModal(false);
                }}
              >
                <div className="form-grid-2">
                  <label>
                    <span>Vehicle Name</span>
                    <input name="name" placeholder="e.g. Mercedes E-Class" required />
                  </label>
                  <label>
                    <span>Variant</span>
                    <input name="variant" placeholder="e.g. E220d Exclusive" required />
                  </label>
                </div>
                <div className="form-grid-2">
                  <label>
                    <span>Model Year</span>
                    <input name="year" type="number" defaultValue={2025} required />
                  </label>
                  <label>
                    <span>Category</span>
                    <select name="category" defaultValue="Luxury">
                      <option value="Luxury">Luxury</option>
                      <option value="SUV & Family">SUV &amp; Family</option>
                    </select>
                  </label>
                </div>
                <div className="form-grid-3">
                  <label>
                    <span>Fuel</span>
                    <select name="fuel" defaultValue="Diesel">
                      <option value="Diesel">Diesel</option>
                      <option value="Petrol">Petrol</option>
                    </select>
                  </label>
                  <label>
                    <span>Transmission</span>
                    <select name="transmission" defaultValue="Automatic">
                      <option value="Automatic">Automatic</option>
                      <option value="Manual">Manual</option>
                    </select>
                  </label>
                  <label>
                    <span>Seats</span>
                    <select name="seats" defaultValue="5">
                      <option value="5">5 Seats</option>
                      <option value="7">7 Seats</option>
                    </select>
                  </label>
                </div>
                <label>
                  <span>Daily Rental Price (₹ / 24 hrs)</span>
                  <input name="daily_price" type="number" defaultValue={8500} required />
                </label>
                <div className="modal-actions">
                  <button type="button" className="button button--outline" onClick={() => setShowAddModal(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="button button--navy">
                    Save Vehicle to Fleet
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Add / Edit Testimonial Modal */}
      <AnimatePresence>
        {showTestimonialModal && (
          <motion.div
            animate="animate"
            className="modal-backdrop"
            exit="exit"
            initial="initial"
            onClick={() => setShowTestimonialModal(false)}
            variants={modalBackdropVariants}
          >
            <motion.div
              animate="animate"
              className="modal-dialog"
              exit="exit"
              initial="initial"
              onClick={(e) => e.stopPropagation()}
              variants={modalPanelVariants}
            >
              <div className="modal-header">
                <h3>{editingTestimonial ? "Edit / Replace Testimonial" : "Add Guest Testimonial"}</h3>
                <button
                  className="modal-close-btn"
                  onClick={() => setShowTestimonialModal(false)}
                  type="button"
                >
                  ×
                </button>
              </div>
              <form
                className="dash-modal-form"
                onSubmit={async (e: FormEvent<HTMLFormElement>) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  const payload = {
                    customerName: String(fd.get("customerName") || "").trim(),
                    serviceCategory: String(fd.get("serviceCategory") || "").trim(),
                    location: String(fd.get("location") || "").trim(),
                    quote: String(fd.get("quote") || "").trim(),
                    rating: Number(fd.get("rating")) || 5,
                    verifiedBooking: fd.get("verifiedBooking") === "on",
                    isSample: false,
                  };
                  try {
                    if (editingTestimonial) {
                      const res = await fetch(`/api/testimonials/${editingTestimonial.id}`, {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(payload),
                      });
                      const json = await res.json();
                      if (json.testimonial) {
                        const updated: Testimonial = {
                          id: String(json.testimonial.id),
                          customerName: json.testimonial.customer_name,
                          initials: json.testimonial.initials,
                          quote: json.testimonial.quote,
                          serviceCategory: json.testimonial.service_category,
                          location: json.testimonial.location,
                          rating: Number(json.testimonial.rating) || 5,
                          verifiedBooking: Boolean(json.testimonial.verified_booking),
                          isSample: Boolean(json.testimonial.is_sample),
                        };
                        setTestimonials((prev) =>
                          prev.map((item) => (item.id === editingTestimonial.id ? updated : item))
                        );
                      }
                    } else {
                      const res = await fetch("/api/testimonials", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(payload),
                      });
                      const json = await res.json();
                      if (json.testimonial) {
                        const created: Testimonial = {
                          id: String(json.testimonial.id),
                          customerName: json.testimonial.customer_name,
                          initials: json.testimonial.initials,
                          quote: json.testimonial.quote,
                          serviceCategory: json.testimonial.service_category,
                          location: json.testimonial.location,
                          rating: Number(json.testimonial.rating) || 5,
                          verifiedBooking: Boolean(json.testimonial.verified_booking),
                          isSample: Boolean(json.testimonial.is_sample),
                        };
                        setTestimonials((prev) => [created, ...prev]);
                      }
                    }
                  } catch {}
                  setShowTestimonialModal(false);
                  setEditingTestimonial(null);
                }}
              >
                <label>
                  <span>Customer Name</span>
                  <input
                    defaultValue={editingTestimonial?.isSample ? "" : editingTestimonial?.customerName ?? ""}
                    name="customerName"
                    placeholder="Enter verified guest full name"
                    required
                  />
                </label>
                <div className="form-grid-2">
                  <label>
                    <span>Service Category</span>
                    <input
                      defaultValue={editingTestimonial?.serviceCategory ?? "Chauffeur Service"}
                      name="serviceCategory"
                      placeholder="e.g. Airport Transfer"
                      required
                    />
                  </label>
                  <label>
                    <span>Location</span>
                    <input
                      defaultValue={editingTestimonial?.location ?? "Lucknow"}
                      name="location"
                      placeholder="e.g. Gomti Nagar, Lucknow"
                      required
                    />
                  </label>
                </div>
                <label>
                  <span>Star Rating</span>
                  <select defaultValue={String(editingTestimonial?.rating ?? 5)} name="rating">
                    <option value="5">5 Stars</option>
                    <option value="4">4 Stars</option>
                    <option value="3">3 Stars</option>
                    <option value="2">2 Stars</option>
                    <option value="1">1 Star</option>
                  </select>
                </label>
                <label>
                  <span>Customer Testimonial Quote</span>
                  <textarea
                    defaultValue={editingTestimonial?.isSample ? "" : editingTestimonial?.quote ?? ""}
                    name="quote"
                    placeholder="Enter authentic guest feedback..."
                    required
                    rows={3}
                  />
                </label>
                <label className="dash-modal-checkbox">
                  <input
                    defaultChecked={Boolean(editingTestimonial?.verifiedBooking && !editingTestimonial?.isSample)}
                    name="verifiedBooking"
                    type="checkbox"
                  />
                  <span>Verified Booking (enable only when matched to a confirmed booking)</span>
                </label>
                <div className="modal-actions">
                  <button
                    className="button button--outline"
                    onClick={() => setShowTestimonialModal(false)}
                    type="button"
                  >
                    Cancel
                  </button>
                  <button className="button button--navy" type="submit">
                    Save Review
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </PortalShell>
  );
}

// ============================================================================
// 3. VENDOR DASHBOARD
// ============================================================================

export function VendorDashboard() {
  const [activeTab, setActiveTab] = useState<
    "dashboard" | "vehicles" | "bookings" | "earnings" | "settlements" | "profile"
  >("dashboard");

  const attachedVehicles = [
    { name: "Audi A6 Matrix", reg: "UP 32 NX 1008", trips: 14, earned: 112000, status: "Active (On Trip)" },
    { name: "Mahindra Scorpio N", reg: "UP 32 LZ 4500", trips: 8, earned: 62000, status: "Available" },
    { name: "Mahindra Thar ROXX", reg: "UP 32 QZ 9999", trips: 5, earned: 40000, status: "Available" },
  ];

  const maxEarned = Math.max(...attachedVehicles.map((v) => v.earned));

  return (
    <PortalShell
      activeTab={activeTab}
      avatarClassName="bg-navy text-gold"
      avatarText="AP"
      navItems={[
        { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard size={18} /> },
        { id: "vehicles", label: "My Vehicles (3)", icon: <Car size={18} /> },
        { id: "bookings", label: "Bookings (My Cars)", icon: <CalendarDays size={18} /> },
        { id: "earnings", label: "Earnings & Payouts", icon: <CreditCard size={18} /> },
        { id: "settlements", label: "Settlement History", icon: <FileCheck2 size={18} /> },
        { id: "profile", label: "Profile", icon: <User size={18} /> },
      ]}
      onSelectTab={(id) => setActiveTab(id as typeof activeTab)}
      pillLayoutId="vendor-sidebar-pill"
      portalSubtitle="Vendor Fleet Portal"
      sidebarFooter={
        <Link to="/" className="dash-logout-btn">
          <LogOut size={16} /> <span>Exit to Website</span>
        </Link>
      }
      userBadge={<span className="dash-vendor-id">Partner: VND-LKO-402</span>}
      userCardClassName="vendor-user"
      userTitle="Awadh Prestige Fleet"
    >
        <header className="dash-topbar">
          <div>
            <span className="dash-eyebrow">PARTNER FLEET PORTAL · LUCKNOW</span>
            <AnimatePresence mode="wait">
              <motion.h1
                animate={{ opacity: 1, y: 0 }}
                className="dash-title"
                exit={{ opacity: 0, y: -4 }}
                initial={{ opacity: 0, y: 6 }}
                key={activeTab}
                transition={{ duration: 0.2, ease: LUXURY_EASE }}
              >
                {activeTab === "dashboard" && "Awadh Prestige Fleet Dashboard"}
                {activeTab === "vehicles" && "Attached Vehicles Inventory"}
                {activeTab === "bookings" && "Dispatch Bookings (My Vehicles Only)"}
                {activeTab === "earnings" && "Revenue Share & Payout Statements"}
                {activeTab === "settlements" && "Settlement History & Invoices"}
                {activeTab === "profile" && "Partner Business Profile"}
              </motion.h1>
            </AnimatePresence>
          </div>
          <div className="dash-top-actions">
            <motion.a
              href="https://wa.me/916390000439?text=Hello%20DRIVE%20YOUR%20DREAMS%2C%20vendor%20partner%20support."
              target="_blank"
              rel="noreferrer"
              className="button button--navy button--sm"
              whileHover={{ y: -1 }}
              whileTap={TACTILE_TAP}
            >
              Partner Concierge
            </motion.a>
          </div>
        </header>

        {/* Vendor Animated Tab Content */}
        <AnimatePresence initial={false} mode="wait">
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="dash-view-content"
            exit={{ opacity: 0, y: -6 }}
            initial={{ opacity: 0, y: 8 }}
            key={activeTab}
            transition={{ duration: 0.2, ease: LUXURY_EASE }}
          >
            {/* Quick Metrics */}
            <div className="dash-metrics-grid">
              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="dash-metric-card"
                initial={{ opacity: 0, y: 12 }}
                transition={{ duration: 0.28, delay: 0, ease: LUXURY_EASE }}
                whileHover={{ y: -3, transition: { duration: 0.2 } }}
              >
                <div className="dash-metric-icon bg-navy-light">
                  <Car size={22} className="text-navy" />
                </div>
                <div>
                  <span className="dash-metric-label">Attached Vehicles</span>
                  <strong className="dash-metric-val">
                    <AnimatedCounter immediate suffix=" Cars" value={3} />
                  </strong>
                  <span className="dash-metric-hint text-success">All Active</span>
                </div>
              </motion.div>

              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="dash-metric-card"
                initial={{ opacity: 0, y: 12 }}
                transition={{ duration: 0.28, delay: 0.04, ease: LUXURY_EASE }}
                whileHover={{ y: -3, transition: { duration: 0.2 } }}
              >
                <div className="dash-metric-icon bg-gold-light">
                  <CalendarDays size={22} className="text-gold" />
                </div>
                <div>
                  <span className="dash-metric-label">Completed Bookings</span>
                  <strong className="dash-metric-val">
                    <AnimatedCounter immediate suffix=" Trips" value={27} />
                  </strong>
                  <span className="dash-metric-hint text-muted">98.5% guest satisfaction</span>
                </div>
              </motion.div>

              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="dash-metric-card"
                initial={{ opacity: 0, y: 12 }}
                transition={{ duration: 0.28, delay: 0.08, ease: LUXURY_EASE }}
                whileHover={{ y: -3, transition: { duration: 0.2 } }}
              >
                <div className="dash-metric-icon bg-burgundy-light">
                  <CreditCard size={22} className="text-burgundy" />
                </div>
                <div>
                  <span className="dash-metric-label">Total Earnings</span>
                  <strong className="dash-metric-val">
                    <AnimatedCounter formatIndian immediate prefix="₹" value={214000} />
                  </strong>
                  <span className="dash-metric-hint text-gold">80% revenue share</span>
                </div>
              </motion.div>

              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="dash-metric-card"
                initial={{ opacity: 0, y: 12 }}
                transition={{ duration: 0.28, delay: 0.12, ease: LUXURY_EASE }}
                whileHover={{ y: -3, transition: { duration: 0.2 } }}
              >
                <div className="dash-metric-icon bg-green-light">
                  <Wallet size={22} className="text-green" />
                </div>
                <div>
                  <span className="dash-metric-label">Pending Net Payout</span>
                  <strong className="dash-metric-val text-success">
                    <AnimatedCounter formatIndian immediate prefix="₹" value={32500} />
                  </strong>
                  <span className="dash-metric-hint text-success">Settlement cycle: weekly</span>
                </div>
              </motion.div>
            </div>

            {activeTab === "profile" ? (
              <div className="dash-card">
                <div className="dash-card-header">
                  <div>
                    <h3>Awadh Prestige Fleet — Partner Profile</h3>
                    <p className="text-muted">Lucknow verified fleet attachment account</p>
                  </div>
                  <span className="dash-verified-badge">
                    <ShieldCheck size={14} /> VND-LKO-402
                  </span>
                </div>
                <div className="dash-stats-summary-box">
                  <div className="summary-col">
                    <span>Operating Hub</span>
                    <strong>Lucknow (Gomti Nagar &amp; Amausi)</strong>
                  </div>
                  <div className="summary-col">
                    <span>Partner Share Tier</span>
                    <strong>80% Net Revenue Share</strong>
                  </div>
                  <div className="summary-col">
                    <span>Attached Fleet</span>
                    <strong>3 Active Vehicles</strong>
                  </div>
                </div>
              </div>
            ) : (
              <div className="dash-card">
                <div className="dash-card-header">
                  <h3>
                    {activeTab === "earnings" || activeTab === "settlements"
                      ? "Vehicle Revenue Share & Settlement Overview"
                      : "My Attached Vehicles"}
                  </h3>
                </div>
                <div className="dash-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Vehicle</th>
                        <th>Registration No.</th>
                        <th>Total Trips</th>
                        <th>Revenue Earned</th>
                        <th>Current Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {attachedVehicles.map((car, idx) => {
                        const sharePct = Math.round((car.earned / maxEarned) * 100);
                        return (
                          <tr key={car.reg}>
                            <td><strong>{car.name}</strong></td>
                            <td><code>{car.reg}</code></td>
                            <td>{car.trips} trips</td>
                            <td>
                              <strong>₹{new Intl.NumberFormat("en-IN").format(car.earned)}</strong>
                              <div className="vendor-share-bar-track">
                                <motion.div
                                  animate={{ scaleX: 1 }}
                                  className="vendor-share-bar-fill"
                                  initial={{ scaleX: 0 }}
                                  style={{ width: `${sharePct}%`, originX: 0 }}
                                  transition={{ duration: 0.65, delay: 0.09 * idx, ease: LUXURY_EASE }}
                                />
                              </div>
                            </td>
                            <td>
                              <span className={`status-badge ${car.status.includes("Active") ? "status-confirmed" : "status-completed"}`}>
                                {car.status}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
    </PortalShell>
  );
}
