import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { useAuth } from "./auth";
import {
  LayoutDashboard,
  Car,
  CalendarDays,
  CreditCard,
  FileCheck2,
  User,
  LogOut,
  Plus,
  Edit2,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Upload,
  Wallet,
  ExternalLink,
} from "lucide-react";
import {
  AnimatedCounter,
  LUXURY_EASE,
  TACTILE_TAP,
  modalBackdropVariants,
  modalPanelVariants,
  tabContentVariants,
} from "./motion";
import { PortalShell } from "./dashboards";

type VendorProfile = {
  id: string;
  customer_id: string | null;
  business_name: string;
  owner_name: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  operating_hub: string;
  status: "pending" | "approved" | "rejected" | "suspended";
  rejection_reason?: string | null;
  commission_rate_percent: number;
  bank_account_holder?: string | null;
  bank_account_number_last4?: string | null;
  bank_ifsc?: string | null;
  upi_id?: string | null;
  gst_number?: string | null;
  pan_number_last4?: string | null;
  created_at?: string;
};

type VendorVehicle = {
  id: string;
  slug: string;
  name: string;
  variant: string;
  year: number;
  category: string;
  body_type: string;
  fuel: string;
  transmission: string;
  seats: number;
  daily_price: number;
  km_per_day: number;
  extra_km_rate: number;
  deposit_note: string;
  engine: string;
  mileage: string;
  image_primary: string;
  image_rear?: string | null;
  image_side?: string | null;
  image_interior?: string | null;
  registration_number?: string | null;
  rc_document_url?: string | null;
  insurance_document_url?: string | null;
  permit_document_url?: string | null;
  is_available: boolean;
  is_published: boolean;
  approval_status: "pending" | "approved" | "rejected";
  approval_notes?: string | null;
  resubmission_count?: number;
  total_bookings?: number;
  gross_revenue?: number;
};

type CanonicalPaymentStatus = "pending" | "partially_paid" | "paid" | "refunded";

type VendorBooking = {
  id: string;
  booking_reference: string;
  guest_label: string;
  vehicle_name: string;
  vehicle_slug: string;
  registration_number: string;
  pickup_location: string;
  drop_location: string;
  pickup_date: string;
  return_date: string;
  pickup_time: string;
  return_time: string;
  rental_days: number;
  included_km: number;
  total_rental_payable: number | string;
  total_paid?: number | string | null;
  total_refunded?: number | string | null;
  net_paid?: number | string | null;
  balance_due?: number | string | null;
  platform_commission: number;
  vendor_net_amount: number | string;
  status: string;
  payment_status: CanonicalPaymentStatus | string;
  created_at: string;
};

type VendorPaymentSummary = {
  booking_id: string;
  booking_reference: string;
  booking_status: string;
  payment_status: CanonicalPaymentStatus | string;
  total_rental_payable: number | string;
  total_paid: number | string;
  total_refunded: number | string;
  net_paid: number | string;
  balance_due: number | string;
};

type VendorPaymentRecord = {
  id: string;
  booking_id: string;
  entry_type: "payment" | "refund";
  amount: number | string;
  payment_method: "cash" | "upi" | "bank_transfer" | "card_offline" | "other" | string;
  payment_date: string;
  reference_number?: string | null;
  notes?: string | null;
  recorded_by_role: "vendor" | "admin" | string;
  recorded_by_name?: string | null;
  created_at: string;
};

type VendorPayout = {
  id: string;
  amount: number;
  status: "pending" | "processing" | "paid" | "cancelled";
  payment_method: string;
  transaction_reference?: string | null;
  period_start?: string | null;
  period_end?: string | null;
  notes?: string | null;
  paid_at?: string | null;
  created_at: string;
};

type VendorEarnings = {
  commissionRatePercent: number;
  vendorSharePercent: number;
  grossRentalRevenue: number;
  totalPaymentsRecorded: number;
  totalRefundsRecorded: number;
  netPaymentsReceived: number;
  outstandingCustomerBalance: number;
  realizedRevenue: number;
  platformCommission: number;
  netVendorEarnings: number;
  realizedNetEarnings: number;
  totalPaidOut: number;
  pendingPayoutBalance: number;
  completedTrips: number;
  activeTrips: number;
  perVehicle: Array<{
    id: string;
    slug: string;
    name: string;
    registration_number: string;
    approval_status: string;
    is_published: boolean;
    trips: number;
    gross_revenue: number;
    net_payments_received?: number;
    net_earnings: number;
  }>;
  payouts: VendorPayout[];
};

