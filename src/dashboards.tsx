import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { useAuth } from "./auth";
import {
  IS_FRONTEND_PREVIEW_MODE,
  PREVIEW_CUSTOMER_BOOKINGS,
  getPreviewPaymentHistory,
} from "./previewMode";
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
  Upload,
  Menu,
  X,
} from "lucide-react";
import { type Vehicle } from "./data";
import { CustomerLiveTrackingCard } from "./LiveTracking";
import {
  AnimatedCounter,
  LUXURY_EASE,
  SPRING_TACTILE,
  TACTILE_TAP,
  fadeUpVariant,
  modalBackdropVariants,
  modalPanelVariants,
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

type CanonicalPaymentStatus = "pending" | "partially_paid" | "paid" | "refunded";

type CustomerBooking = {
  id?: string;
  booking_reference: string;
  vehicle_slug?: string;
  vehicle_name: string;
  pickup_location?: string;
  drop_location?: string;
  pickup_address?: string | null;
  drop_address?: string | null;
  pickup_date: string;
  return_date?: string;
  pickup_time?: string;
  return_time?: string;
  rental_days?: number;
  included_km?: number;
  extra_km_rate?: number | string;
  base_rental?: number | string | null;
  tax_rate_percent?: number | string | null;
  tax_amount?: number | string | null;
  total_rental_payable?: number | string | null;
  estimated_rental?: number | string | null;
  security_deposit_amount?: number | string | null;
  security_deposit_note?: string | null;
  whatsapp_message?: string | null;
  status: string;
  payment_status?: CanonicalPaymentStatus | string;
  total_paid?: number | string | null;
  total_refunded?: number | string | null;
  net_paid?: number | string | null;
  balance_due?: number | string | null;
  created_at?: string;
};

type CustomerPaymentSummary = {
  booking_id?: string;
  booking_reference: string;
  booking_status: string;
  payment_status: CanonicalPaymentStatus | string;
  total_rental_payable: number | string;
  total_paid: number | string;
  total_refunded: number | string;
  net_paid: number | string;
  balance_due: number | string;
};

type CustomerPaymentRecord = {
  id: string;
  entry_type: "payment" | "refund";
  amount: number | string;
  payment_method: "cash" | "upi" | "bank_transfer" | "card_offline" | "other" | string;
  payment_date: string;
  reference_number?: string | null;
  recorded_by_role: "vendor" | "admin" | string;
  created_at?: string;
};

function formatCustomerInr(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(safe)}`;
}

function formatPaymentStatusLabel(status?: string | null): string {
  switch (String(status || "pending").toLowerCase()) {
    case "paid":
      return "Paid";
    case "partially_paid":
      return "Partially Paid";
    case "refunded":
      return "Refunded";
    default:
      return "Pending";
  }
}

function formatPaymentMethodLabel(method?: string | null): string {
  switch (String(method || "").toLowerCase()) {
    case "cash":
      return "Cash";
    case "upi":
      return "UPI";
    case "bank_transfer":
      return "Bank Transfer";
    case "card_offline":
      return "Card (Offline)";
    default:
      return "Other";
  }
}

type PromotionalOffer = {
  id: string;
  title: string;
  description: string;
  discountType: "percentage" | "flat";
  discountValue: number;
  validFrom: string;
  validUntil: string;
  minBookingAmount: number | null;
  eligibilityConditions: string[];
  termsAndConditions: string[];
};

function formatOfferDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function isOfferCurrentlyValid(offer: PromotionalOffer, nowMs = Date.now()): boolean {
  const fromMs = new Date(offer.validFrom).getTime();
  const untilMs = new Date(offer.validUntil).getTime();
  if (!Number.isFinite(fromMs) || !Number.isFinite(untilMs)) return false;
  return nowMs >= fromMs && nowMs <= untilMs && offer.discountValue > 0;
}

function CustomerOffersSection() {
  const [offers, setOffers] = useState<PromotionalOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    if (IS_FRONTEND_PREVIEW_MODE) {
      setOffers([]);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetch("/api/offers", { credentials: "include", signal: controller.signal })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || "Unable to load promotional offers right now.");
        }
        const rawList = Array.isArray(data?.offers) ? (data.offers as PromotionalOffer[]) : [];
        const verified = rawList.filter((item) => isOfferCurrentlyValid(item));
        setOffers(verified);
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Unable to load promotional offers right now.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [reloadNonce]);

  return (
    <div className="cust-offers-stack">
      <div className="dash-card">
        <div className="dash-card-header">
          <div>
            <h3>Promotional Offers</h3>
            <p className="text-muted">
              Verified seasonal privileges and booking discounts applicable to eligible Lucknow reservations.
            </p>
          </div>
          <span className="cust-offers-count-pill">
            {loading ? "Checking…" : offers.length === 1 ? "1 Active Offer" : `${offers.length} Active Offers`}
          </span>
        </div>

        {loading && (
          <div className="cust-offers-state-box" role="status" aria-live="polite">
            <Sparkles size={18} className="text-gold" />
            <span>Checking active promotional offers…</span>
          </div>
        )}

        {!loading && error && (
          <div className="cust-offers-error-box" role="alert">
            <div className="cust-offers-error-copy">
              <AlertCircle size={18} />
              <span>{error}</span>
            </div>
            <button
              className="button button--outline button--sm"
              onClick={() => setReloadNonce((n) => n + 1)}
              type="button"
            >
              Retry
            </button>
          </div>
        )}

        {!loading && !error && offers.length === 0 && (
          <div className="cust-offers-empty">
            <div className="cust-offers-empty-icon" aria-hidden="true">
              <Gift size={26} />
            </div>
            <h4>No active offers right now</h4>
            <p>
              There are currently no active promotional campaigns. Every online reservation uses transparent,
              real-time Lucknow fleet pricing with no hidden markups. For bespoke wedding convoys or corporate
              engagements, explore our curated packages.
            </p>
            <div className="cust-offers-empty-actions">
              <Link className="button button--navy" to="/fleet">
                <Car size={16} /> Explore Luxury Fleet
              </Link>
              <Link className="button button--outline" to="/offers">
                View Curated Packages <ExternalLink size={15} />
              </Link>
            </div>
          </div>
        )}

        {!loading && !error && offers.length > 0 && (
          <div className="cust-offers-grid">
            {offers.map((offer) => {
              const discountLabel =
                offer.discountType === "percentage"
                  ? `${offer.discountValue}% OFF`
                  : `₹${new Intl.NumberFormat("en-IN").format(offer.discountValue)} OFF`;

              return (
                <article className="cust-offer-card" key={offer.id}>
                  <div className="cust-offer-card-top">
                    <span className="cust-offer-badge">{discountLabel}</span>
                    <span className="cust-offer-validity">
                      <CalendarDays size={14} /> Valid {formatOfferDate(offer.validFrom)} –{" "}
                      {formatOfferDate(offer.validUntil)}
                    </span>
                  </div>

                  <h4 className="cust-offer-title">{offer.title}</h4>
                  <p className="cust-offer-desc">{offer.description}</p>

                  {offer.minBookingAmount !== null && offer.minBookingAmount > 0 && (
                    <div className="cust-offer-meta-row">
                      <span className="cust-offer-meta-pill">
                        Min. booking: ₹{new Intl.NumberFormat("en-IN").format(offer.minBookingAmount)}
                      </span>
                    </div>
                  )}

                  {offer.eligibilityConditions.length > 0 && (
                    <div className="cust-offer-section">
                      <span className="cust-offer-section-label">Eligibility</span>
                      <ul className="cust-offer-list">
                        {offer.eligibilityConditions.map((cond, idx) => (
                          <li key={idx}>
                            <CheckCircle2 size={14} />
                            <span>{cond}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {offer.termsAndConditions.length > 0 && (
                    <details className="cust-offer-terms">
                      <summary>Terms &amp; Conditions</summary>
                      <ul>
                        {offer.termsAndConditions.map((term, idx) => (
                          <li key={idx}>{term}</li>
                        ))}
                      </ul>
                    </details>
                  )}

                  <div className="cust-offer-card-footer">
                    <Link className="button button--navy button--sm" to="/fleet">
                      Explore Eligible Fleet
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <div className="dash-card">
        <div className="dash-card-header">
          <div>
            <h3>Awadh Royal Rewards</h3>
            <p className="text-muted">Rewards programme coming soon.</p>
          </div>
          <div className="rewards-pill">
            <Sparkles size={16} /> Coming Soon
          </div>
        </div>

        <div className="dash-note-box" style={{ marginTop: "0.75rem" }}>
          <ShieldCheck size={18} className="text-gold" />
          <p style={{ margin: 0 }}>
            Our member loyalty points ledger is not active yet. We never display estimated points or unverified
            coupon codes — once the programme launches, verified benefits will appear here automatically.
          </p>
        </div>
      </div>
    </div>
  );
}

export function CustomerDashboard({
  onOpenBooking: _onOpenBooking,
  onOpenLogin,
}: {
  onOpenBooking?: () => void;
  onOpenLogin?: () => void;
}) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, loading: authLoading, logout, refreshSession } = useAuth();
  const initialTabParam = searchParams.get("tab");
  const kycBookingRef = searchParams.get("booking") || "";
  const [activeTab, setActiveTab] = useState<
    "dashboard" | "bookings" | "kyc" | "rewards" | "wallet" | "profile" | "support"
  >(
    initialTabParam && ["dashboard", "bookings", "kyc", "rewards", "wallet", "profile", "support"].includes(initialTabParam)
      ? (initialTabParam as "dashboard" | "bookings" | "kyc" | "rewards" | "wallet" | "profile" | "support")
      : "dashboard"
  );

  useEffect(() => {
    const tabParam = searchParams.get("tab");
    if (tabParam && ["dashboard", "bookings", "kyc", "rewards", "wallet", "profile", "support"].includes(tabParam)) {
      setActiveTab(tabParam as typeof activeTab);
    }
  }, [searchParams]);
  const [bookings, setBookings] = useState<CustomerBooking[]>([]);
  const [cancellingRef, setCancellingRef] = useState<string | null>(null);
  const [bookingActionNotice, setBookingActionNotice] = useState<string | null>(null);

  // Read-only Customer Payment History Modal State
  const [paymentHistoryBooking, setPaymentHistoryBooking] = useState<CustomerBooking | null>(null);
  const [paymentHistoryLoading, setPaymentHistoryLoading] = useState(false);
  const [paymentHistoryError, setPaymentHistoryError] = useState<string | null>(null);
  const [paymentHistorySummary, setPaymentHistorySummary] = useState<CustomerPaymentSummary | null>(null);
  const [paymentHistoryRecords, setPaymentHistoryRecords] = useState<CustomerPaymentRecord[]>([]);

  // Real Profile Form State
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileCity, setProfileCity] = useState("Lucknow");
  const [profileState, setProfileState] = useState("Uttar Pradesh");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [kycStatus, setKycStatus] = useState<string>("not_submitted");

  useEffect(() => {
    if (!user) return;
    setProfileName(user.fullName || "");
    setProfilePhone(user.phone || "");
    setProfileCity(user.city || "Lucknow");
    setProfileState(user.state || "Uttar Pradesh");
  }, [user]);

  const loadMyBookings = (signal?: AbortSignal) => {
    if (IS_FRONTEND_PREVIEW_MODE) {
      setBookings(PREVIEW_CUSTOMER_BOOKINGS);
      return;
    }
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

  const handleKycStatusChange = useCallback(
    (nextStatus: string, shouldRefreshSession = false) => {
      setKycStatus(nextStatus);
      if (shouldRefreshSession) {
        refreshSession();
      }
    },
    [refreshSession]
  );

  const userId = user?.id || null;
  const userRole = user?.role || null;
  const userKycVerified = Boolean(user?.kycVerified);

  useEffect(() => {
    if (!authLoading && userRole === "admin") {
      navigate("/admin", { replace: true });
    }
  }, [authLoading, userRole, navigate]);

  useEffect(() => {
    if (!userId || userRole === "admin") {
      setBookings([]);
      return;
    }
    const controller = new AbortController();
    loadMyBookings(controller.signal);
    if (!IS_FRONTEND_PREVIEW_MODE) {
      fetch("/api/kyc/me", { credentials: "include", signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.profile?.status) {
            setKycStatus(data.profile.status);
          } else {
            setKycStatus(userKycVerified ? "approved" : "not_submitted");
          }
        })
        .catch(() => {});
    }
    return () => controller.abort();
  }, [userId, userRole, userKycVerified]);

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

  async function loadBookingPaymentHistory(bookingReference: string) {
    if (IS_FRONTEND_PREVIEW_MODE) {
      const mock = getPreviewPaymentHistory(bookingReference);
      setPaymentHistorySummary(mock.summary);
      setPaymentHistoryRecords(mock.records);
      setPaymentHistoryError(null);
      setPaymentHistoryLoading(false);
      return;
    }
    setPaymentHistoryLoading(true);
    setPaymentHistoryError(null);
    try {
      const res = await fetch(`/api/auth/my-bookings/${encodeURIComponent(bookingReference)}/payments`, {
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setPaymentHistoryError(data?.error || "Unable to load payment history right now.");
        setPaymentHistorySummary(null);
        setPaymentHistoryRecords([]);
        return;
      }
      setPaymentHistorySummary(data?.summary || null);
      setPaymentHistoryRecords(Array.isArray(data?.records) ? data.records : []);
    } catch {
      setPaymentHistoryError("Network error while loading payment history. Please try again.");
      setPaymentHistorySummary(null);
      setPaymentHistoryRecords([]);
    } finally {
      setPaymentHistoryLoading(false);
    }
  }

  function handleOpenPaymentHistory(booking: CustomerBooking) {
    setPaymentHistoryBooking(booking);
    setPaymentHistorySummary(null);
    setPaymentHistoryRecords([]);
    loadBookingPaymentHistory(booking.booking_reference);
  }

  function handleClosePaymentHistory() {
    setPaymentHistoryBooking(null);
    setPaymentHistoryError(null);
    setPaymentHistorySummary(null);
    setPaymentHistoryRecords([]);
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

  if (user.role === "admin") {
    return (
      <div className="dash-auth-gate">
        <div className="dash-auth-gate-card">
          <span className="eyebrow">Admin Account · Portal Separation</span>
          <h1>Admin Portal Access Only</h1>
          <p>
            You are signed in as administrator <strong>{user.email}</strong>. Administrator accounts use the Admin Portal and cannot access the Customer Portal.
          </p>
          <div className="dash-auth-gate-actions">
            <Link className="button button--navy" to="/admin">
              Go to Admin Portal
            </Link>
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

      <CustomerLiveTrackingCard />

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
                  <span className="dash-metric-label">Rewards Programme</span>
                  <strong className="dash-metric-val">Coming Soon</strong>
                  <span className="dash-metric-hint text-gold">Loyalty programme launching soon</span>
                </div>
              </motion.div>

              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="dash-metric-card"
                initial={{ opacity: 0, y: 12 }}
                transition={{ duration: 0.28, delay: 0.12, ease: LUXURY_EASE }}
                whileHover={{ y: -3, transition: { duration: 0.2 } }}
              >
                <div className={`dash-metric-icon ${user.kycVerified ? "bg-green-light" : "bg-gold-light"}`}>
                  <ShieldCheck size={22} className={user.kycVerified ? "text-green" : "text-gold"} />
                </div>
                <div>
                  <span className="dash-metric-label">KYC Verification</span>
                  <strong className={`dash-metric-val ${user.kycVerified ? "text-success" : ""}`}>
                    {user.kycVerified || kycStatus === "approved"
                      ? "Verified"
                      : kycStatus === "pending_review"
                        ? "Pending Review"
                        : kycStatus === "rejected"
                          ? "Rejected"
                          : kycStatus === "reverification_required"
                            ? "Re-verify"
                            : kycStatus === "draft"
                              ? "Draft"
                              : "Not Submitted"}
                  </strong>
                  <span className={`dash-metric-hint ${user.kycVerified ? "text-success" : "text-muted"}`}>
                    {user.kycVerified || kycStatus === "approved"
                      ? "Approved by Admin"
                      : kycStatus === "pending_review"
                        ? "Awaiting Admin review"
                        : "Submit documents in KYC tab"}
                  </span>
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
                      <th>Total Rental</th>
                      <th>Paid / Balance</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bookings.map((b) => {
                      const payable = Number(b.total_rental_payable ?? b.estimated_rental ?? 0);
                      const totalPaid = Number(b.total_paid ?? 0);
                      const totalRefunded = Number(b.total_refunded ?? 0);
                      const netPaid =
                        b.net_paid !== undefined && b.net_paid !== null
                          ? Number(b.net_paid)
                          : Math.max(0, totalPaid - totalRefunded);
                      const balanceDue =
                        b.balance_due !== undefined && b.balance_due !== null
                          ? Number(b.balance_due)
                          : Math.max(0, payable - totalPaid + totalRefunded);
                      const isCancelled = b.status === "cancelled";

                      return (
                        <tr key={b.id || b.booking_reference}>
                          <td><strong>{b.booking_reference}</strong></td>
                          <td>
                            <div>{b.vehicle_name}</div>
                            <small className="text-muted">{b.rental_days || 1} day(s)</small>
                          </td>
                          <td>
                            <div>{b.pickup_address || b.pickup_location}</div>
                            {b.drop_address && b.drop_address !== b.pickup_address && (
                              <small className="text-muted">Drop: {b.drop_address}</small>
                            )}
                          </td>
                          <td>{String(b.pickup_date).slice(0, 10)} {b.pickup_time}</td>
                          <td>
                            <strong>{formatCustomerInr(payable)}</strong>
                            {Number(b.tax_amount ?? 0) > 0 && (
                              <div>
                                <small className="text-muted">
                                  Incl. {Number(b.tax_rate_percent ?? 18)}% GST ({formatCustomerInr(Number(b.tax_amount))})
                                </small>
                              </div>
                            )}
                          </td>
                          <td>
                            <div>
                              <strong>Paid: {formatCustomerInr(netPaid)}</strong>
                            </div>
                            <small className="text-muted">
                              Balance: {isCancelled ? "—" : formatCustomerInr(balanceDue)}
                            </small>
                          </td>
                          <td>
                            <span className={`status-badge status-${b.status || "confirmed"}`}>
                              {b.status || "confirmed"}
                            </span>
                            <div style={{ marginTop: "0.3rem" }}>
                              <span className="badge-tag">
                                {formatPaymentStatusLabel(b.payment_status)}
                              </span>
                            </div>
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                              <button
                                className="dash-action-btn"
                                onClick={() => handleOpenPaymentHistory(b)}
                                type="button"
                              >
                                Payment History
                              </button>
                              {!user.kycVerified &&
                                kycStatus !== "approved" &&
                                b.status !== "cancelled" &&
                                b.status !== "completed" && (
                                  <Link
                                    className="dash-action-btn"
                                    to={`/dashboard?tab=kyc&booking=${encodeURIComponent(b.booking_reference)}`}
                                  >
                                    Complete KYC
                                  </Link>
                                )}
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
                      );
                    })}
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
            <CustomerKycSection
              bookingReference={kycBookingRef}
              defaultName={user.fullName || ""}
              defaultPhone={user.phone || ""}
              kycVerified={Boolean(user.kycVerified)}
              onClearBookingRef={() => {
                const next = new URLSearchParams(searchParams);
                next.delete("booking");
                setSearchParams(next, { replace: true });
              }}
              onStatusChange={handleKycStatusChange}
            />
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
            <CustomerOffersSection />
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
                  bookings.map((b) => {
                    const payable = Number(b.total_rental_payable ?? b.estimated_rental ?? 0);
                    const netPaid =
                      b.net_paid !== undefined && b.net_paid !== null
                        ? Number(b.net_paid)
                        : Math.max(0, Number(b.total_paid ?? 0) - Number(b.total_refunded ?? 0));
                    const balanceDue =
                      b.balance_due !== undefined && b.balance_due !== null
                        ? Number(b.balance_due)
                        : Math.max(0, payable - Number(b.total_paid ?? 0) + Number(b.total_refunded ?? 0));
                    return (
                      <div className="trans-row" key={b.id || b.booking_reference}>
                        <div>
                          <strong>{b.vehicle_name} · {b.booking_reference}</strong>
                          <span className="text-muted">
                            {String(b.pickup_date).slice(0, 10)} · Payment: {formatPaymentStatusLabel(b.payment_status)} · Paid: {formatCustomerInr(netPaid)} · Balance: {b.status === "cancelled" ? "—" : formatCustomerInr(balanceDue)}
                            {Number(b.tax_amount ?? 0) > 0
                              ? ` · Incl. ${Number(b.tax_rate_percent ?? 18)}% GST (${formatCustomerInr(Number(b.tax_amount))})`
                              : ""}
                          </span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                          <strong className="text-navy">{formatCustomerInr(payable)}</strong>
                          <button
                            className="dash-action-btn"
                            onClick={() => handleOpenPaymentHistory(b)}
                            type="button"
                          >
                            Payment History
                          </button>
                        </div>
                      </div>
                    );
                  })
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

      {/* READ-ONLY MODAL: CUSTOMER PAYMENT HISTORY */}
      <AnimatePresence>
        {paymentHistoryBooking && (
          <motion.div
            animate="animate"
            className="modal-backdrop"
            exit="exit"
            initial="initial"
            onClick={handleClosePaymentHistory}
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
                <div>
                  <h3>Payment History · {paymentHistoryBooking.booking_reference}</h3>
                  <p className="text-muted" style={{ margin: "0.2rem 0 0", fontSize: "0.82rem" }}>
                    {paymentHistoryBooking.vehicle_name} · Read-only statement of payments recorded by the vehicle owner or concierge.
                  </p>
                </div>
                <button
                  aria-label="Close payment history"
                  className="modal-close-btn"
                  onClick={handleClosePaymentHistory}
                  type="button"
                >
                  ×
                </button>
              </div>

              {paymentHistoryLoading ? (
                <p className="text-muted" style={{ padding: "1.25rem 0" }}>
                  Loading payment summary and history…
                </p>
              ) : paymentHistoryError ? (
                <div style={{ padding: "0.75rem 0" }}>
                  <p className="doorstep-status doorstep-status--error" role="alert">
                    {paymentHistoryError}
                  </p>
                  <button
                    className="button button--outline button--sm"
                    onClick={() => loadBookingPaymentHistory(paymentHistoryBooking.booking_reference)}
                    style={{ marginTop: "0.75rem" }}
                    type="button"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <>
                  {(() => {
                    const payable = Number(
                      paymentHistorySummary?.total_rental_payable ??
                      paymentHistoryBooking.total_rental_payable ??
                      paymentHistoryBooking.estimated_rental ??
                      0
                    );
                    const totalPaid = Number(
                      paymentHistorySummary?.total_paid ?? paymentHistoryBooking.total_paid ?? 0
                    );
                    const totalRefunded = Number(
                      paymentHistorySummary?.total_refunded ?? paymentHistoryBooking.total_refunded ?? 0
                    );
                    const netPaid = Number(
                      paymentHistorySummary?.net_paid ?? Math.max(0, totalPaid - totalRefunded)
                    );
                    const balanceDue = Number(
                      paymentHistorySummary?.balance_due ?? Math.max(0, payable - totalPaid + totalRefunded)
                    );
                    const isCancelled =
                      (paymentHistorySummary?.booking_status || paymentHistoryBooking.status) === "cancelled";

                    return (
                      <div className="dash-stats-summary-box" style={{ marginBottom: "1rem" }}>
                        <div className="summary-col">
                          <span>Total Rental Payable</span>
                          <strong>{formatCustomerInr(payable)}</strong>
                        </div>
                        <div className="summary-col">
                          <span>Payments Recorded</span>
                          <strong>{formatCustomerInr(totalPaid)}</strong>
                        </div>
                        <div className="summary-col">
                          <span>Refunds Recorded</span>
                          <strong>{formatCustomerInr(totalRefunded)}</strong>
                        </div>
                        <div className="summary-col">
                          <span>Net Paid</span>
                          <strong>{formatCustomerInr(netPaid)}</strong>
                        </div>
                        <div className="summary-col">
                          <span>Outstanding Balance</span>
                          <strong>{isCancelled ? "—" : formatCustomerInr(balanceDue)}</strong>
                        </div>
                        <div className="summary-col">
                          <span>Payment Status</span>
                          <strong>
                            {formatPaymentStatusLabel(
                              paymentHistorySummary?.payment_status ?? paymentHistoryBooking.payment_status
                            )}
                          </strong>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="dash-table-wrap">
                    <table className="dash-table">
                      <thead>
                        <tr>
                          <th>Type</th>
                          <th>Amount</th>
                          <th>Method</th>
                          <th>Date</th>
                          <th>Reference</th>
                          <th>Recorded By</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paymentHistoryRecords.map((rec) => (
                          <tr key={rec.id}>
                            <td>
                              <span className="badge-tag">
                                {rec.entry_type === "refund" ? "Refund" : "Payment"}
                              </span>
                            </td>
                            <td><strong>{formatCustomerInr(rec.amount)}</strong></td>
                            <td>{formatPaymentMethodLabel(rec.payment_method)}</td>
                            <td>{String(rec.payment_date || "").slice(0, 10) || "—"}</td>
                            <td><code>{rec.reference_number || "—"}</code></td>
                            <td style={{ textTransform: "capitalize" }}>{rec.recorded_by_role || "—"}</td>
                          </tr>
                        ))}
                        {paymentHistoryRecords.length === 0 && (
                          <tr>
                            <td colSpan={6} className="text-muted">
                              No payment entries recorded yet. Payments are arranged directly with the vehicle owner or Drive Your Dreams concierge.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ marginTop: "1rem", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem" }}>
                    <button
                      className="dash-action-btn"
                      disabled={paymentHistoryLoading}
                      onClick={() => loadBookingPaymentHistory(paymentHistoryBooking.booking_reference)}
                      type="button"
                    >
                      Refresh History
                    </button>
                    <button
                      className="button button--outline button--sm"
                      onClick={handleClosePaymentHistory}
                      type="button"
                    >
                      Close
                    </button>
                  </div>
                </>
              )}
            </motion.div>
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
        color: "#29231E",
      },
      {
        label: "SUV",
        count: vehicles.filter((v) => v.bodyType === "SUV").length,
        color: "#78634D",
      },
      {
        label: "Sedan",
        count: vehicles.filter((v) => v.bodyType === "Sedan").length,
        color: "#D0B99B",
      },
      {
        label: "MUV",
        count: vehicles.filter((v) => v.bodyType === "MUV").length,
        color: "#5C4B3B",
      },
      {
        label: "Hatch",
        count: vehicles.filter((v) => v.bodyType === "Hatchback").length,
        color: "#B69C7B",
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
        color: "#29231E",
      },
      {
        label: "Published Catalog Coverage",
        detail: `${publishedCount} of ${vehicles.length} published (${publishedPct}%)`,
        pct: publishedPct,
        color: "#78634D",
      },
      {
        label: "Automatic Transmission Share",
        detail: `${automaticCount} of ${vehicles.length} cars (${autoPct}%) · ${totalBookings} bookings`,
        pct: autoPct,
        color: "#D0B99B",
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

type KycDocumentMeta = {
  id: string;
  document_type: string;
  mime_type: string;
  file_size_bytes: number;
  verification_source: string;
  uploaded_at: string;
};

type KycProfileData = {
  id: string;
  customer_type: "indian" | "international";
  status: "draft" | "pending_review" | "approved" | "rejected" | "reverification_required" | "expired";
  full_legal_name: string;
  date_of_birth: string;
  mobile_number: string;
  residential_address: string;
  nationality: string;
  identity_last4?: string | null;
  dl_number_last4?: string | null;
  dl_issuing_authority: string;
  dl_issue_date: string;
  dl_expiry_date: string;
  passport_number_last4?: string | null;
  passport_country: string;
  passport_expiry_date: string;
  idp_required: boolean;
  idp_number_last4?: string | null;
  idp_expiry_date: string;
  rejection_reason?: string | null;
  review_notes?: string | null;
  submitted_at?: string | null;
  reviewed_at?: string | null;
};

function formatKycStatusLabel(status: string, kycVerified: boolean): string {
  if (kycVerified || status === "approved") return "Verified";
  switch (status) {
    case "pending_review":
      return "Pending Admin Review";
    case "rejected":
      return "Rejected — Action Required";
    case "reverification_required":
      return "Re-verification Required";
    case "draft":
      return "Draft (Not Submitted)";
    case "expired":
      return "Expired";
    default:
      return "Not Submitted";
  }
}

function CustomerKycSection({
  bookingReference,
  defaultName,
  defaultPhone,
  kycVerified,
  onClearBookingRef,
  onStatusChange,
}: {
  bookingReference?: string;
  defaultName: string;
  defaultPhone: string;
  kycVerified: boolean;
  onClearBookingRef?: () => void;
  onStatusChange: (status: string, shouldRefreshSession?: boolean) => void;
}) {
  const [loading, setLoading] = useState(!IS_FRONTEND_PREVIEW_MODE);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profile, setProfile] = useState<KycProfileData | null>(null);
  const [documents, setDocuments] = useState<KycDocumentMeta[]>([]);
  const [customerType, setCustomerType] = useState<"indian" | "international">("indian");
  const [fullLegalName, setFullLegalName] = useState(defaultName);
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [mobileNumber, setMobileNumber] = useState(defaultPhone);
  const [residentialAddress, setResidentialAddress] = useState("");
  const [nationality, setNationality] = useState("India");
  const [identityNumber, setIdentityNumber] = useState("");
  const [dlNumber, setDlNumber] = useState("");
  const [dlAuthority, setDlAuthority] = useState("");
  const [dlIssueDate, setDlIssueDate] = useState("");
  const [dlExpiryDate, setDlExpiryDate] = useState("");
  const [passportNumber, setPassportNumber] = useState("");
  const [passportCountry, setPassportCountry] = useState("");
  const [passportExpiryDate, setPassportExpiryDate] = useState("");
  const [idpNumber, setIdpNumber] = useState("");
  const [idpExpiryDate, setIdpExpiryDate] = useState("");
  const [uploadingType, setUploadingType] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  // Keep latest callbacks/defaults in refs so initial load effect never loops on parent re-renders
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  const defaultsRef = useRef({ defaultName, defaultPhone, kycVerified });
  defaultsRef.current = { defaultName, defaultPhone, kycVerified };
  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const loadKyc = useCallback(async (options?: { silent?: boolean }) => {
    const silent = Boolean(options?.silent);
    if (IS_FRONTEND_PREVIEW_MODE) {
      setLoading(false);
      setLoadError(null);
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqSeq = ++requestSeqRef.current;

    if (!silent) {
      setLoading(true);
      setLoadError(null);
    }

    try {
      const res = await fetch("/api/kyc/me", {
        credentials: "include",
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null);
      if (reqSeq !== requestSeqRef.current) return;

      if (!res.ok) {
        const errMsg = data?.error || "Unable to load your KYC verification status. Please try again.";
        if (silent) {
          setNotice({ tone: "error", text: errMsg });
        } else {
          setLoadError(errMsg);
        }
        return;
      }

      const p: KycProfileData | null = data?.profile || null;
      setProfile(p);
      setDocuments(Array.isArray(data?.documents) ? data.documents : []);
      setLoadError(null);

      if (p) {
        setCustomerType(p.customer_type || "indian");
        setFullLegalName(p.full_legal_name || defaultsRef.current.defaultName);
        setDateOfBirth(p.date_of_birth || "");
        setMobileNumber(p.mobile_number || defaultsRef.current.defaultPhone);
        setResidentialAddress(p.residential_address || "");
        setNationality(p.nationality || (p.customer_type === "international" ? "" : "India"));
        setDlAuthority(p.dl_issuing_authority || "");
        setDlIssueDate(p.dl_issue_date || "");
        setDlExpiryDate(p.dl_expiry_date || "");
        setPassportCountry(p.passport_country || "");
        setPassportExpiryDate(p.passport_expiry_date || "");
        setIdpExpiryDate(p.idp_expiry_date || "");
        onStatusChangeRef.current(p.status, false);
      } else {
        onStatusChangeRef.current(defaultsRef.current.kycVerified ? "approved" : "not_submitted", false);
      }
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      if (reqSeq !== requestSeqRef.current) return;
      const errMsg = "Network error while loading KYC status. Please check your connection and try again.";
      if (silent) {
        setNotice({ tone: "error", text: errMsg });
      } else {
        setLoadError(errMsg);
      }
    } finally {
      if (reqSeq === requestSeqRef.current && !silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadKyc();
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [loadKyc]);

  const effectiveStatus = kycVerified ? "approved" : profile?.status || "not_submitted";
  const isLocked = effectiveStatus === "approved" || effectiveStatus === "pending_review";

  const latestDocByType = useMemo(() => {
    const map = new Map<string, KycDocumentMeta>();
    for (const doc of documents) {
      if (!map.has(doc.document_type)) map.set(doc.document_type, doc);
    }
    return map;
  }, [documents]);

  async function saveProfileDraft(): Promise<boolean> {
    if (IS_FRONTEND_PREVIEW_MODE) {
      setNotice({ tone: "error", text: "KYC submission is disabled in frontend preview mode." });
      return false;
    }
    const res = await fetch("/api/kyc/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        customer_type: customerType,
        full_legal_name: fullLegalName.trim(),
        date_of_birth: dateOfBirth || null,
        mobile_number: mobileNumber.trim(),
        residential_address: residentialAddress.trim(),
        nationality: nationality.trim() || (customerType === "indian" ? "India" : ""),
        identity_number: identityNumber.trim() || undefined,
        dl_number: dlNumber.trim() || undefined,
        dl_issuing_authority: dlAuthority.trim(),
        dl_issue_date: dlIssueDate || null,
        dl_expiry_date: dlExpiryDate || null,
        passport_number: passportNumber.trim() || undefined,
        passport_country: passportCountry.trim(),
        passport_expiry_date: passportExpiryDate || null,
        idp_required: customerType === "international",
        idp_number: idpNumber.trim() || undefined,
        idp_expiry_date: idpExpiryDate || null,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setNotice({ tone: "error", text: data?.error || "Could not save KYC profile." });
      return false;
    }
    setProfile(data.profile);
    setIdentityNumber("");
    setDlNumber("");
    setPassportNumber("");
    setIdpNumber("");
    onStatusChangeRef.current(data.profile?.status || "draft", true);
    return true;
  }

  async function handleSaveDraft() {
    if (isLocked || saving) return;
    setNotice(null);
    setSaving(true);
    try {
      const ok = await saveProfileDraft();
      if (ok) {
        setNotice({ tone: "success", text: "KYC draft saved securely." });
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDocumentUpload(e: ChangeEvent<HTMLInputElement>, documentType: string) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || isLocked) return;
    if (IS_FRONTEND_PREVIEW_MODE) {
      setNotice({ tone: "error", text: "Document upload is disabled in frontend preview mode." });
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setNotice({ tone: "error", text: "Document must be 3 MB or smaller." });
      return;
    }
    setNotice(null);
    setUploadingType(documentType);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(file);
      });
      const res = await fetch("/api/kyc/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ document_type: documentType, dataUrl }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setNotice({ tone: "error", text: data?.error || "Upload failed. Allowed: JPG, PNG, WEBP, or PDF up to 3 MB." });
        return;
      }
      setNotice({ tone: "success", text: "Document encrypted and uploaded to private storage." });
      await loadKyc({ silent: true });
    } catch {
      setNotice({ tone: "error", text: "Unable to upload document right now." });
    } finally {
      setUploadingType(null);
    }
  }

  async function handleSubmitKyc(e: FormEvent) {
    e.preventDefault();
    if (isLocked || submitting) return;
    setNotice(null);

    if (customerType === "indian") {
      if (!latestDocByType.has("indian_dl_front")) {
        setNotice({ tone: "error", text: "Please upload your Driving Licence (Front) before submitting." });
        return;
      }
      if (!latestDocByType.has("aadhaar_front")) {
        setNotice({ tone: "error", text: "Please upload your Aadhaar Card (Front) before submitting." });
        return;
      }
      if (!latestDocByType.has("pan_card")) {
        setNotice({ tone: "error", text: "Please upload your PAN Card before submitting." });
        return;
      }
    } else {
      if (!latestDocByType.has("passport_front")) {
        setNotice({ tone: "error", text: "International customers must upload their Passport (Bio Page / Front) before submitting." });
        return;
      }
      if (!latestDocByType.has("idp_document")) {
        setNotice({ tone: "error", text: "International customers must upload their International Driving Permit (IDP) before submitting." });
        return;
      }
    }

    setSubmitting(true);
    try {
      const saved = await saveProfileDraft();
      if (!saved) return;
      const res = await fetch("/api/kyc/submit", {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setNotice({ tone: "error", text: data?.error || "Unable to submit KYC for review." });
        return;
      }
      setProfile(data.profile);
      setNotice({ tone: "success", text: data.message || "KYC submitted for Admin verification." });
      onStatusChangeRef.current(data.profile?.status || "pending_review", true);
    } finally {
      setSubmitting(false);
    }
  }

  const docSlots =
    customerType === "indian"
      ? [
          { type: "indian_dl_front", title: "Driving Licence (Front) *", hint: "Required · JPG, PNG, WEBP, PDF ≤ 3 MB" },
          { type: "indian_dl_back", title: "Driving Licence (Back)", hint: "Optional · JPG, PNG, WEBP, PDF ≤ 3 MB" },
          { type: "aadhaar_front", title: "Aadhaar Card (Front) *", hint: "Required · Encrypted private storage" },
          { type: "aadhaar_back", title: "Aadhaar Card (Back)", hint: "Optional · Encrypted private storage" },
          { type: "pan_card", title: "PAN Card *", hint: "Required · Encrypted private storage" },
        ]
      : [
          { type: "passport_front", title: "Passport (Bio Page / Front) *", hint: "Required · JPG, PNG, WEBP, PDF ≤ 3 MB" },
          { type: "passport_back", title: "Passport (Address / Back)", hint: "Optional · JPG, PNG, WEBP, PDF ≤ 3 MB" },
          { type: "idp_document", title: "International Driving Permit (IDP) *", hint: "Required · JPG, PNG, WEBP, PDF ≤ 3 MB" },
          { type: "foreign_dl", title: "Foreign Driving Licence", hint: "Optional · JPG, PNG, WEBP, PDF ≤ 3 MB" },
        ];

  return (
    <div className="dash-card">
      <div className="dash-card-header">
        <div>
          <h3>Identity &amp; Driver Licence Verification</h3>
          <p className="text-muted">
            All documents are encrypted and stored in private storage with zero public URLs. Only authorized Drive Your Dreams administrators can review and approve KYC.
          </p>
        </div>
        <span className="dash-verified-badge">
          {effectiveStatus === "approved" ? <ShieldCheck size={16} /> : <AlertCircle size={16} />}{" "}
          {formatKycStatusLabel(effectiveStatus, kycVerified)}
        </span>
      </div>

      {bookingReference && (
        <div
          className="dash-note-box"
          style={{ marginTop: "0.75rem", justifyContent: "space-between", alignItems: "center" }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <ShieldCheck size={18} className="text-gold" />
            <p style={{ margin: 0 }}>
              Completing KYC for Booking <strong>{bookingReference}</strong>. Approved KYC is required before vehicle handover.
            </p>
          </div>
          {onClearBookingRef && (
            <button className="dash-action-btn" onClick={onClearBookingRef} type="button">
              Clear
            </button>
          )}
        </div>
      )}

      {profile?.rejection_reason && (effectiveStatus === "rejected" || effectiveStatus === "reverification_required") && (
        <div className="doorstep-status doorstep-status--error" role="alert" style={{ marginTop: "0.75rem" }}>
          <strong>Admin Review Note:</strong> {profile.rejection_reason}
        </div>
      )}

      {notice && (
        <div className={`doorstep-status doorstep-status--${notice.tone}`} role="status" style={{ marginTop: "0.75rem" }}>
          {notice.text}
        </div>
      )}

      {loading ? (
        <p className="text-muted" style={{ padding: "1.25rem 0" }}>
          Loading your KYC verification status…
        </p>
      ) : loadError ? (
        <div className="doorstep-status doorstep-status--error" role="alert" style={{ marginTop: "1rem" }}>
          <p style={{ margin: "0 0 0.75rem" }}>{loadError}</p>
          <button className="dash-action-btn" onClick={() => loadKyc()} type="button">
            Retry Loading KYC
          </button>
        </div>
      ) : (
        <form className="kyc-submit-form" onSubmit={handleSubmitKyc}>
          <div className="kyc-submit-type-bar" role="group" aria-label="Customer residency type">
            <button
              className={`kyc-submit-type-btn ${customerType === "indian" ? "is-active" : ""}`}
              disabled={isLocked}
              onClick={() => {
                setCustomerType("indian");
                if (!nationality) setNationality("India");
              }}
              type="button"
            >
              Indian Resident
            </button>
            <button
              className={`kyc-submit-type-btn ${customerType === "international" ? "is-active" : ""}`}
              disabled={isLocked}
              onClick={() => setCustomerType("international")}
              type="button"
            >
              International Customer
            </button>
          </div>

          <section className="kyc-submit-section">
            <h4>1. Personal &amp; Identity Details</h4>
            <div className="kyc-submit-grid">
              <div className="kyc-submit-field">
                <label className="kyc-submit-label" htmlFor="kyc-full-name">Full Legal Name *</label>
                <input
                  className="kyc-submit-input"
                  disabled={isLocked}
                  id="kyc-full-name"
                  onChange={(e) => setFullLegalName(e.target.value)}
                  required
                  type="text"
                  value={fullLegalName}
                />
              </div>

              <div className="kyc-submit-field">
                <label className="kyc-submit-label" htmlFor="kyc-dob">Date of Birth *</label>
                <input
                  className="kyc-submit-input"
                  disabled={isLocked}
                  id="kyc-dob"
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  required
                  type="date"
                  value={dateOfBirth}
                />
              </div>

              <div className="kyc-submit-field">
                <label className="kyc-submit-label" htmlFor="kyc-mobile">Mobile Number *</label>
                <input
                  className="kyc-submit-input"
                  disabled={isLocked}
                  id="kyc-mobile"
                  onChange={(e) => setMobileNumber(e.target.value)}
                  required
                  type="tel"
                  value={mobileNumber}
                />
              </div>

              <div className="kyc-submit-field">
                <label className="kyc-submit-label" htmlFor="kyc-nationality">Nationality</label>
                <input
                  className="kyc-submit-input"
                  disabled={isLocked}
                  id="kyc-nationality"
                  onChange={(e) => setNationality(e.target.value)}
                  type="text"
                  value={nationality}
                />
              </div>

              <div className="kyc-submit-field kyc-submit-field--full">
                <label className="kyc-submit-label" htmlFor="kyc-address">Residential Address *</label>
                <input
                  className="kyc-submit-input"
                  disabled={isLocked}
                  id="kyc-address"
                  onChange={(e) => setResidentialAddress(e.target.value)}
                  placeholder="House/Flat, Street, Locality, City, PIN"
                  required
                  type="text"
                  value={residentialAddress}
                />
              </div>
            </div>
          </section>

          <section className="kyc-submit-section">
            <h4>2. Driving Licence &amp; Government ID Metadata (Last 4 Stored Only)</h4>
            <div className="kyc-submit-grid">
              {customerType === "indian" ? (
                <>
                  <div className="kyc-submit-field">
                    <label className="kyc-submit-label" htmlFor="kyc-dl-num">
                      Driving Licence Number {profile?.dl_number_last4 ? `(Ending ••••${profile.dl_number_last4})` : ""}
                    </label>
                    <input
                      className="kyc-submit-input"
                      disabled={isLocked}
                      id="kyc-dl-num"
                      onChange={(e) => setDlNumber(e.target.value)}
                      placeholder="Only last 4 + secure hash stored"
                      type="text"
                      value={dlNumber}
                    />
                  </div>
                  <div className="kyc-submit-field">
                    <label className="kyc-submit-label" htmlFor="kyc-id-num">
                      Aadhaar / PAN Last 4 Digits {profile?.identity_last4 ? `(Ending ••••${profile.identity_last4})` : ""}
                    </label>
                    <input
                      className="kyc-submit-input"
                      disabled={isLocked}
                      id="kyc-id-num"
                      maxLength={16}
                      onChange={(e) => setIdentityNumber(e.target.value)}
                      placeholder="Enter last 4 digits only"
                      type="text"
                      value={identityNumber}
                    />
                  </div>
                  <div className="kyc-submit-field">
                    <label className="kyc-submit-label" htmlFor="kyc-dl-auth">DL Issuing Authority</label>
                    <input
                      className="kyc-submit-input"
                      disabled={isLocked}
                      id="kyc-dl-auth"
                      onChange={(e) => setDlAuthority(e.target.value)}
                      placeholder="e.g. RTO Lucknow (UP32)"
                      type="text"
                      value={dlAuthority}
                    />
                  </div>
                  <div className="kyc-submit-field">
                    <label className="kyc-submit-label" htmlFor="kyc-dl-exp">DL Expiry Date</label>
                    <input
                      className="kyc-submit-input"
                      disabled={isLocked}
                      id="kyc-dl-exp"
                      onChange={(e) => setDlExpiryDate(e.target.value)}
                      type="date"
                      value={dlExpiryDate}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="kyc-submit-field">
                    <label className="kyc-submit-label" htmlFor="kyc-pass-num">
                      Passport Last 4 {profile?.passport_number_last4 ? `(Ending ••••${profile.passport_number_last4})` : ""}
                    </label>
                    <input
                      className="kyc-submit-input"
                      disabled={isLocked}
                      id="kyc-pass-num"
                      onChange={(e) => setPassportNumber(e.target.value)}
                      placeholder="Last 4 characters stored only"
                      type="text"
                      value={passportNumber}
                    />
                  </div>
                  <div className="kyc-submit-field">
                    <label className="kyc-submit-label" htmlFor="kyc-pass-country">Passport Country</label>
                    <input
                      className="kyc-submit-input"
                      disabled={isLocked}
                      id="kyc-pass-country"
                      onChange={(e) => setPassportCountry(e.target.value)}
                      placeholder="e.g. United Kingdom"
                      type="text"
                      value={passportCountry}
                    />
                  </div>
                  <div className="kyc-submit-field">
                    <label className="kyc-submit-label" htmlFor="kyc-pass-exp">Passport Expiry Date</label>
                    <input
                      className="kyc-submit-input"
                      disabled={isLocked}
                      id="kyc-pass-exp"
                      onChange={(e) => setPassportExpiryDate(e.target.value)}
                      type="date"
                      value={passportExpiryDate}
                    />
                  </div>
                  <div className="kyc-submit-field">
                    <label className="kyc-submit-label" htmlFor="kyc-idp-exp">IDP / Foreign DL Expiry Date</label>
                    <input
                      className="kyc-submit-input"
                      disabled={isLocked}
                      id="kyc-idp-exp"
                      onChange={(e) => setIdpExpiryDate(e.target.value)}
                      type="date"
                      value={idpExpiryDate}
                    />
                  </div>
                </>
              )}
            </div>
          </section>

          <section className="kyc-submit-section">
            <h4>3. Encrypted Document Uploads (Private Storage Only)</h4>
            <div className="kyc-submit-docs-grid">
              {docSlots.map((slot) => {
                const uploaded = latestDocByType.get(slot.type);
                return (
                  <div className="kyc-doc-upload-card" key={slot.type}>
                    <div className="kyc-doc-upload-head">
                      <div>
                        <strong>{slot.title}</strong>
                        <small>{slot.hint}</small>
                      </div>
                      {!isLocked && (
                        <label className="kyc-doc-upload-btn">
                          <Upload size={14} />
                          <span>{uploadingType === slot.type ? "Uploading…" : uploaded ? "Replace" : "Upload"}</span>
                          <input
                            accept="image/jpeg,image/png,image/webp,application/pdf"
                            disabled={Boolean(uploadingType) || isLocked}
                            hidden
                            onChange={(e) => handleDocumentUpload(e, slot.type)}
                            type="file"
                          />
                        </label>
                      )}
                    </div>
                    {uploaded ? (
                      <div className="kyc-doc-uploaded-meta">
                        <CheckCircle2 size={14} />
                        <span>
                          Encrypted &amp; Uploaded ({Math.max(1, Math.round(uploaded.file_size_bytes / 1024))} KB ·{" "}
                          {String(uploaded.uploaded_at).slice(0, 10)})
                        </span>
                      </div>
                    ) : (
                      <small className="text-muted">Not uploaded yet</small>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {!isLocked && (
            <div className="kyc-submit-actions">
              <button
                className="button button--outline button--sm"
                disabled={saving || submitting || Boolean(uploadingType)}
                onClick={handleSaveDraft}
                type="button"
              >
                {saving ? "Saving…" : "Save Draft"}
              </button>
              <button
                className="button button--navy button--sm"
                disabled={submitting || saving || Boolean(uploadingType)}
                type="submit"
              >
                {submitting ? "Submitting…" : "Submit KYC for Admin Verification"}
              </button>
            </div>
          )}

          {effectiveStatus === "pending_review" && (
            <div className="dash-note-box">
              <AlertCircle size={18} className="text-gold" />
              <p>
                Your KYC documents have been submitted and are awaiting review by an authorized Drive Your Dreams administrator.
              </p>
            </div>
          )}

          {effectiveStatus === "approved" && (
            <div className="dash-note-box">
              <ShieldCheck size={18} className="text-green" />
              <p>
                Your KYC verification has been approved by the Drive Your Dreams admin desk.
              </p>
            </div>
          )}
        </form>
      )}
    </div>
  );
}


