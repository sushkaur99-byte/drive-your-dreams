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
  CreditCard,
  CheckCircle2,
  MapPin,
  ShieldCheck,
  AlertCircle,
  ExternalLink,
  Phone,
  Sparkles,
  Menu,
  X,
} from "lucide-react";
import { type Vehicle } from "./data";
import {
  AnimatedCounter,
  LUXURY_EASE,
  SPRING_TACTILE,
  TACTILE_TAP,
  fadeUpVariant,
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

export function PortalShell({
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
  const { user, loading: authLoading, logout, refreshSession } = useAuth();
  const [activeTab, setActiveTab] = useState<
    "dashboard" | "bookings" | "kyc" | "rewards" | "wallet" | "profile" | "support"
  >("dashboard");
  const [bookings, setBookings] = useState<any[]>([]);
  const [cancellingRef, setCancellingRef] = useState<string | null>(null);
  const [bookingActionNotice, setBookingActionNotice] = useState<string | null>(null);

  // Real Profile Form State
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileCity, setProfileCity] = useState("Lucknow");
  const [profileState, setProfileState] = useState("Uttar Pradesh");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!user) return;
    setProfileName(user.fullName || "");
    setProfilePhone(user.phone || "");
    setProfileCity(user.city || "Lucknow");
    setProfileState(user.state || "Uttar Pradesh");
  }, [user]);

  const loadMyBookings = (signal?: AbortSignal) => {
    fetch("/api/auth/my-bookings", { credentials: "include", signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.bookings && Array.isArray(data.bookings)) {
          setBookings(data.bookings);
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError") console.warn("Fetch bookings error:", err);
      });
  };

  useEffect(() => {
    if (!user) {
      setBookings([]);
      return;
    }
    const controller = new AbortController();
    loadMyBookings(controller.signal);
    return () => controller.abort();
  }, [user]);

  async function handleCancelOwnBooking(bookingReference: string) {
    if (cancellingRef) return;
    setCancellingRef(bookingReference);
    setBookingActionNotice(null);
    try {
      const res = await fetch(`/api/auth/my-bookings/${encodeURIComponent(bookingReference)}/cancel`, {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setBookingActionNotice(data?.error || "Could not cancel this booking.");
        return;
      }
      setBookingActionNotice(data?.message || "Booking cancelled and dates released.");
      loadMyBookings();
    } catch {
      setBookingActionNotice("Network error while cancelling booking. Please try again.");
    } finally {
      setCancellingRef(null);
    }
  }

  async function handleProfileSave(e: FormEvent) {
    e.preventDefault();
    setProfileSaving(true);
    setProfileMessage(null);
    try {
      const res = await fetch("/api/auth/profile", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: profileName.trim(),
          phone: profilePhone.trim(),
          city: profileCity.trim(),
          state: profileState.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setProfileMessage({ tone: "error", text: data?.error || "Unable to update profile." });
        return;
      }
      await refreshSession();
      setProfileMessage({ tone: "success", text: data?.message || "Profile updated and saved." });
    } catch {
      setProfileMessage({ tone: "error", text: "Network error while saving profile." });
    } finally {
      setProfileSaving(false);
    }
  }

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
              {/* Latest Reserved Journey (Real Customer Data Only) */}
              {(() => {
                const featuredBooking =
                  bookings.find((b) => ["confirmed", "active", "pending", "enquiry"].includes(b.status)) || bookings[0];
                if (!featuredBooking) {
                  return (
                    <motion.div
                      animate="visible"
                      className="dash-card dash-featured-booking"
                      initial="hidden"
                      variants={fadeUpVariant(18, 0.46)}
                    >
                      <div className="dash-card-header">
                        <div>
                          <span className="badge-gold">Ready for Your Next Drive</span>
                          <h3>No Active Reservations Yet</h3>
                        </div>
                      </div>
                      <p className="text-muted">
                        Your confirmed Lucknow self-drive and chauffeur reservations will appear here automatically once booked.
                      </p>
                      <div className="dash-pickup-footer">
                        <Link to="/fleet" className="button button--navy button--sm">
                          <Car size={15} /> Explore Fleet &amp; Reserve
                        </Link>
                      </div>
                    </motion.div>
                  );
                }
                return (
                  <motion.div
                    animate="visible"
                    className="dash-card dash-featured-booking"
                    initial="hidden"
                    variants={fadeUpVariant(18, 0.46)}
                  >
                    <div className="dash-card-header">
                      <div>
                        <span className="badge-gold">Reference: {featuredBooking.booking_reference}</span>
                        <h3>{featuredBooking.vehicle_name}</h3>
                      </div>
                      <span className={`booking-status-tag status-${featuredBooking.status || "confirmed"}`}>
                        {featuredBooking.status || "confirmed"}
                      </span>
                    </div>
                    <div className="dash-pickup-grid">
                      <div className="dash-pickup-point">
                        <MapPin size={18} className="text-gold" />
                        <div>
                          <span className="sub-label">Pickup Location</span>
                          <strong>{featuredBooking.pickup_location}</strong>
                          {featuredBooking.pickup_address && (
                            <span className="time-label">{featuredBooking.pickup_address}</span>
                          )}
                          <span className="time-label">
                            Pickup: {String(featuredBooking.pickup_date).slice(0, 10)} · {featuredBooking.pickup_time}
                          </span>
                        </div>
                      </div>
                      <div className="dash-pickup-point">
                        <MapPin size={18} className="text-burgundy" />
                        <div>
                          <span className="sub-label">Return Location</span>
                          <strong>{featuredBooking.drop_location}</strong>
                          {featuredBooking.drop_address && (
                            <span className="time-label">{featuredBooking.drop_address}</span>
                          )}
                          <span className="time-label">
                            Return: {String(featuredBooking.return_date).slice(0, 10)} · {featuredBooking.return_time} ({featuredBooking.rental_days || 1} day(s))
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="dash-pickup-footer">
                      <div className="dash-pickup-specs">
                        <span>Includes {featuredBooking.included_km || 220} km</span> ·{" "}
                        <span>
                          Total: ₹{new Intl.NumberFormat("en-IN").format(Number(featuredBooking.total_rental_payable ?? featuredBooking.estimated_rental ?? 0))}
                        </span>{" "}
                        · <span>Deposit: {featuredBooking.security_deposit_note || "To be discussed manually"}</span>
                      </div>
                      <a
                        href={
                          featuredBooking.whatsapp_message ||
                          `https://wa.me/916390000439?text=${encodeURIComponent(
                            `Hello DRIVE YOUR DREAMS, regarding my booking ${featuredBooking.booking_reference}.`
                          )}`
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="button button--outline button--sm"
                      >
                        Contact Handover Executive <ExternalLink size={14} />
                      </a>
                    </div>
                  </motion.div>
                );
              })()}

              {/* Recent Booking History Table (Real Customer Data Only) */}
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
                        <th>Rental Amount</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bookings.slice(0, 5).map((b) => (
                        <tr key={b.id || b.booking_reference}>
                          <td><strong>{b.booking_reference}</strong></td>
                          <td>{b.vehicle_name}</td>
                          <td>{String(b.pickup_date).slice(0, 10)} → {String(b.return_date).slice(0, 10)}</td>
                          <td>{b.pickup_address || b.pickup_location}</td>
                          <td>
                            <strong>
                              ₹{new Intl.NumberFormat("en-IN").format(Number(b.total_rental_payable ?? b.estimated_rental ?? 0))}
                            </strong>
                          </td>
                          <td>
                            <span className={`status-badge status-${b.status || "confirmed"}`}>
                              {b.status || "confirmed"}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {bookings.length === 0 && (
                        <tr>
                          <td colSpan={6} className="text-muted">
                            No bookings found for your account yet.
                          </td>
                        </tr>
                      )}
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
                {bookingActionNotice && (
                  <p className="doorstep-status doorstep-status--info" role="status" style={{ marginBottom: "0.75rem" }}>
                    {bookingActionNotice}
                  </p>
                )}
                <div className="dash-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Booking Ref</th>
                        <th>Vehicle</th>
                        <th>Pickup &amp; Drop</th>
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
                          <td>
                            <div>{b.pickup_address || b.pickup_location}</div>
                            {b.drop_address && b.drop_address !== b.pickup_address && (
                              <small className="text-muted">Drop: {b.drop_address}</small>
                            )}
                          </td>
                          <td>{String(b.pickup_date).slice(0, 10)} {b.pickup_time}</td>
                          <td>{b.rental_days || 1} day(s)</td>
                          <td>
                            <strong>
                              ₹{new Intl.NumberFormat("en-IN").format(Number(b.total_rental_payable ?? b.estimated_rental ?? 0))}
                            </strong>
                          </td>
                          <td>
                            <span className={`status-badge status-${b.status || "confirmed"}`}>
                              {b.status || "confirmed"}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                              <a
                                href={b.whatsapp_message || "https://wa.me/916390000439"}
                                target="_blank"
                                rel="noreferrer"
                                className="dash-action-btn"
                              >
                                WhatsApp
                              </a>
                              {["enquiry", "pending", "confirmed"].includes(b.status) && (
                                <button
                                  className="dash-action-btn"
                                  disabled={cancellingRef === b.booking_reference}
                                  onClick={() => handleCancelOwnBooking(b.booking_reference)}
                                  type="button"
                                >
                                  {cancellingRef === b.booking_reference ? "Cancelling..." : "Cancel"}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {bookings.length === 0 && (
                        <tr>
                          <td colSpan={8} className="text-muted">
                            You have not made any reservations yet. Browse our Lucknow fleet to book your first drive.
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
                    <h3>Wallet &amp; Payment Summary</h3>
                    <p className="text-muted">Real rental charges and security deposit notes from your reservations.</p>
                  </div>
                  <strong className="wallet-balance-amount">
                    ₹{new Intl.NumberFormat("en-IN").format(totalSpent)}
                  </strong>
                </div>

                <div className="wallet-transactions">
                  <h4>Booking Payment Statements</h4>
                  {bookings.length === 0 ? (
                    <p className="text-muted">No booking payment records yet. Completed and active reservations will appear here.</p>
                  ) : (
                    bookings.map((b) => (
                      <div className="trans-row" key={b.id || b.booking_reference}>
                        <div>
                          <strong>{b.vehicle_name} · {b.booking_reference}</strong>
                          <span className="text-muted">
                            {String(b.pickup_date).slice(0, 10)} · Payment: {b.payment_status || "pending_offline"} · Deposit: {b.security_deposit_note || "To be discussed manually"}
                          </span>
                        </div>
                        <strong className="text-navy">
                          ₹{new Intl.NumberFormat("en-IN").format(Number(b.total_rental_payable ?? b.estimated_rental ?? 0))}
                        </strong>
                      </div>
                    ))
                  )}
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
                <form className="dash-form" onSubmit={handleProfileSave}>
                  <div className="dash-form-row">
                    <label>
                      <span>Full Name</span>
                      <input
                        onChange={(e) => setProfileName(e.target.value)}
                        required
                        value={profileName}
                      />
                    </label>
                    <label>
                      <span>Email Address (Account ID)</span>
                      <input disabled readOnly type="email" value={customerEmail} />
                    </label>
                  </div>
                  <div className="dash-form-row">
                    <label>
                      <span>Mobile Phone</span>
                      <input
                        onChange={(e) => setProfilePhone(e.target.value)}
                        required
                        value={profilePhone}
                      />
                    </label>
                    <label>
                      <span>City of Residence</span>
                      <input
                        onChange={(e) => setProfileCity(e.target.value)}
                        required
                        value={profileCity}
                      />
                    </label>
                  </div>
                  {profileMessage && (
                    <p
                      className={`doorstep-status doorstep-status--${profileMessage.tone}`}
                      role={profileMessage.tone === "error" ? "alert" : "status"}
                    >
                      {profileMessage.text}
                    </p>
                  )}
                  <motion.button
                    className="button button--navy"
                    disabled={profileSaving}
                    type="submit"
                    whileTap={TACTILE_TAP}
                  >
                    {profileSaving ? "Saving..." : "Save Changes"}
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

export function AdminAnalyticsCharts({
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
    const availableCount = vehicles.filter((v) => (v as any).is_available !== false && (v as any).is_published !== false).length;
    const readyPct = Math.round((availableCount / total) * 100);
    const automaticCount = vehicles.filter((v) => v.transmission === "Automatic").length;
    const autoPct = Math.round((automaticCount / total) * 100);
    const publishedCount = vehicles.filter((v) => (v as any).is_published !== false).length;
    const publishedPct = Math.round((publishedCount / total) * 100);

    return [
      {
        label: "Active Fleet Readiness",
        detail: `${availableCount} of ${vehicles.length} vehicles ready (${readyPct}%)`,
        pct: readyPct,
        color: "#3E2518",
      },
      {
        label: "Published Catalog Coverage",
        detail: `${publishedCount} of ${vehicles.length} published (${publishedPct}%)`,
        pct: publishedPct,
        color: "#C9A15B",
      },
      {
        label: "Automatic Transmission Share",
        detail: `${automaticCount} of ${vehicles.length} cars (${autoPct}%) · ${totalBookings} bookings`,
        pct: autoPct,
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

export { AdminDashboard } from "./AdminDashboard";

// ============================================================================
// 2. ADMIN DASHBOARD (Implemented in src/AdminDashboard.tsx)
// ============================================================================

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
