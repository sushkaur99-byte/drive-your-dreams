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
  total_rental_payable: number;
  platform_commission: number;
  vendor_net_amount: number;
  status: string;
  payment_status: string;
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
    net_earnings: number;
  }>;
  payouts: VendorPayout[];
};

const inr = (n: number) => `₹${new Intl.NumberFormat("en-IN").format(Math.round(Number(n) || 0))}`;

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
      <div className="dash-auth-gate">
        <div className="dash-auth-gate-card" style={{ maxWidth: "560px", textAlign: "left" }}>
          <span className="dash-eyebrow">DRIVE YOUR DREAMS · ATTACH YOUR VEHICLE</span>
          <h1 style={{ marginTop: "0.35rem" }}>Become a Verified Fleet Partner</h1>
          <p className="text-muted" style={{ marginBottom: "1.25rem" }}>
            Submit your fleet details below. Once approved by the Drive Your Dreams admin desk, you can list your
            vehicles, upload RC/insurance documents, and earn transparent revenue share on every completed trip.
          </p>
          {notice && (
            <div className={`doorstep-status doorstep-status--${notice.tone}`} role="status" style={{ marginBottom: "1rem" }}>
              {notice.text}
            </div>
          )}
          <form className="dash-form" onSubmit={handleApplyVendor}>
            <div className="dash-form-row">
              <label>
                <span>Business / Fleet Name *</span>
                <input
                  onChange={(e) => setApplyBusiness(e.target.value)}
                  placeholder="e.g. Awadh Prestige Motors"
                  required
                  value={applyBusiness}
                />
              </label>
              <label>
                <span>Owner Full Name *</span>
                <input
                  onChange={(e) => setApplyOwner(e.target.value)}
                  placeholder="Your full name"
                  required
                  value={applyOwner}
                />
              </label>
            </div>
            <div className="dash-form-row">
              <label>
                <span>Mobile Number *</span>
                <input
                  onChange={(e) => setApplyPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  required
                  value={applyPhone}
                />
              </label>
              <label>
                <span>City</span>
                <input onChange={(e) => setApplyCity(e.target.value)} value={applyCity} />
              </label>
            </div>
            <label>
              <span>Operating Hub / Area</span>
              <input
                onChange={(e) => setApplyHub(e.target.value)}
                placeholder="e.g. Gomti Nagar & Amausi Airport"
                value={applyHub}
              />
            </label>
            <div className="dash-auth-gate-actions" style={{ justifyContent: "flex-start", marginTop: "1rem" }}>
              <button className="button button--navy" disabled={applying} type="submit">
                {applying ? "Submitting Application…" : "Submit Partner Application"}
              </button>
              <Link className="button button--outline" to="/dashboard">
                Customer Dashboard
              </Link>
              <Link className="button button--outline" to="/">
                Website
              </Link>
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
                      <th>Your Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBookings.map((b) => (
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
                          <strong>{inr(b.vendor_net_amount)}</strong>
                          <br />
                          <small className="text-muted">Gross: {inr(b.total_rental_payable)}</small>
                        </td>
                      </tr>
                    ))}
                    {filteredBookings.length === 0 && (
                      <tr>
                        <td colSpan={7} className="text-muted">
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
                  <h3>Financial Summary (Real Booking Ledger)</h3>
                  <p className="text-muted">
                    Partner Share: {earnings?.vendorSharePercent ?? 80}% · Platform Commission:{" "}
                    {earnings?.commissionRatePercent ?? 20}%
                  </p>
                </div>
              </div>
              <div className="dash-stats-summary-box">
                <div className="summary-col">
                  <span>Gross Rental Revenue</span>
                  <strong>{inr(earnings?.grossRentalRevenue || 0)}</strong>
                </div>
                <div className="summary-col">
                  <span>Platform Commission ({earnings?.commissionRatePercent ?? 20}%)</span>
                  <strong>{inr(earnings?.platformCommission || 0)}</strong>
                </div>
                <div className="summary-col">
                  <span>Net Vendor Earnings</span>
                  <strong>{inr(earnings?.netVendorEarnings || 0)}</strong>
                </div>
                <div className="summary-col">
                  <span>Total Settled / Paid Out</span>
                  <strong>{inr(earnings?.totalPaidOut || 0)}</strong>
                </div>
                <div className="summary-col">
                  <span>Pending Payable Balance</span>
                  <strong className="text-success">{inr(earnings?.pendingPayoutBalance || 0)}</strong>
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
  const [rcDocUrl, setRcDocUrl] = useState(existing?.rc_document_url || "");
  const [insuranceDocUrl, setInsuranceDocUrl] = useState(existing?.insurance_document_url || "");
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileUpload = async (
    event: ChangeEvent<HTMLInputElement>,
    field: "image" | "rc" | "insurance"
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("File must be 5 MB or smaller.");
      return;
    }
    setError(null);
    setUploadingField(field);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(file);
      });
      const res = await fetch("/api/vendor/uploads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ filename: file.name, dataUrl }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.url) {
        setError(data?.error || "Upload failed. Only JPG, PNG, WEBP, or PDF up to 5 MB are allowed.");
        return;
      }
      if (field === "image") setImagePrimary(data.url);
      if (field === "rc") setRcDocUrl(data.url);
      if (field === "insurance") setInsuranceDocUrl(data.url);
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
        rc_document_url: rcDocUrl.trim() || undefined,
        insurance_document_url: insuranceDocUrl.trim() || undefined,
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
      await onSaved(
        existing
          ? "Vehicle updated and queued for Admin review before publishing."
          : "Vehicle submitted for Admin approval."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      animate="animate"
      className="platform-backdrop"
      exit="exit"
      initial="initial"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      variants={modalBackdropVariants}
    >
      <motion.div
        animate="animate"
        className="platform-dialog"
        exit="exit"
        initial="initial"
        style={{ maxWidth: "680px", padding: "1.75rem" }}
        variants={modalPanelVariants}
      >
        <button aria-label="Close modal" className="platform-dialog-close" onClick={onClose} type="button">
          ×
        </button>
        <h2 style={{ marginBottom: "0.35rem" }}>
          {existing
            ? existing.approval_status === "rejected"
              ? `Edit & Resubmit ${existing.name}`
              : `Edit ${existing.name}`
            : "Submit New Vehicle for Approval"}
        </h2>
        <p className="text-muted" style={{ marginBottom: "1rem", fontSize: "0.9rem" }}>
          All submitted vehicles remain hidden from public listings until verified and approved by the Drive Your Dreams admin desk.
        </p>

        {error && (
          <div className="doorstep-status doorstep-status--error" role="alert" style={{ marginBottom: "0.9rem" }}>
            {error}
          </div>
        )}

        <form className="dash-form" onSubmit={handleSubmit}>
          <div className="dash-form-row">
            <label>
              <span>Vehicle Name *</span>
              <input onChange={(e) => setName(e.target.value)} placeholder="e.g. Toyota Fortuner" required value={name} />
            </label>
            <label>
              <span>Variant</span>
              <input onChange={(e) => setVariant(e.target.value)} placeholder="e.g. Legender 4x2 AT" value={variant} />
            </label>
          </div>

          <div className="dash-form-row">
            <label>
              <span>Registration Number</span>
              <input
                onChange={(e) => setRegistrationNumber(e.target.value.toUpperCase())}
                placeholder="e.g. UP 32 NX 1008"
                value={registrationNumber}
              />
            </label>
            <label>
              <span>Model Year *</span>
              <input max={2027} min={2010} onChange={(e) => setYear(e.target.value)} required type="number" value={year} />
            </label>
          </div>

          <div className="dash-form-row">
            <label>
              <span>Body Type</span>
              <select onChange={(e) => setBodyType(e.target.value)} value={bodyType}>
                <option value="SUV">SUV</option>
                <option value="Sedan">Sedan</option>
                <option value="Luxury">Luxury</option>
                <option value="MUV">MUV</option>
                <option value="Hatchback">Hatchback</option>
              </select>
            </label>
            <label>
              <span>Category</span>
              <select onChange={(e) => setCategory(e.target.value)} value={category}>
                <option value="Luxury">Luxury</option>
                <option value="SUV & Family">SUV &amp; Family</option>
                <option value="Sedans">Sedans</option>
                <option value="Hatchbacks">Hatchbacks</option>
              </select>
            </label>
          </div>

          <div className="dash-form-row">
            <label>
              <span>Fuel</span>
              <select onChange={(e) => setFuel(e.target.value)} value={fuel}>
                <option value="Diesel">Diesel</option>
                <option value="Petrol">Petrol</option>
                <option value="Hybrid">Hybrid</option>
                <option value="Electric">Electric</option>
              </select>
            </label>
            <label>
              <span>Transmission</span>
              <select onChange={(e) => setTransmission(e.target.value)} value={transmission}>
                <option value="Automatic">Automatic</option>
                <option value="Manual">Manual</option>
              </select>
            </label>
            <label>
              <span>Seats</span>
              <select onChange={(e) => setSeats(e.target.value)} value={seats}>
                <option value="4">4</option>
                <option value="5">5</option>
                <option value="6">6</option>
                <option value="7">7</option>
              </select>
            </label>
          </div>

          <div className="dash-form-row">
            <label>
              <span>Daily Rental Price (₹) *</span>
              <input min={500} onChange={(e) => setDailyPrice(e.target.value)} required type="number" value={dailyPrice} />
            </label>
            <label>
              <span>Included km / day</span>
              <input min={50} onChange={(e) => setKmPerDay(e.target.value)} type="number" value={kmPerDay} />
            </label>
            <label>
              <span>Extra km rate (₹)</span>
              <input min={0} onChange={(e) => setExtraKmRate(e.target.value)} type="number" value={extraKmRate} />
            </label>
          </div>

          <div className="dash-form-row">
            <label>
              <span>Engine</span>
              <input onChange={(e) => setEngine(e.target.value)} placeholder="e.g. 2.8L Turbo Diesel" value={engine} />
            </label>
            <label>
              <span>Mileage</span>
              <input onChange={(e) => setMileage(e.target.value)} placeholder="e.g. 14 km/l" value={mileage} />
            </label>
          </div>

          {/* Photo & Compliance Document Uploads */}
          <div className="vendor-upload-group">
            <label>
              <span>Primary Vehicle Photograph (JPG/PNG/WEBP ≤ 5 MB)</span>
              <div className="vendor-upload-row">
                <input
                  onChange={(e) => setImagePrimary(e.target.value)}
                  placeholder="/uploads/... or https://..."
                  value={imagePrimary}
                />
                <label className="dash-action-btn vendor-upload-btn">
                  <Upload size={13} /> {uploadingField === "image" ? "Uploading…" : "Upload"}
                  <input
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(e) => handleFileUpload(e, "image")}
                    type="file"
                  />
                </label>
              </div>
            </label>

            <div className="dash-form-row">
              <label>
                <span>RC Document (PDF / Image)</span>
                <div className="vendor-upload-row">
                  <input onChange={(e) => setRcDocUrl(e.target.value)} placeholder="Optional RC link" value={rcDocUrl} />
                  <label className="dash-action-btn vendor-upload-btn">
                    <Upload size={13} /> {uploadingField === "rc" ? "…" : "Upload"}
                    <input
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      hidden
                      onChange={(e) => handleFileUpload(e, "rc")}
                      type="file"
                    />
                  </label>
                </div>
              </label>

              <label>
                <span>Insurance Policy (PDF / Image)</span>
                <div className="vendor-upload-row">
                  <input
                    onChange={(e) => setInsuranceDocUrl(e.target.value)}
                    placeholder="Optional insurance link"
                    value={insuranceDocUrl}
                  />
                  <label className="dash-action-btn vendor-upload-btn">
                    <Upload size={13} /> {uploadingField === "insurance" ? "…" : "Upload"}
                    <input
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      hidden
                      onChange={(e) => handleFileUpload(e, "insurance")}
                      type="file"
                    />
                  </label>
                </div>
              </label>
            </div>
          </div>

          <div style={{ display: "flex", gap: "0.75rem", justifyContent: "flex-end", marginTop: "1rem" }}>
            <button className="button button--outline button--sm" onClick={onClose} type="button">
              Cancel
            </button>
            <button className="button button--navy button--sm" disabled={submitting || Boolean(uploadingField)} type="submit">
              {submitting ? "Submitting…" : existing ? "Save & Submit for Review" : "Submit for Approval"}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}