const inr = (n: number | string | null | undefined) => {
  const num = Number(n ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(safe)}`;
};

function formatVendorPaymentStatus(status?: string | null): string {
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

function formatVendorPaymentMethod(method?: string | null): string {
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

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const fmtDate = (d?: string | null) => {
  if (!d) return "—";
  const parsed = new Date(d);
  if (Number.isNaN(parsed.getTime())) return String(d).slice(0, 10);
  return parsed.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

export function VendorDashboard({ onOpenLogin }: { onOpenLogin?: () => void }) {
  const { user, loading: authLoading, logout, refreshSession } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<
    "dashboard" | "vehicles" | "bookings" | "earnings" | "settlements" | "profile"
  >("dashboard");

  const [vendor, setVendor] = useState<VendorProfile | null>(null);
  const [vendorLoaded, setVendorLoaded] = useState(false);
  const [vehicles, setVehicles] = useState<VendorVehicle[]>([]);
  const [bookings, setBookings] = useState<VendorBooking[]>([]);
  const [earnings, setEarnings] = useState<VendorEarnings | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  // Filters
  const [bookingStatusFilter, setBookingStatusFilter] = useState("all");

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<VendorVehicle | null>(null);

  // Partner application form (when logged in without vendor profile)
  const [applyBusiness, setApplyBusiness] = useState("");
  const [applyOwner, setApplyOwner] = useState("");
  const [applyPhone, setApplyPhone] = useState("");
  const [applyCity, setApplyCity] = useState("Lucknow");
  const [applyHub, setApplyHub] = useState("Gomti Nagar, Lucknow");
  const [applying, setApplying] = useState(false);

  // Profile form state
  const [profileForm, setProfileForm] = useState({
    business_name: "",
    owner_name: "",
    phone: "",
    city: "",
    state: "",
    operating_hub: "",
    bank_account_holder: "",
    bank_account_number_last4: "",
    bank_ifsc: "",
    upi_id: "",
    gst_number: "",
    pan_number_last4: "",
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [paymentBooking, setPaymentBooking] = useState<VendorBooking | null>(null);

  const flash = useCallback((tone: "success" | "error", text: string) => {
    setNotice({ tone, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  }, []);

  const loadVendorData = useCallback(async () => {
    if (!user) return;
    setLoadingData(true);
    try {
      const meRes = await fetch("/api/vendor/me", { credentials: "include" });
      if (!meRes.ok) {
        setVendor(null);
        setVendorLoaded(true);
        return;
      }
      const meData = await meRes.json();
      const vProfile: VendorProfile | null = meData.vendor || null;
      setVendor(vProfile);
      setVendorLoaded(true);

      if (!vProfile) {
        setApplyOwner(user.fullName || "");
        setApplyPhone(user.phone || "");
        setApplyCity(user.city || "Lucknow");
        return;
      }

      setProfileForm({
        business_name: vProfile.business_name || "",
        owner_name: vProfile.owner_name || "",
        phone: vProfile.phone || "",
        city: vProfile.city || "Lucknow",
        state: vProfile.state || "Uttar Pradesh",
        operating_hub: vProfile.operating_hub || "Lucknow",
        bank_account_holder: vProfile.bank_account_holder || "",
        bank_account_number_last4: vProfile.bank_account_number_last4 || "",
        bank_ifsc: vProfile.bank_ifsc || "",
        upi_id: vProfile.upi_id || "",
        gst_number: vProfile.gst_number || "",
        pan_number_last4: vProfile.pan_number_last4 || "",
      });

      const [vehRes, bookRes, earnRes] = await Promise.all([
        fetch("/api/vendor/vehicles", { credentials: "include" }),
        fetch("/api/vendor/bookings", { credentials: "include" }),
        fetch("/api/vendor/earnings", { credentials: "include" }),
      ]);

      if (vehRes.ok) {
        const d = await vehRes.json();
        setVehicles(d.vehicles || []);
      }
      if (bookRes.ok) {
        const d = await bookRes.json();
        setBookings(d.bookings || []);
      }
      if (earnRes.ok) {
        const d = await earnRes.json();
        setEarnings(d);
      }
    } catch {
      flash("error", "Unable to connect to the vendor service. Please retry.");
    } finally {
      setLoadingData(false);
    }
  }, [user, flash]);

  useEffect(() => {
    if (!authLoading && user) {
      loadVendorData();
    } else if (!authLoading && !user) {
      setVendor(null);
      setVendorLoaded(true);
    }
  }, [authLoading, user, loadVendorData]);

  const filteredBookings = useMemo(() => {
    if (bookingStatusFilter === "all") return bookings;
    return bookings.filter((b) => b.status === bookingStatusFilter);
  }, [bookings, bookingStatusFilter]);

  const handleApplyVendor = async (e: FormEvent) => {
    e.preventDefault();
    setApplying(true);
    try {
      const res = await fetch("/api/vendor/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          business_name: applyBusiness.trim(),
          owner_name: applyOwner.trim(),
          phone: applyPhone.trim(),
          city: applyCity.trim() || "Lucknow",
          operating_hub: applyHub.trim() || "Lucknow",
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        flash("error", data?.error || "Could not submit partner application.");
        return;
      }
      flash("success", "Partner application submitted! An admin will review and approve your fleet account.");
      await loadVendorData();
    } finally {
      setApplying(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await fetch("/api/vendor/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(profileForm),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        flash("error", data?.error || "Unable to save partner profile.");
        return;
      }
      setVendor(data.vendor);
      flash("success", "Partner profile and payout details updated.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleToggleAvailability = async (car: VendorVehicle) => {
    const res = await fetch(`/api/vendor/vehicles/${car.slug}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ is_available: !car.is_available }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      flash("error", data?.error || "Unable to update vehicle availability.");
      return;
    }
    flash("success", `${car.name} marked ${!car.is_available ? "Available" : "Paused"}.`);
    await loadVendorData();
  };

  const handleSignOut = async () => {
    await logout();
    await refreshSession();
    navigate("/");
  };

  // Auth loading state
  if (authLoading || (user && !vendorLoaded)) {
    return (
      <div className="dash-auth-gate">
        <div className="dash-auth-gate-card">
          <span className="dash-eyebrow">DRIVE YOUR DREAMS · VENDOR PORTAL</span>
          <h1>Loading Partner Portal…</h1>
          <p className="text-muted">Verifying your authenticated vendor session.</p>
        </div>
      </div>
    );
  }

  // Unauthenticated gate
  if (!user) {
    return (
      <div className="dash-auth-gate">
        <div className="dash-auth-gate-card">
          <div className="dash-auth-gate-icon">
            <ShieldCheck size={28} />
          </div>
          <span className="dash-eyebrow">DRIVE YOUR DREAMS · PARTNER FLEET PORTAL</span>
          <h1>Vendor Sign-In Required</h1>
          <p className="text-muted">
            Sign in with your Drive Your Dreams account to attach vehicles, track admin approvals, view bookings for
            your fleet, and monitor payouts.
          </p>
          <div className="dash-auth-gate-actions">
            {onOpenLogin && (
              <button className="button button--navy" onClick={onOpenLogin} type="button">
                Sign In / Register
              </button>
            )}
            <Link className="button button--outline" to="/">
              Return to Website
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Authenticated customer who has not yet applied as a Vendor Partner
  if (!vendor) {
    return (
      <div className="dash-auth-gate vendor-apply-gate">
        <div className="dash-auth-gate-card vendor-apply-card">
          <div className="vendor-apply-header">
            <span className="dash-eyebrow vendor-apply-eyebrow">DRIVE YOUR DREAMS · ATTACH YOUR VEHICLE</span>
            <h1 className="vendor-apply-title">Become a Verified Fleet Partner</h1>
            <p className="vendor-apply-subtitle">
              Submit your fleet details below. Once approved by the Drive Your Dreams admin desk, you can list your
              vehicles, upload RC/insurance documents, and earn transparent revenue share on every completed trip.
            </p>
            <div className="vendor-apply-account-meta">
              <span>
                Signed in as <strong>{user.email}</strong> ({user.role})
              </span>
            </div>
          </div>

          {notice && (
            <div
              className={`doorstep-status doorstep-status--${notice.tone} vendor-apply-notice`}
              role="status"
            >
              {notice.text}
            </div>
          )}

          <form className="vendor-apply-form" onSubmit={handleApplyVendor}>
            <div className="vendor-apply-grid">
              <div className="vendor-apply-field">
                <label className="vendor-apply-label" htmlFor="vendor-apply-business">
                  Business / Fleet Name <span aria-hidden="true" className="vendor-apply-required">*</span>
                </label>
                <input
                  className="vendor-apply-input"
                  disabled={applying}
                  id="vendor-apply-business"
                  onChange={(e) => setApplyBusiness(e.target.value)}
                  placeholder="e.g. Awadh Prestige Motors"
                  required
                  type="text"
                  value={applyBusiness}
                />
              </div>

              <div className="vendor-apply-field">
                <label className="vendor-apply-label" htmlFor="vendor-apply-owner">
                  Owner Full Name <span aria-hidden="true" className="vendor-apply-required">*</span>
                </label>
                <input
                  className="vendor-apply-input"
                  disabled={applying}
                  id="vendor-apply-owner"
                  onChange={(e) => setApplyOwner(e.target.value)}
                  placeholder="Your full name"
                  required
                  type="text"
                  value={applyOwner}
                />
              </div>

              <div className="vendor-apply-field">
                <label className="vendor-apply-label" htmlFor="vendor-apply-phone">
                  Mobile Number <span aria-hidden="true" className="vendor-apply-required">*</span>
                </label>
                <input
                  className="vendor-apply-input"
                  disabled={applying}
                  id="vendor-apply-phone"
                  onChange={(e) => setApplyPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  required
                  type="tel"
                  value={applyPhone}
                />
              </div>

              <div className="vendor-apply-field">
                <label className="vendor-apply-label" htmlFor="vendor-apply-city">
                  City
                </label>
                <input
                  className="vendor-apply-input"
                  disabled={applying}
                  id="vendor-apply-city"
                  onChange={(e) => setApplyCity(e.target.value)}
                  placeholder="Lucknow"
                  type="text"
                  value={applyCity}
                />
              </div>

              <div className="vendor-apply-field vendor-apply-field--full">
                <label className="vendor-apply-label" htmlFor="vendor-apply-hub">
                  Operating Hub / Area
                </label>
                <input
                  className="vendor-apply-input"
                  disabled={applying}
                  id="vendor-apply-hub"
                  onChange={(e) => setApplyHub(e.target.value)}
                  placeholder="e.g. Gomti Nagar & Amausi Airport"
                  type="text"
                  value={applyHub}
                />
              </div>
            </div>

            <div className="vendor-apply-actions">
              <button
                className="button button--navy vendor-apply-submit"
                disabled={applying}
                type="submit"
              >
                {applying ? "Submitting Application…" : "Submit Partner Application"}
              </button>
              <div className="vendor-apply-nav-row">
                <Link className="button button--outline vendor-apply-nav-btn" to="/dashboard">
                  Customer Dashboard
                </Link>
                <Link className="button button--outline vendor-apply-nav-btn" to="/">
                  Website
                </Link>
              </div>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const isApproved = vendor.status === "approved";
  const initials = vendor.business_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("") || "VN";

  const pendingVehiclesCount = vehicles.filter((v) => v.approval_status === "pending").length;
  const liveVehiclesCount = vehicles.filter((v) => v.approval_status === "approved" && v.is_published).length;
  const maxEarned = Math.max(1, ...(earnings?.perVehicle || []).map((v) => v.net_earnings));

  return (
    <PortalShell
      activeTab={activeTab}
      avatarClassName="bg-navy text-gold"
      avatarText={initials}
      navItems={[
        { id: "dashboard", label: "Overview", icon: <LayoutDashboard size={18} /> },
        { id: "vehicles", label: `My Vehicles (${vehicles.length})`, icon: <Car size={18} /> },
        { id: "bookings", label: `Bookings (${bookings.length})`, icon: <CalendarDays size={18} /> },
        { id: "earnings", label: "Earnings & Share", icon: <CreditCard size={18} /> },
        { id: "settlements", label: "Payout History", icon: <FileCheck2 size={18} /> },
        { id: "profile", label: "Partner Profile", icon: <User size={18} /> },
      ]}
      onSelectTab={(id) => setActiveTab(id as typeof activeTab)}
      pillLayoutId="vendor-sidebar-pill"
      portalSubtitle="Vendor Fleet Portal"
      sidebarFooter={
        <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
          <Link to="/" className="dash-logout-btn">
            <ExternalLink size={15} /> <span>Exit to Website</span>
          </Link>
          <button className="dash-logout-btn" onClick={handleSignOut} type="button">
            <LogOut size={15} /> <span>Sign Out</span>
          </button>
        </div>
      }
      userBadge={
        <span className={`status-badge status-${vendor.status}`} style={{ fontSize: "0.7rem" }}>
          {vendor.status === "approved" ? "Verified Partner" : vendor.status}
        </span>
      }
      userCardClassName="vendor-user"
      userTitle={vendor.business_name}
    >
      <header className="dash-topbar">
        <div>
          <span className="dash-eyebrow">PARTNER FLEET PORTAL · {vendor.city.toUpperCase()}</span>
          <h1 className="dash-title">
            {activeTab === "dashboard" && `${vendor.business_name} Overview`}
            {activeTab === "vehicles" && "My Submitted & Live Vehicles"}
            {activeTab === "bookings" && "Bookings for My Vehicles"}
            {activeTab === "earnings" && "Revenue Share & Earnings"}
            {activeTab === "settlements" && "Payout & Settlement History"}
            {activeTab === "profile" && "Partner Profile & Payout Details"}
          </h1>
        </div>
        <div className="dash-top-actions">
          {isApproved && (
            <motion.button
              className="button button--gold button--sm"
              onClick={() => setShowAddModal(true)}
              type="button"
              whileHover={{ y: -1 }}
              whileTap={TACTILE_TAP}
            >
              <Plus size={15} /> Submit Vehicle
            </motion.button>
          )}
          <a
            className="button button--navy button--sm"
            href="https://wa.me/916390000439?text=Hello%20DRIVE%20YOUR%20DREAMS%2C%20vendor%20partner%20support."
            rel="noreferrer"
            target="_blank"
          >
            Partner Support
          </a>
        </div>
      </header>

      {/* Account status banner for pending / rejected / suspended vendors */}
      {!isApproved && (
        <div
          className={`vendor-status-banner vendor-status-banner--${vendor.status}`}
          role="status"
        >
          <AlertCircle size={18} />
          <div>
            <strong>
              {vendor.status === "pending" && "Application Pending Admin Approval"}
              {vendor.status === "rejected" && "Partner Application Not Approved"}
              {vendor.status === "suspended" && "Partner Account Suspended"}
            </strong>
            <p>
              {vendor.status === "pending" &&
                "Our Lucknow operations team is reviewing your partner application. Once approved, you can submit vehicles for catalog listing."}
              {vendor.status === "rejected" &&
                (vendor.rejection_reason || "Please contact Drive Your Dreams support for feedback on your application.")}
              {vendor.status === "suspended" &&
                (vendor.rejection_reason ||
                  "Your vehicles have been unpublished from the public catalog. Contact support for resolution.")}
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div
          className={`doorstep-status doorstep-status--${notice.tone}`}
          role={notice.tone === "error" ? "alert" : "status"}
          style={{ marginBottom: "1rem" }}
        >
          {notice.text}
        </div>
      )}

      <AnimatePresence initial={false} mode="wait">
        {/* TAB 1: OVERVIEW */}
        {activeTab === "dashboard" && (
          <motion.div
            animate="animate"
            className="dash-view-content"
            exit="exit"
            initial="initial"
            key="vendor-overview"
            variants={tabContentVariants}
          >
            <div className="dash-metrics-grid">
              <div className="dash-metric-card">
                <div className="dash-metric-icon bg-navy-light">
                  <Car size={22} className="text-navy" />
                </div>
                <div>
                  <span className="dash-metric-label">My Vehicles</span>
                  <strong className="dash-metric-val">
                    <AnimatedCounter immediate suffix=" Cars" value={vehicles.length} />
                  </strong>
                  <span className="dash-metric-hint text-muted">
                    {liveVehiclesCount} live · {pendingVehiclesCount} pending
                  </span>
                </div>
              </div>

              <div className="dash-metric-card">
                <div className="dash-metric-icon bg-gold-light">
                  <CalendarDays size={22} className="text-gold" />
                </div>
                <div>
                  <span className="dash-metric-label">Total Trips</span>
                  <strong className="dash-metric-val">
                    <AnimatedCounter immediate value={bookings.filter((b) => b.status !== "cancelled").length} />
                  </strong>
                  <span className="dash-metric-hint text-muted">
                    {earnings?.completedTrips || 0} completed · {earnings?.activeTrips || 0} active
                  </span>
                </div>
              </div>

              <div className="dash-metric-card">
                <div className="dash-metric-icon bg-burgundy-light">
                  <CreditCard size={22} className="text-burgundy" />
                </div>
                <div>
                  <span className="dash-metric-label">Net Vendor Earnings</span>
                  <strong className="dash-metric-val">
                    <AnimatedCounter formatIndian immediate prefix="₹" value={earnings?.netVendorEarnings || 0} />
                  </strong>
                  <span className="dash-metric-hint text-gold">
                    {earnings?.vendorSharePercent ?? 80}% partner share ({earnings?.commissionRatePercent ?? 20}% platform fee)
                  </span>
                </div>
              </div>

              <div className="dash-metric-card">
                <div className="dash-metric-icon bg-green-light">
                  <Wallet size={22} className="text-green" />
                </div>
                <div>
                  <span className="dash-metric-label">Pending Payout Balance</span>
                  <strong className="dash-metric-val text-success">
                    <AnimatedCounter formatIndian immediate prefix="₹" value={earnings?.pendingPayoutBalance || 0} />
                  </strong>
                  <span className="dash-metric-hint text-muted">
                    Paid out: {inr(earnings?.totalPaidOut || 0)}
                  </span>
                </div>
              </div>
            </div>

            <div className="dash-card">
              <div className="dash-card-header">
                <div>
                  <h3>Fleet Performance Summary</h3>
                  <p className="text-muted">Live breakdown across your submitted vehicles</p>
                </div>
                {isApproved && (
                  <button className="dash-action-btn" onClick={() => setShowAddModal(true)} type="button">
                    <Plus size={14} /> Submit Vehicle
                  </button>
                )}
              </div>
              {loadingData && vehicles.length === 0 ? (
                <p className="text-muted">Loading fleet data…</p>
              ) : (earnings?.perVehicle || []).length === 0 ? (
                <p className="text-muted">
                  No vehicles submitted yet. {isApproved ? 'Click "Submit Vehicle" to attach your first car.' : "Once your partner account is approved, you can submit vehicles here."}
                </p>
              ) : (
                <div className="dash-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Vehicle</th>
                        <th>Reg. No.</th>
                        <th>Approval</th>
                        <th>Trips</th>
                        <th>Net Earnings</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(earnings?.perVehicle || []).map((car, idx) => {
                        const sharePct = car.net_earnings > 0 ? Math.max(8, Math.round((car.net_earnings / maxEarned) * 100)) : 0;
                        return (
                          <tr key={car.id}>
                            <td><strong>{car.name}</strong></td>
                            <td><code>{car.registration_number}</code></td>
                            <td>
                              <span className={`status-badge status-${car.approval_status}`}>
                                {car.approval_status === "approved" && car.is_published ? "Live" : car.approval_status}
                              </span>
                            </td>
                            <td>{car.trips}</td>
                            <td>
                              <strong>{inr(car.net_earnings)}</strong>
                              {sharePct > 0 && (
                                <div className="vendor-share-bar-track">
                                  <motion.div
                                    animate={{ scaleX: 1 }}
                                    className="vendor-share-bar-fill"
                                    initial={{ scaleX: 0 }}
                                    style={{ width: `${sharePct}%`, originX: 0 }}
                                    transition={{ duration: 0.55, delay: 0.06 * idx, ease: LUXURY_EASE }}
                                  />
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </motion.div>
        )}

        {/* TAB 2: MY VEHICLES */}
        {activeTab === "vehicles" && (
          <motion.div
            animate="animate"
            className="dash-view-content"
            exit="exit"
            initial="initial"
            key="vendor-vehicles"
            variants={tabContentVariants}
          >
            <div className="dash-card">
              <div className="dash-card-header">
                <div>
                  <h3>Attached Vehicles ({vehicles.length})</h3>
                  <p className="text-muted">
                    New submissions and edits to specifications/pricing require Admin approval before appearing in the public catalog.
                  </p>
                </div>
                {isApproved && (
                  <button className="button button--navy button--sm" onClick={() => setShowAddModal(true)} type="button">
                    <Plus size={15} /> Submit Vehicle
                  </button>
                )}
              </div>
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Vehicle</th>
                      <th>Reg. No.</th>
                      <th>Daily Rate</th>
                      <th>Approval Status</th>
                      <th>Availability</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vehicles.map((car) => (
                      <tr key={car.id}>
                        <td>
                          <strong>{car.name}</strong>
                          <br />
                          <small className="text-muted">
                            {car.variant} · {car.year} · {car.fuel} · {car.transmission}
                          </small>
                          {car.approval_notes && (
                            <div className="text-muted" style={{ fontSize: "0.78rem", marginTop: "0.2rem" }}>
                              Admin note: <em>{car.approval_notes}</em>
                            </div>
                          )}
                        </td>
                        <td><code>{car.registration_number || "—"}</code></td>
                        <td>
                          <strong>{inr(car.daily_price)}/day</strong>
                          <br />
                          <small className="text-muted">{car.km_per_day} km/day</small>
                        </td>
                        <td>
                          <span className={`status-badge status-${car.approval_status}`}>
                            {car.approval_status === "approved"
                              ? car.is_published
                                ? "Approved & Live"
                                : "Approved (Hidden)"
                              : car.approval_status}
                          </span>
                        </td>
                        <td>
                          {isApproved ? (
                            <button
                              className={`status-toggle-btn ${car.is_available ? "is-active" : "is-inactive"}`}
                              onClick={() => handleToggleAvailability(car)}
                              type="button"
                            >
                              {car.is_available ? "Available" : "Paused"}
                            </button>
                          ) : (
                            <span className="text-muted">{car.is_available ? "Available" : "Paused"}</span>
                          )}
                        </td>
                        <td>
                          {isApproved && (
                            <button
                              className="dash-action-btn"
                              onClick={() => setEditingVehicle(car)}
                              type="button"
                            >
                              <Edit2 size={13} /> {car.approval_status === "rejected" ? "Edit & Resubmit" : "Edit"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {vehicles.length === 0 && (
                      <tr>
                        <td colSpan={6} className="text-muted">
                          You have not submitted any vehicles yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* TAB 3: BOOKINGS (READ-ONLY, PII-MINIMIZED) */}
        {activeTab === "bookings" && (
          <motion.div
            animate="animate"
            className="dash-view-content"
            exit="exit"
            initial="initial"
            key="vendor-bookings"
            variants={tabContentVariants}
          >
            <div className="dash-card">
              <div className="dash-card-header">
                <div>
                  <h3>Bookings for My Vehicles ({filteredBookings.length})</h3>
                  <p className="text-muted">
                    Read-only trip schedule for your attached cars. Guest contact details are protected and handled by the Drive Your Dreams concierge desk.
                  </p>
                </div>
                <select
                  aria-label="Filter bookings by status"
                  className="admin-filter-select"
                  onChange={(e) => setBookingStatusFilter(e.target.value)}
                  value={bookingStatusFilter}
                >
                  <option value="all">All Statuses</option>
                  <option value="enquiry">Enquiry</option>
                  <option value="pending">Pending</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="active">Active</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Ref</th>
                      <th>Vehicle</th>
                      <th>Guest</th>
                      <th>Trip Window</th>
                      <th>Hub / Route</th>
                      <th>Status</th>
                      <th>Payment Status</th>
                      <th>Received / Balance</th>
                      <th>Your Share</th>
                      <th>Payments</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBookings.map((b) => {
                      const payable = Number(b.total_rental_payable ?? 0);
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
                        <tr key={b.id}>
                          <td><code>{b.booking_reference}</code></td>
                          <td>
                            <strong>{b.vehicle_name}</strong>
                            <br />
                            <small className="text-muted">{b.registration_number}</small>
                          </td>
                          <td>{b.guest_label}</td>
                          <td>
                            {fmtDate(b.pickup_date)} → {fmtDate(b.return_date)}
                            <br />
                            <small className="text-muted">{b.rental_days} day(s) · {b.pickup_time}</small>
                          </td>
                          <td>
                            <small>
                              {b.pickup_location}
                              {b.drop_location && b.drop_location !== "Same as Pickup Location"
                                ? ` → ${b.drop_location}`
                                : ""}
                            </small>
                          </td>
                          <td>
                            <span className={`status-badge status-${b.status}`}>{b.status}</span>
                          </td>
                          <td>
                            <span className="badge-tag">{formatVendorPaymentStatus(b.payment_status)}</span>
                          </td>
                          <td>
                            <strong>{inr(netPaid)}</strong>
                            <br />
                            <small className="text-muted">
                              Due: {isCancelled ? "—" : inr(balanceDue)}
                            </small>
                          </td>
                          <td>
                            <strong>{inr(b.vendor_net_amount)}</strong>
                            <br />
                            <small className="text-muted">Gross: {inr(payable)}</small>
                          </td>
                          <td>
                            <button
                              className="dash-action-btn"
                              onClick={() => setPaymentBooking(b)}
                              type="button"
                            >
                              Manage Payments
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredBookings.length === 0 && (
                      <tr>
                        <td colSpan={10} className="text-muted">
                          No bookings found for your vehicles yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* TAB 4: EARNINGS & REVENUE SHARE */}
        {activeTab === "earnings" && (
          <motion.div
            animate="animate"
            className="dash-view-content"
            exit="exit"
            initial="initial"
            key="vendor-earnings"
            variants={tabContentVariants}
          >
            <div className="dash-card">
              <div className="dash-card-header">
                <div>
                  <h3>Customer Payment Ledger (Direct to Owner)</h3>
                  <p className="text-muted">
                    Amounts recorded as received directly from customers outside this website. The website does not collect or process customer payments.
                  </p>
                </div>
              </div>
              <div className="dash-stats-summary-box">
                <div className="summary-col">
                  <span>Gross Rental Booking Value</span>
                  <strong>{inr(earnings?.grossRentalRevenue ?? 0)}</strong>
                </div>
                <div className="summary-col">
                  <span>Payments Recorded from Customers</span>
                  <strong>{inr(earnings?.totalPaymentsRecorded ?? 0)}</strong>
                </div>
                <div className="summary-col">
                  <span>Refunds Recorded</span>
                  <strong>{inr(earnings?.totalRefundsRecorded ?? 0)}</strong>
                </div>
                <div className="summary-col">
                  <span>Net Payments After Refunds</span>
                  <strong className="text-success">{inr(earnings?.netPaymentsReceived ?? 0)}</strong>
                </div>
                <div className="summary-col">
                  <span>Outstanding Customer Balance</span>
                  <strong>{inr(earnings?.outstandingCustomerBalance ?? 0)}</strong>
                </div>
              </div>
            </div>

            <div className="dash-card" style={{ marginTop: "1.25rem" }}>
              <div className="dash-card-header">
                <div>
                  <h3>Commission &amp; Platform Payout Summary (Separate)</h3>
                  <p className="text-muted">
                    Partner Share: {earnings?.vendorSharePercent ?? 80}% · Platform Commission:{" "}
                    {earnings?.commissionRatePercent ?? 20}% · Tracked separately from customer payment records.
                  </p>
                </div>
              </div>
              <div className="dash-stats-summary-box">
                <div className="summary-col">
                  <span>Platform Commission ({earnings?.commissionRatePercent ?? 20}%)</span>
                  <strong>{inr(earnings?.platformCommission ?? 0)}</strong>
                </div>
                <div className="summary-col">
                  <span>Net Vendor Earnings</span>
                  <strong>{inr(earnings?.netVendorEarnings ?? 0)}</strong>
                </div>
                <div className="summary-col">
                  <span>Total Vendor Payouts Settled</span>
                  <strong>{inr(earnings?.totalPaidOut ?? 0)}</strong>
                </div>
                <div className="summary-col">
                  <span>Pending Vendor Payout Balance</span>
                  <strong className="text-success">{inr(earnings?.pendingPayoutBalance ?? 0)}</strong>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* TAB 5: PAYOUT / SETTLEMENT HISTORY */}
        {activeTab === "settlements" && (
          <motion.div
            animate="animate"
            className="dash-view-content"
            exit="exit"
            initial="initial"
            key="vendor-settlements"
            variants={tabContentVariants}
          >
            <div className="dash-card">
              <div className="dash-card-header">
                <div>
                  <h3>Payout &amp; Settlement History</h3>
                  <p className="text-muted">Verified settlements processed by Drive Your Dreams Finance</p>
                </div>
              </div>
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Period</th>
                      <th>Method</th>
                      <th>Reference</th>
                      <th>Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(earnings?.payouts || []).map((p) => (
                      <tr key={p.id}>
                        <td>{fmtDate(p.paid_at || p.created_at)}</td>
                        <td>
                          {p.period_start || p.period_end
                            ? `${fmtDate(p.period_start)} – ${fmtDate(p.period_end)}`
                            : "—"}
                        </td>
                        <td style={{ textTransform: "uppercase" }}>{p.payment_method.replace(/_/g, " ")}</td>
                        <td><code>{p.transaction_reference || "—"}</code></td>
                        <td><strong>{inr(p.amount)}</strong></td>
                        <td>
                          <span className={`status-badge status-${p.status === "paid" ? "completed" : p.status}`}>
                            {p.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {(earnings?.payouts || []).length === 0 && (
                      <tr>
                        <td colSpan={6} className="text-muted">
                          No settlements recorded yet. Completed trip earnings will appear here once disbursed.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* TAB 6: PARTNER PROFILE */}
        {activeTab === "profile" && (
          <motion.div
            animate="animate"
            className="dash-view-content"
            exit="exit"
            initial="initial"
            key="vendor-profile"
            variants={tabContentVariants}
          >
            <div className="dash-card">
              <div className="dash-card-header">
                <div>
                  <h3>Partner Business &amp; Payout Profile</h3>
                  <p className="text-muted">
                    Keep your business contact and bank/UPI reference updated for timely settlements.
                  </p>
                </div>
                <span className="dash-verified-badge">
                  <CheckCircle2 size={14} /> {vendor.status}
                </span>
              </div>
              <form className="dash-form" onSubmit={handleSaveProfile}>
                <div className="dash-form-row">
                  <label>
                    <span>Business / Fleet Name</span>
                    <input
                      onChange={(e) => setProfileForm({ ...profileForm, business_name: e.target.value })}
                      required
                      value={profileForm.business_name}
                    />
                  </label>
                  <label>
                    <span>Owner Name</span>
                    <input
                      onChange={(e) => setProfileForm({ ...profileForm, owner_name: e.target.value })}
                      required
                      value={profileForm.owner_name}
                    />
                  </label>
                </div>
                <div className="dash-form-row">
                  <label>
                    <span>Registered Email</span>
                    <input disabled readOnly value={vendor.email} />
                  </label>
                  <label>
                    <span>Mobile Phone</span>
                    <input
                      onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                      required
                      value={profileForm.phone}
                    />
                  </label>
                </div>
                <div className="dash-form-row">
                  <label>
                    <span>City</span>
                    <input
                      onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })}
                      value={profileForm.city}
                    />
                  </label>
                  <label>
                    <span>Operating Hub</span>
                    <input
                      onChange={(e) => setProfileForm({ ...profileForm, operating_hub: e.target.value })}
                      value={profileForm.operating_hub}
                    />
                  </label>
                </div>
                <div className="dash-form-row">
                  <label>
                    <span>Bank Account Holder</span>
                    <input
                      onChange={(e) => setProfileForm({ ...profileForm, bank_account_holder: e.target.value })}
                      placeholder="Account holder name"
                      value={profileForm.bank_account_holder}
                    />
                  </label>
                  <label>
                    <span>Account Last 4 Digits</span>
                    <input
                      maxLength={4}
                      onChange={(e) => setProfileForm({ ...profileForm, bank_account_number_last4: e.target.value.replace(/\D/g, "") })}
                      placeholder="e.g. 4821"
                      value={profileForm.bank_account_number_last4}
                    />
                  </label>
                </div>
                <div className="dash-form-row">
                  <label>
                    <span>Bank IFSC Code</span>
                    <input
                      onChange={(e) => setProfileForm({ ...profileForm, bank_ifsc: e.target.value.toUpperCase() })}
                      placeholder="e.g. HDFC0001234"
                      value={profileForm.bank_ifsc}
                    />
                  </label>
                  <label>
                    <span>UPI ID (Optional)</span>
                    <input
                      onChange={(e) => setProfileForm({ ...profileForm, upi_id: e.target.value })}
                      placeholder="fleet@upi"
                      value={profileForm.upi_id}
                    />
                  </label>
                </div>
                <div className="dash-form-row">
                  <label>
                    <span>GST Number (Optional)</span>
                    <input
                      onChange={(e) => setProfileForm({ ...profileForm, gst_number: e.target.value.toUpperCase() })}
                      placeholder="09XXXXX1234X1Z5"
                      value={profileForm.gst_number}
                    />
                  </label>
                  <label>
                    <span>PAN Last 4 Characters (Optional)</span>
                    <input
                      maxLength={4}
                      onChange={(e) => setProfileForm({ ...profileForm, pan_number_last4: e.target.value.toUpperCase() })}
                      placeholder="e.g. 123F"
                      value={profileForm.pan_number_last4}
                    />
                  </label>
                </div>
                <button className="button button--navy" disabled={savingProfile} type="submit">
                  {savingProfile ? "Saving…" : "Save Partner Profile"}
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* SUBMIT / EDIT VEHICLE MODAL */}
      <AnimatePresence>
        {(showAddModal || editingVehicle) && (
          <VendorVehicleModal
            existing={editingVehicle}
            onClose={() => {
              setShowAddModal(false);
              setEditingVehicle(null);
            }}
            onSaved={async (msg) => {
              setShowAddModal(false);
              setEditingVehicle(null);
              flash("success", msg);
              await loadVendorData();
            }}
          />
        )}
      </AnimatePresence>
      {/* VENDOR MANUAL PAYMENT LEDGER MODAL */}
      <AnimatePresence>
        {paymentBooking && (
          <VendorPaymentLedgerModal
            booking={paymentBooking}
            canRecord={vendor?.status === "approved"}
            onClose={() => setPaymentBooking(null)}
            onRecorded={async (msg) => {
              flash("success", msg);
              await loadVendorData();
            }}
          />
        )}
      </AnimatePresence>
    </PortalShell>
  );
}

function VendorVehicleModal({
  existing,
  onClose,
  onSaved,
}: {
  existing: VendorVehicle | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [name, setName] = useState(existing?.name || "");
  const [variant, setVariant] = useState(existing?.variant || "");
  const [year, setYear] = useState(String(existing?.year || new Date().getFullYear()));
  const [registrationNumber, setRegistrationNumber] = useState(existing?.registration_number || "");
  const [category, setCategory] = useState(existing?.category || "SUV & Family");
  const [bodyType, setBodyType] = useState(existing?.body_type || "SUV");
  const [fuel, setFuel] = useState(existing?.fuel || "Diesel");
  const [transmission, setTransmission] = useState(existing?.transmission || "Automatic");
  const [seats, setSeats] = useState(String(existing?.seats || 5));
  const [dailyPrice, setDailyPrice] = useState(String(existing?.daily_price || 4500));
  const [kmPerDay, setKmPerDay] = useState(String(existing?.km_per_day || 220));
  const [extraKmRate, setExtraKmRate] = useState(String(existing?.extra_km_rate || 20));
  const [engine, setEngine] = useState(existing?.engine || "");
  const [mileage, setMileage] = useState(existing?.mileage || "");
  const [imagePrimary, setImagePrimary] = useState(existing?.image_primary || "");
  const [privateDocs, setPrivateDocs] = useState<
    Record<string, { id: string; document_type: string; mime_type: string; file_size_bytes: number }>
  >({});
  const [stagedDocs, setStagedDocs] = useState<Record<string, { name: string; dataUrl: string }>>({});
  const [selectedFileNames, setSelectedFileNames] = useState<{
    image: string;
    rc: string;
    insurance: string;
    permit: string;
  }>({ image: "", rc: "", insurance: "", permit: "" });
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!existing?.id) return;
    let active = true;
    fetch(`/api/vendor/vehicles/${encodeURIComponent(existing.id)}/documents`, { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !Array.isArray(data?.documents)) return;
        const map: Record<string, { id: string; document_type: string; mime_type: string; file_size_bytes: number }> = {};
        for (const doc of data.documents) {
          map[doc.document_type] = doc;
        }
        setPrivateDocs(map);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [existing?.id]);

  const handleFileUpload = async (
    event: ChangeEvent<HTMLInputElement>,
    field: "image" | "rc" | "insurance" | "permit"
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setError("File must be 3 MB or smaller.");
      return;
    }
    setError(null);
    setSelectedFileNames((prev) => ({ ...prev, [field]: file.name }));
    setUploadingField(field);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(file);
      });

      if (field === "image") {
        const res = await fetch("/api/vendor/uploads", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ filename: file.name, dataUrl }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.url) {
          setError(data?.error || "Photo upload failed. Only JPG, PNG, or WEBP up to 3 MB are allowed.");
          return;
        }
        setImagePrimary(data.url);
        return;
      }

      // RC, Insurance, Permit/PUC -> private encrypted storage only (never public /uploads)
      if (existing?.id) {
        const res = await fetch(`/api/vendor/vehicles/${encodeURIComponent(existing.id)}/documents`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ document_type: field, dataUrl }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.document) {
          setError(data?.error || "Private document upload failed. Allowed: JPG, PNG, WEBP, or PDF up to 3 MB.");
          return;
        }
        setPrivateDocs((prev) => ({ ...prev, [data.document.document_type]: data.document }));
      } else {
        setStagedDocs((prev) => ({ ...prev, [field]: { name: file.name, dataUrl } }));
      }
    } catch {
      setError("Unable to upload file right now.");
    } finally {
      setUploadingField(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload = {
        name: name.trim(),
        variant: variant.trim() || "Standard",
        year: Number(year),
        registration_number: registrationNumber.trim(),
        category,
        body_type: bodyType,
        fuel,
        transmission,
        seats: Number(seats),
        daily_price: Number(dailyPrice),
        km_per_day: Number(kmPerDay),
        extra_km_rate: Number(extraKmRate),
        engine: engine.trim() || "2.0L Engine",
        mileage: mileage.trim() || "15 km/l",
        image_primary: imagePrimary.trim() || undefined,
        resubmit: existing?.approval_status === "rejected",
      };

      const url = existing ? `/api/vendor/vehicles/${existing.slug}` : "/api/vendor/vehicles";
      const method = existing ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Could not save vehicle.");
        return;
      }

      const savedVehicleId = existing?.id || data?.vehicle?.id;
      if (savedVehicleId && Object.keys(stagedDocs).length > 0) {
        for (const [docType, staged] of Object.entries(stagedDocs)) {
          const docRes = await fetch(`/api/vendor/vehicles/${encodeURIComponent(savedVehicleId)}/documents`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ document_type: docType, dataUrl: staged.dataUrl }),
          });
          if (!docRes.ok) {
            const docErr = await docRes.json().catch(() => null);
            setError(docErr?.error || `Vehicle saved, but uploading private ${docType.toUpperCase()} document failed.`);
            return;
          }
        }
      }

      await onSaved(
        existing
          ? "Vehicle updated and queued for Admin review before publishing."
          : "Vehicle submitted for Admin approval."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const getFileDisplayName = (selectedName: string, urlValue: string) => {
    if (selectedName) return selectedName;
    if (!urlValue.trim()) return "";
    const parts = urlValue.trim().split("/");
    return parts[parts.length - 1] || "Attached file";
  };

  return (
    <motion.div
      animate="animate"
      className="platform-backdrop vvm-backdrop"
      exit="exit"
      initial="initial"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      variants={modalBackdropVariants}
    >
      <motion.div
        animate="animate"
        aria-labelledby="vvm-modal-title"
        aria-modal="true"
        className="vvm-dialog"
        exit="exit"
        initial="initial"
        role="dialog"
        variants={modalPanelVariants}
      >
        <div className="vvm-header">
          <div className="vvm-header-copy">
            <span className="vvm-eyebrow">DRIVE YOUR DREAMS · PARTNER FLEET</span>
            <h2 className="vvm-title" id="vvm-modal-title">
              {existing
                ? existing.approval_status === "rejected"
                  ? `Edit & Resubmit ${existing.name}`
                  : `Edit ${existing.name}`
                : "Submit New Vehicle for Approval"}
            </h2>
            <p className="vvm-subtitle">
              All submitted vehicles remain hidden from public listings until verified and approved by the Drive Your Dreams admin desk.
            </p>
          </div>
          <button aria-label="Close modal" className="vvm-close-btn" onClick={onClose} type="button">
            ×
          </button>
        </div>

        <form className="vvm-form" onSubmit={handleSubmit}>
          <div className="vvm-body">
            {error && (
              <div className="doorstep-status doorstep-status--error vvm-error" role="alert">
                {error}
              </div>
            )}

            {/* SECTION A — VEHICLE INFORMATION */}
            <section className="vvm-section">
              <div className="vvm-section-head">
                <span className="vvm-section-badge">Section A</span>
                <h3 className="vvm-section-title">Vehicle Information</h3>
              </div>
              <div className="vvm-grid vvm-grid--2">
                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-name">
                    Vehicle Name <span aria-hidden="true" className="vvm-required">*</span>
                  </label>
                  <input
                    className="vvm-input"
                    disabled={submitting}
                    id="vvm-name"
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Toyota Fortuner"
                    required
                    type="text"
                    value={name}
                  />
                </div>

                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-variant">
                    Variant
                  </label>
                  <input
                    className="vvm-input"
                    disabled={submitting}
                    id="vvm-variant"
                    onChange={(e) => setVariant(e.target.value)}
                    placeholder="e.g. Legender 4x2 AT"
                    type="text"
                    value={variant}
                  />
                </div>

                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-reg">
                    Registration Number
                  </label>
                  <input
                    className="vvm-input"
                    disabled={submitting}
                    id="vvm-reg"
                    onChange={(e) => setRegistrationNumber(e.target.value.toUpperCase())}
                    placeholder="e.g. UP 32 NX 1008"
                    type="text"
                    value={registrationNumber}
                  />
                </div>

                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-year">
                    Model Year <span aria-hidden="true" className="vvm-required">*</span>
                  </label>
                  <input
                    className="vvm-input"
                    disabled={submitting}
                    id="vvm-year"
                    max={2027}
                    min={2010}
                    onChange={(e) => setYear(e.target.value)}
                    required
                    type="number"
                    value={year}
                  />
                </div>

                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-body-type">
                    Body Type
                  </label>
                  <select
                    className="vvm-input vvm-select"
                    disabled={submitting}
                    id="vvm-body-type"
                    onChange={(e) => setBodyType(e.target.value)}
                    value={bodyType}
                  >
                    <option value="SUV">SUV</option>
                    <option value="Sedan">Sedan</option>
                    <option value="Luxury">Luxury</option>
                    <option value="MUV">MUV</option>
                    <option value="Hatchback">Hatchback</option>
                  </select>
                </div>

                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-category">
                    Category
                  </label>
                  <select
                    className="vvm-input vvm-select"
                    disabled={submitting}
                    id="vvm-category"
                    onChange={(e) => setCategory(e.target.value)}
                    value={category}
                  >
                    <option value="Luxury">Luxury</option>
                    <option value="SUV & Family">SUV &amp; Family</option>
                    <option value="Sedans">Sedans</option>
                    <option value="Hatchbacks">Hatchbacks</option>
                  </select>
                </div>
              </div>
            </section>

            {/* SECTION B — VEHICLE SPECIFICATIONS */}
            <section className="vvm-section">
              <div className="vvm-section-head">
                <span className="vvm-section-badge">Section B</span>
                <h3 className="vvm-section-title">Vehicle Specifications</h3>
              </div>
              <div className="vvm-grid vvm-grid--3">
                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-fuel">
                    Fuel
                  </label>
                  <select
                    className="vvm-input vvm-select"
                    disabled={submitting}
                    id="vvm-fuel"
                    onChange={(e) => setFuel(e.target.value)}
                    value={fuel}
                  >
                    <option value="Diesel">Diesel</option>
                    <option value="Petrol">Petrol</option>
                    <option value="Hybrid">Hybrid</option>
                    <option value="Electric">Electric</option>
                  </select>
                </div>

                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-transmission">
                    Transmission
                  </label>
                  <select
                    className="vvm-input vvm-select"
                    disabled={submitting}
                    id="vvm-transmission"
                    onChange={(e) => setTransmission(e.target.value)}
                    value={transmission}
                  >
                    <option value="Automatic">Automatic</option>
                    <option value="Manual">Manual</option>
                  </select>
                </div>

                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-seats">
                    Seats
                  </label>
                  <select
                    className="vvm-input vvm-select"
                    disabled={submitting}
                    id="vvm-seats"
                    onChange={(e) => setSeats(e.target.value)}
                    value={seats}
                  >
                    <option value="4">4</option>
                    <option value="5">5</option>
                    <option value="6">6</option>
                    <option value="7">7</option>
                  </select>
                </div>
              </div>

              <div className="vvm-grid vvm-grid--2 vvm-grid--spaced">
                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-engine">
                    Engine
                  </label>
                  <input
                    className="vvm-input"
                    disabled={submitting}
                    id="vvm-engine"
                    onChange={(e) => setEngine(e.target.value)}
                    placeholder="e.g. 2.8L Turbo Diesel"
                    type="text"
                    value={engine}
                  />
                </div>

                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-mileage">
                    Mileage
                  </label>
                  <input
                    className="vvm-input"
                    disabled={submitting}
                    id="vvm-mileage"
                    onChange={(e) => setMileage(e.target.value)}
                    placeholder="e.g. 14 km/l"
                    type="text"
                    value={mileage}
                  />
                </div>
              </div>
            </section>

            {/* SECTION C — RENTAL PRICING */}
            <section className="vvm-section">
              <div className="vvm-section-head">
                <span className="vvm-section-badge">Section C</span>
                <h3 className="vvm-section-title">Rental Pricing</h3>
              </div>
              <div className="vvm-grid vvm-grid--3">
                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-daily-price">
                    Daily Rental Price (₹) <span aria-hidden="true" className="vvm-required">*</span>
                  </label>
                  <input
                    className="vvm-input"
                    disabled={submitting}
                    id="vvm-daily-price"
                    min={500}
                    onChange={(e) => setDailyPrice(e.target.value)}
                    required
                    type="number"
                    value={dailyPrice}
                  />
                </div>

                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-km-day">
                    Included KM per Day
                  </label>
                  <input
                    className="vvm-input"
                    disabled={submitting}
                    id="vvm-km-day"
                    min={50}
                    onChange={(e) => setKmPerDay(e.target.value)}
                    type="number"
                    value={kmPerDay}
                  />
                </div>

                <div className="vvm-field">
                  <label className="vvm-label" htmlFor="vvm-extra-km">
                    Extra KM Rate (₹)
                  </label>
                  <input
                    className="vvm-input"
                    disabled={submitting}
                    id="vvm-extra-km"
                    min={0}
                    onChange={(e) => setExtraKmRate(e.target.value)}
                    type="number"
                    value={extraKmRate}
                  />
                </div>
              </div>
            </section>

            {/* SECTION D — DOCUMENTS & PHOTOGRAPHS */}
            <section className="vvm-section vvm-section--last">
              <div className="vvm-section-head">
                <span className="vvm-section-badge">Section D</span>
                <h3 className="vvm-section-title">Documents &amp; Photographs</h3>
              </div>

              <div className="vvm-upload-stack">
                <div className="vvm-upload-card">
                  <div className="vvm-upload-card-top">
                    <div className="vvm-upload-info">
                      <label className="vvm-label" htmlFor="vvm-image-url">
                        Primary Vehicle Photograph
                      </label>
                      <span className="vvm-upload-hint">JPG, PNG, or WEBP · Max 3 MB</span>
                    </div>
                    <label
                      className={`vvm-upload-trigger ${uploadingField === "image" ? "is-uploading" : ""}`}
                    >
                      <Upload size={15} />
                      <span>{uploadingField === "image" ? "Uploading…" : "Choose Photo"}</span>
                      <input
                        accept="image/jpeg,image/png,image/webp"
                        disabled={submitting || uploadingField === "image"}
                        hidden
                        onChange={(e) => handleFileUpload(e, "image")}
                        type="file"
                      />
                    </label>
                  </div>
                  {getFileDisplayName(selectedFileNames.image, imagePrimary) && (
                    <div className="vvm-file-pill" title={getFileDisplayName(selectedFileNames.image, imagePrimary)}>
                      <CheckCircle2 size={14} />
                      <span>{getFileDisplayName(selectedFileNames.image, imagePrimary)}</span>
                    </div>
                  )}
                  <input
                    className="vvm-input vvm-input--compact"
                    disabled={submitting}
                    id="vvm-image-url"
                    onChange={(e) => setImagePrimary(e.target.value)}
                    placeholder="Uploaded path or image URL (/uploads/... or https://...)"
                    type="text"
                    value={imagePrimary}
                  />
                </div>

                <div className="vvm-grid vvm-grid--2">
                  {(
                    [
                      { key: "rc" as const, label: "RC Document (Private Encrypted)", btn: "Upload RC" },
                      { key: "insurance" as const, label: "Insurance Policy (Private Encrypted)", btn: "Upload Policy" },
                      { key: "permit" as const, label: "PUC / Permit Document (Private Encrypted)", btn: "Upload PUC/Permit" },
                    ]
                  ).map((slot) => {
                    const savedDoc = privateDocs[slot.key];
                    const staged = stagedDocs[slot.key];
                    return (
                      <div className="vvm-upload-card" key={slot.key}>
                        <div className="vvm-upload-card-top">
                          <div className="vvm-upload-info">
                            <span className="vvm-label">{slot.label}</span>
                            <span className="vvm-upload-hint">PDF, JPG, PNG, WEBP · Max 3 MB · No public URL</span>
                          </div>
                          <label
                            className={`vvm-upload-trigger ${uploadingField === slot.key ? "is-uploading" : ""}`}
                          >
                            <Upload size={15} />
                            <span>{uploadingField === slot.key ? "Encrypting…" : slot.btn}</span>
                            <input
                              accept="image/jpeg,image/png,image/webp,application/pdf"
                              disabled={submitting || uploadingField === slot.key}
                              hidden
                              onChange={(e) => handleFileUpload(e, slot.key)}
                              type="file"
                            />
                          </label>
                        </div>
                        {savedDoc ? (
                          <div className="vvm-file-pill">
                            <CheckCircle2 size={14} />
                            <span>Encrypted on server</span>
                            <a
                              href={`/api/vendor/documents/${encodeURIComponent(savedDoc.id)}/view`}
                              rel="noopener noreferrer"
                              style={{ marginLeft: "auto", textDecoration: "underline" }}
                              target="_blank"
                            >
                              View Private File
                            </a>
                          </div>
                        ) : staged ? (
                          <div className="vvm-file-pill" title={staged.name}>
                            <CheckCircle2 size={14} />
                            <span>Ready to encrypt on save: {staged.name}</span>
                          </div>
                        ) : selectedFileNames[slot.key] ? (
                          <div className="vvm-file-pill">
                            <CheckCircle2 size={14} />
                            <span>{selectedFileNames[slot.key]}</span>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>

          <div className="vvm-footer">
            <button
              className="button button--outline vvm-cancel-btn"
              disabled={submitting}
              onClick={onClose}
              type="button"
            >
              Cancel
            </button>
            <button
              className="button button--navy vvm-submit-btn"
              disabled={submitting || Boolean(uploadingField)}
              type="submit"
            >
              {submitting ? "Submitting…" : existing ? "Save & Submit for Review" : "Submit for Approval"}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}

function VendorPaymentLedgerModal({
  booking,
  canRecord,
  onClose,
  onRecorded,
}: {
  booking: VendorBooking;
  canRecord: boolean;
  onClose: () => void;
  onRecorded: (message: string) => Promise<void>;
}) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [summary, setSummary] = useState<VendorPaymentSummary | null>(null);
  const [records, setRecords] = useState<VendorPaymentRecord[]>([]);

  // Record Payment / Refund Form State
  const [entryType, setEntryType] = useState<"payment" | "refund">("payment");
  const [amountInput, setAmountInput] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "upi" | "bank_transfer" | "card_offline" | "other">("upi");
  const [paymentDate, setPaymentDate] = useState(getTodayIsoDate());
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const fetchLedger = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/vendor/bookings/${encodeURIComponent(booking.id)}/payments`, {
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setLoadError(data?.error || "Unable to load payment records for this booking.");
        setSummary(null);
        setRecords([]);
        return;
      }
      setSummary(data?.summary || null);
      setRecords(Array.isArray(data?.records) ? data.records : []);
    } catch {
      setLoadError("Network error while loading payment records.");
      setSummary(null);
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [booking.id]);

  useEffect(() => {
    fetchLedger();
  }, [fetchLedger]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canRecord || submitting) return;
    setFormError(null);
    setFormSuccess(null);

    const trimmedAmount = amountInput.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(trimmedAmount)) {
      setFormError("Enter a valid positive INR amount with at most two decimal places.");
      return;
    }
    const parsedAmount = Number(trimmedAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError("Amount must be greater than ₹0.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
      setFormError("Please select a valid payment date.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/vendor/bookings/${encodeURIComponent(booking.id)}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          entry_type: entryType,
          amount: parsedAmount,
          payment_method: paymentMethod,
          payment_date: paymentDate,
          reference_number: referenceNumber.trim(),
          notes: notes.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(data?.error || "Could not record this payment entry.");
        return;
      }

      const msg =
        entryType === "refund"
          ? `Refund of ${inr(parsedAmount)} recorded for ${booking.booking_reference}.`
          : `Payment of ${inr(parsedAmount)} recorded for ${booking.booking_reference}.`;
      setFormSuccess(msg);
      setAmountInput("");
      setReferenceNumber("");
      setNotes("");
      await fetchLedger();
      await onRecorded(msg);
    } catch {
      setFormError("Network error while recording entry. Please retry.");
    } finally {
      setSubmitting(false);
    }
  }

  const payable = Number(summary?.total_rental_payable ?? booking.total_rental_payable ?? 0);
  const totalPaid = Number(summary?.total_paid ?? booking.total_paid ?? 0);
  const totalRefunded = Number(summary?.total_refunded ?? booking.total_refunded ?? 0);
  const netPaid = Number(summary?.net_paid ?? Math.max(0, totalPaid - totalRefunded));
  const balanceDue = Number(summary?.balance_due ?? Math.max(0, payable - totalPaid + totalRefunded));
  const isCancelled = (summary?.booking_status || booking.status) === "cancelled";

  return (
    <motion.div
      animate="animate"
      className="modal-backdrop"
      exit="exit"
      initial="initial"
      onClick={onClose}
      variants={modalBackdropVariants}
    >
      <motion.div
        animate="animate"
        className="modal-dialog modal-dialog--wide"
        exit="exit"
        initial="initial"
        onClick={(e) => e.stopPropagation()}
        variants={modalPanelVariants}
      >
        <div className="modal-header">
          <div>
            <h3>Payment Ledger · {booking.booking_reference}</h3>
            <p className="text-muted" style={{ margin: "0.2rem 0 0", fontSize: "0.82rem" }}>
              {booking.vehicle_name} ({booking.registration_number}) · Guest: {booking.guest_label}
            </p>
          </div>
          <button aria-label="Close payment ledger" className="modal-close-btn" onClick={onClose} type="button">
            ×
          </button>
        </div>

        {loading ? (
          <p className="text-muted" style={{ padding: "1.25rem 0" }}>
            Loading payment summary and ledger history…
          </p>
        ) : loadError ? (
          <div style={{ padding: "0.75rem 0" }}>
            <p className="doorstep-status doorstep-status--error" role="alert">
              {loadError}
            </p>
            <button
              className="button button--outline button--sm"
              onClick={fetchLedger}
              style={{ marginTop: "0.75rem" }}
              type="button"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            <div className="dash-stats-summary-box" style={{ marginBottom: "1rem" }}>
              <div className="summary-col">
                <span>Total Rental Payable</span>
                <strong>{inr(payable)}</strong>
              </div>
              <div className="summary-col">
                <span>Payments Recorded</span>
                <strong>{inr(totalPaid)}</strong>
              </div>
              <div className="summary-col">
                <span>Refunds Recorded</span>
                <strong>{inr(totalRefunded)}</strong>
              </div>
              <div className="summary-col">
                <span>Net Paid</span>
                <strong className="text-success">{inr(netPaid)}</strong>
              </div>
              <div className="summary-col">
                <span>Outstanding Balance</span>
                <strong>{isCancelled ? "—" : inr(balanceDue)}</strong>
              </div>
              <div className="summary-col">
                <span>Payment Status</span>
                <strong>{formatVendorPaymentStatus(summary?.payment_status ?? booking.payment_status)}</strong>
              </div>
            </div>

            {canRecord ? (
              <form
                className="dash-form"
                onSubmit={handleSubmit}
                style={{
                  marginBottom: "1.25rem",
                  padding: "1rem",
                  border: "1px solid var(--color-border)",
                  borderRadius: "10px",
                }}
              >
                <h4 style={{ margin: "0 0 0.25rem" }}>Record Direct Payment or Refund</h4>
                <p className="text-muted" style={{ margin: "0 0 0.85rem", fontSize: "0.8rem" }}>
                  Record a payment only after receiving it directly from the customer outside this website, or a refund
                  only after issuing it. Entries are immutable and cannot be edited or deleted.
                </p>

                <div className="dash-form-row">
                  <label>
                    <span>Entry Type *</span>
                    <select
                      onChange={(e) => setEntryType(e.target.value as "payment" | "refund")}
                      value={entryType}
                    >
                      <option value="payment">Payment Received</option>
                      <option value="refund">Refund Issued</option>
                    </select>
                  </label>
                  <label>
                    <span>Amount (INR) *</span>
                    <input
                      inputMode="decimal"
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder="e.g. 5000"
                      required
                      type="text"
                      value={amountInput}
                    />
                  </label>
                  <label>
                    <span>Payment Method *</span>
                    <select
                      onChange={(e) =>
                        setPaymentMethod(
                          e.target.value as "cash" | "upi" | "bank_transfer" | "card_offline" | "other"
                        )
                      }
                      value={paymentMethod}
                    >
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="card_offline">Card (Offline)</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                </div>

                <div className="dash-form-row">
                  <label>
                    <span>Payment Date *</span>
                    <input
                      onChange={(e) => setPaymentDate(e.target.value)}
                      required
                      type="date"
                      value={paymentDate}
                    />
                  </label>
                  <label>
                    <span>Reference Number (Optional)</span>
                    <input
                      maxLength={120}
                      onChange={(e) => setReferenceNumber(e.target.value)}
                      placeholder="UTR / UPI Ref / Receipt #"
                      type="text"
                      value={referenceNumber}
                    />
                  </label>
                </div>

                <label>
                  <span>Notes (Optional)</span>
                  <input
                    maxLength={1000}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Advance received at handover"
                    type="text"
                    value={notes}
                  />
                </label>

                {formError && (
                  <p className="doorstep-status doorstep-status--error" role="alert">
                    {formError}
                  </p>
                )}
                {formSuccess && (
                  <p className="doorstep-status doorstep-status--success" role="status">
                    {formSuccess}
                  </p>
                )}

                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "0.75rem" }}>
                  <button className="button button--navy button--sm" disabled={submitting} type="submit">
                    {submitting
                      ? "Recording…"
                      : entryType === "refund"
                        ? "Record Refund Entry"
                        : "Record Payment Entry"}
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-muted" style={{ marginBottom: "1rem", fontSize: "0.84rem" }}>
                Read-only mode: only approved vendor partner accounts can record payment or refund entries.
              </p>
            )}

            <h4 style={{ margin: "0 0 0.5rem" }}>Immutable Payment Ledger ({records.length})</h4>
            <div className="dash-table-wrap">
              <table className="dash-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Amount</th>
                    <th>Method</th>
                    <th>Date</th>
                    <th>Reference</th>
                    <th>Notes</th>
                    <th>Recorded By</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((rec) => (
                    <tr key={rec.id}>
                      <td>
                        <span className="badge-tag">{rec.entry_type === "refund" ? "Refund" : "Payment"}</span>
                      </td>
                      <td><strong>{inr(rec.amount)}</strong></td>
                      <td>{formatVendorPaymentMethod(rec.payment_method)}</td>
                      <td>{String(rec.payment_date || "").slice(0, 10) || "—"}</td>
                      <td><code>{rec.reference_number || "—"}</code></td>
                      <td><small>{rec.notes || "—"}</small></td>
                      <td>
                        <small>
                          {rec.recorded_by_name ? `${rec.recorded_by_name} ` : ""}
                          ({rec.recorded_by_role || "—"})
                        </small>
                      </td>
                    </tr>
                  ))}
                  {records.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-muted">
                        No payment or refund entries recorded for this booking yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div style={{ marginTop: "1rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <button className="dash-action-btn" disabled={loading} onClick={fetchLedger} type="button">
                Refresh Ledger
              </button>
              <button className="button button--outline button--sm" onClick={onClose} type="button">
                Close
              </button>
            </div>
          </>
        )}
      </motion.div>
    </motion.div>
  );
}
