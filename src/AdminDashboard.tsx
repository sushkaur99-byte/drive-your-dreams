import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { useAuth } from "./auth";
import {
  LayoutDashboard,
  CalendarDays,
  Car,
  Users,
  CreditCard,
  BarChart3,
  Settings,
  Plus,
  Edit2,
  Trash2,
  LogOut,
  Star,
  ShieldCheck,
  CheckCircle2,
  ExternalLink,
} from "lucide-react";
import type { Testimonial, Vehicle } from "./data";
import {
  AnimatedCounter,
  TACTILE_TAP,
  modalBackdropVariants,
  modalPanelVariants,
  tabContentVariants,
} from "./motion";
import { AdminAnalyticsCharts, PortalShell } from "./dashboards";

type AdminStats = {
  totalBookings: number;
  pendingBookings: number;
  confirmedBookings: number;
  completedBookings: number;
  cancelledBookings: number;
  totalRevenue: number;
  paidRevenue: number;
  pendingRevenue: number;
  totalVehicles: number;
  activeFleet: number;
  availableVehicles: number;
  unavailableVehicles: number;
  pendingVehicles: number;
  totalCustomers: number;
  totalVendors: number;
  pendingVendors: number;
  approvedVendors: number;
};

type AdminVehicle = Vehicle & {
  id?: string;
  is_available?: boolean;
  is_published?: boolean;
  is_featured?: boolean;
  ownership_type?: "company" | "vendor";
  approval_status?: "pending" | "approved" | "rejected";
  approval_notes?: string | null;
  vendor_business_name?: string | null;
  vendor_owner_name?: string | null;
  image_primary?: string;
};

type PricingConfigState = {
  currency: string;
  tax_label: string;
  tax_rate_percent: number;
  airport_pickup_fee: number;
  outstation_drop_fee: number;
  grace_period_hours: number;
  buffer_hours_between_bookings: number;
  min_booking_hours: number;
  max_booking_days: number;
};

const EMPTY_STATS: AdminStats = {
  totalBookings: 0,
  pendingBookings: 0,
  confirmedBookings: 0,
  completedBookings: 0,
  cancelledBookings: 0,
  totalRevenue: 0,
  paidRevenue: 0,
  pendingRevenue: 0,
  totalVehicles: 0,
  activeFleet: 0,
  availableVehicles: 0,
  unavailableVehicles: 0,
  pendingVehicles: 0,
  totalCustomers: 0,
  totalVendors: 0,
  pendingVendors: 0,
  approvedVendors: 0,
};

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  enquiry: ["pending", "confirmed", "cancelled"],
  pending: ["confirmed", "cancelled"],
  confirmed: ["active", "completed", "cancelled"],
  active: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

const formatInr = (val: number | string | null | undefined) =>
  `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Number(val) || 0)}`;

export function AdminDashboard({ onOpenLogin }: { onOpenLogin?: () => void }) {
  const navigate = useNavigate();
  const { user, loading: authLoading, logout } = useAuth();

  const [activeTab, setActiveTab] = useState<
    "dashboard" | "bookings" | "fleet" | "vendors" | "customers" | "payments" | "testimonials" | "settings"
  >("dashboard");

  const [stats, setStats] = useState<AdminStats>(EMPTY_STATS);
  const [vehicles, setVehicles] = useState<AdminVehicle[]>([]);
  const [bookings, setBookings] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [testimonials, setTestimonials] = useState<Testimonial[]>([]);
  const [pricingConfig, setPricingConfig] = useState<PricingConfigState>({
    currency: "INR",
    tax_label: "GST",
    tax_rate_percent: 0,
    airport_pickup_fee: 0,
    outstation_drop_fee: 0,
    grace_period_hours: 2,
    buffer_hours_between_bookings: 2,
    min_booking_hours: 4,
    max_booking_days: 90,
  });

  const [dataLoading, setDataLoading] = useState(false);
  const [notice, setNotice] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  // Filters
  const [bookingSearch, setBookingSearch] = useState("");
  const [bookingStatusFilter, setBookingStatusFilter] = useState("all");
  const [customerSearch, setCustomerSearch] = useState("");
  const [fleetSearch, setFleetSearch] = useState("");

  // Modals
  const [selectedBooking, setSelectedBooking] = useState<any | null>(null);
  const [selectedCustomerHistory, setSelectedCustomerHistory] = useState<{ customer: any; bookings: any[] } | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<AdminVehicle | null>(null);
  const [editingTestimonial, setEditingTestimonial] = useState<Testimonial | null>(null);
  const [showTestimonialModal, setShowTestimonialModal] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [integrationHealth, setIntegrationHealth] = useState<any>(null);
  const [refundingBookingId, setRefundingBookingId] = useState<string | null>(null);

  const isAdmin = Boolean(user && user.role === "admin");

  const showToast = (text: string, tone: "info" | "error" = "info") => {
    setNotice({ tone, text });
  };

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setDataLoading(true);
    try {
      const [statsRes, bookingsRes, vehiclesRes, customersRes, vendorsRes, configRes, testRes, intRes] =
        await Promise.all([
          fetch("/api/stats", { credentials: "include" }),
          fetch("/api/bookings", { credentials: "include" }),
          fetch("/api/admin/vehicles", { credentials: "include" }),
          fetch("/api/customers", { credentials: "include" }),
          fetch("/api/admin/vendors", { credentials: "include" }),
          fetch("/api/pricing/config", { credentials: "include" }),
          fetch("/api/testimonials", { credentials: "include" }),
          fetch("/api/admin/integrations/status", { credentials: "include" }),
        ]);

      if (intRes.ok) {
        const d = await intRes.json();
        if (d) setIntegrationHealth(d);
      }

      if (statsRes.ok) {
        const d = await statsRes.json();
        if (d) setStats({ ...EMPTY_STATS, ...d });
      }
      if (bookingsRes.ok) {
        const d = await bookingsRes.json();
        if (Array.isArray(d?.bookings)) setBookings(d.bookings);
      }
      if (vehiclesRes.ok) {
        const d = await vehiclesRes.json();
        if (Array.isArray(d?.vehicles)) {
          setVehicles(
            d.vehicles.map((v: any) => ({
              ...v,
              dailyPrice: Number(v.daily_price ?? v.dailyPrice ?? 0),
              kmPerDay: Number(v.km_per_day ?? v.kmPerDay ?? 220),
              extraKm: Number(v.extra_km_rate ?? v.extraKm ?? 20),
              bodyType: v.body_type ?? v.bodyType,
              deposit: v.deposit_note ?? "To be discussed manually",
            }))
          );
        }
      }
      if (customersRes.ok) {
        const d = await customersRes.json();
        if (Array.isArray(d?.customers)) setCustomers(d.customers);
      }
      if (vendorsRes.ok) {
        const d = await vendorsRes.json();
        if (Array.isArray(d?.vendors)) setVendors(d.vendors);
      }
      if (configRes.ok) {
        const d = await configRes.json();
        if (d?.config) {
          setPricingConfig({
            currency: d.config.currency || "INR",
            tax_label: d.config.tax_label || "GST",
            tax_rate_percent: Number(d.config.tax_rate_percent) || 0,
            airport_pickup_fee: Number(d.config.airport_pickup_fee) || 0,
            outstation_drop_fee: Number(d.config.outstation_drop_fee) || 0,
            grace_period_hours: Number(d.config.grace_period_hours) ?? 2,
            buffer_hours_between_bookings: Number(d.config.buffer_hours_between_bookings) ?? 2,
            min_booking_hours: Number(d.config.min_booking_hours) || 4,
            max_booking_days: Number(d.config.max_booking_days) || 90,
          });
        }
      }
      if (testRes.ok) {
        const d = await testRes.json();
        if (Array.isArray(d?.testimonials)) {
          setTestimonials(
            d.testimonials.map((row: any) => ({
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
      }
    } catch {
      showToast("Unable to refresh admin data. Please check server connectivity.", "error");
    } finally {
      setDataLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) loadAdminData();
  }, [isAdmin, loadAdminData]);

  // Filtered Views
  const filteredBookings = useMemo(() => {
    const q = bookingSearch.trim().toLowerCase();
    return bookings.filter((b) => {
      if (bookingStatusFilter !== "all" && b.status !== bookingStatusFilter) return false;
      if (!q) return true;
      return [b.booking_reference, b.customer_name, b.customer_email, b.customer_phone, b.vehicle_name]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q));
    });
  }, [bookings, bookingSearch, bookingStatusFilter]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) =>
      [c.full_name, c.email, c.phone, c.city]
        .filter(Boolean)
        .some((f) => String(f).toLowerCase().includes(q))
    );
  }, [customers, customerSearch]);

  const filteredVehicles = useMemo(() => {
    const q = fleetSearch.trim().toLowerCase();
    if (!q) return vehicles;
    return vehicles.filter((v) =>
      [v.name, v.variant, v.category, v.bodyType, v.slug, v.vendor_business_name]
        .filter(Boolean)
        .some((f) => String(f).toLowerCase().includes(q))
    );
  }, [vehicles, fleetSearch]);

  const vendorVehicles = useMemo(
    () => vehicles.filter((v) => v.ownership_type === "vendor" || v.approval_status !== "approved"),
    [vehicles]
  );

  // ── Admin Auth & Role Gates ──
  if (authLoading) {
    return (
      <div className="dash-auth-gate">
        <div className="dash-auth-gate-card">
          <span className="eyebrow">Admin Operations · Lucknow HQ</span>
          <h1>Verifying Administrator Session</h1>
          <p>Checking your authenticated session credentials...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="dash-auth-gate">
        <div className="dash-auth-gate-card">
          <span className="eyebrow">Admin Operations · Protected Access</span>
          <h1>Administrator Sign In Required</h1>
          <p>Please sign in with an authorized administrator account to access fleet operations.</p>
          <div className="dash-auth-gate-actions">
            {onOpenLogin && (
              <button className="button button--navy" onClick={onOpenLogin} type="button">
                Admin Login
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

  if (user.role !== "admin") {
    return (
      <div className="dash-auth-gate">
        <div className="dash-auth-gate-card">
          <span className="eyebrow">Access Restricted · 403</span>
          <h1>Administrator Privileges Required</h1>
          <p>
            You are signed in as <strong>{user.email}</strong> ({user.role}). Only administrators may access Operations Control.
          </p>
          <div className="dash-auth-gate-actions">
            <Link className="button button--navy" to="/dashboard">
              Go to Customer Portal
            </Link>
            <Link className="button button--outline" to="/">
              Return to Homepage
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ── Action Handlers ──
  async function handleBookingUpdate(id: string, payload: { status?: string; payment_status?: string }) {
    setNotice(null);
    const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      showToast(data?.error || "Unable to update booking.", "error");
      return;
    }
    showToast(`Booking ${data.booking?.booking_reference || ""} updated.`);
    await loadAdminData();
  }

  async function handleToggleVehicleField(slug: string, field: "is_available" | "is_published", current: boolean) {
    setNotice(null);
    const res = await fetch(`/api/vehicles/${encodeURIComponent(slug)}`, {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: !current }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      showToast(data?.error || "Unable to update vehicle.", "error");
      return;
    }
    showToast(`Updated ${data.vehicle?.name || slug}.`);
    await loadAdminData();
  }

  async function handleDeactivateVehicle(slug: string) {
    if (!confirm(`Unpublish and deactivate ${slug}? Historical bookings will remain intact.`)) return;
    const res = await fetch(`/api/vehicles/${encodeURIComponent(slug)}`, {
      method: "DELETE",
      credentials: "include",
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      showToast(data?.error || "Unable to deactivate vehicle.", "error");
      return;
    }
    showToast(data?.message || "Vehicle unpublished and deactivated.");
    await loadAdminData();
  }

  async function handleVendorStatus(vendorId: string, status: "approved" | "rejected" | "suspended") {
    let rejection_reason: string | undefined;
    if (status === "rejected" || status === "suspended") {
      rejection_reason = prompt(`Optional reason for marking vendor as ${status}:`) || undefined;
    }
    const res = await fetch(`/api/admin/vendors/${encodeURIComponent(vendorId)}/status`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, rejection_reason }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      showToast(data?.error || "Unable to update vendor status.", "error");
      return;
    }
    showToast(`Vendor marked as ${status}.`);
    await loadAdminData();
  }

  async function handleRecordVendorPayout(vendorId: string, businessName: string) {
    const amtStr = prompt(`Enter payout amount (₹) for ${businessName}:`);
    if (!amtStr) return;
    const amount = Number(amtStr);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast("Please enter a valid positive payout amount.", "error");
      return;
    }
    const transaction_reference = prompt("Optional UTR / bank transaction reference:") || undefined;
    const res = await fetch(`/api/admin/vendors/${encodeURIComponent(vendorId)}/payouts`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount, status: "paid", payment_method: "bank_transfer", transaction_reference }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      showToast(data?.error || "Unable to record vendor payout.", "error");
      return;
    }
    showToast(`Recorded ₹${new Intl.NumberFormat("en-IN").format(amount)} payout for ${businessName}.`);
    await loadAdminData();
  }

  async function handleRefundOnlineBooking(booking: any) {
    if (refundingBookingId) return;
    const reason = prompt(`Reason for initiating online Razorpay refund for ${booking.booking_reference}:`);
    if (reason === null) return;
    setRefundingBookingId(booking.id);
    try {
      const res = await fetch(`/api/admin/bookings/${encodeURIComponent(booking.id)}/refund`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() || "Admin-initiated refund" }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error || "Unable to initiate online refund.", "error");
        return;
      }
      showToast(data?.message || "Refund initiated.");
      if (data?.booking) setSelectedBooking(data.booking);
      await loadAdminData();
    } finally {
      setRefundingBookingId(null);
    }
  }

  async function handleVehicleApproval(slug: string, approval_status: "approved" | "rejected") {
    let approval_notes: string | undefined;
    if (approval_status === "rejected") {
      approval_notes = prompt("Reason for rejecting this vendor vehicle:") || undefined;
    }
    const res = await fetch(`/api/admin/vehicles/${encodeURIComponent(slug)}/approval`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approval_status, is_published: approval_status === "approved", approval_notes }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      showToast(data?.error || "Unable to update vehicle approval.", "error");
      return;
    }
    showToast(`Vehicle ${slug} marked as ${approval_status}.`);
    await loadAdminData();
  }

  async function handleViewCustomerBookings(customerId: string) {
    const res = await fetch(`/api/admin/customers/${encodeURIComponent(customerId)}/bookings`, {
      credentials: "include",
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.customer) {
      showToast(data?.error || "Unable to load customer booking history.", "error");
      return;
    }
    setSelectedCustomerHistory({ customer: data.customer, bookings: data.bookings || [] });
  }

  async function handleToggleCustomerStatus(customerId: string, currentStatus: string) {
    const nextStatus = currentStatus === "suspended" ? "active" : "suspended";
    if (!confirm(`Change customer account status to "${nextStatus}"?`)) return;
    const res = await fetch(`/api/admin/customers/${encodeURIComponent(customerId)}/status`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account_status: nextStatus }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      showToast(data?.error || "Unable to update customer status.", "error");
      return;
    }
    showToast(`Customer account status updated to ${nextStatus}.`);
    await loadAdminData();
  }

  async function handleSavePricingConfig(e: FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/pricing-config", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pricingConfig),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error || "Unable to save business settings.", "error");
        return;
      }
      showToast("Business pricing & booking settings saved to Supabase.");
      await loadAdminData();
    } finally {
      setSavingSettings(false);
    }
  }

  const adminInitials =
    user.fullName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0])
      .join("")
      .toUpperCase() || "AD";

  return (
    <PortalShell
      activeTab={activeTab}
      avatarClassName="bg-burgundy text-white"
      avatarText={adminInitials}
      navItems={[
        { id: "dashboard", label: "Overview", icon: <LayoutDashboard size={18} /> },
        { id: "bookings", label: `Bookings (${stats.totalBookings})`, icon: <CalendarDays size={18} /> },
        { id: "fleet", label: `Fleet (${vehicles.length})`, icon: <Car size={18} /> },
        {
          id: "vendors",
          label: `Vendors${stats.pendingVendors + stats.pendingVehicles > 0 ? ` (${stats.pendingVendors + stats.pendingVehicles})` : ""}`,
          icon: <ShieldCheck size={18} />,
        },
        { id: "customers", label: `Customers (${stats.totalCustomers})`, icon: <Users size={18} /> },
        { id: "payments", label: "Revenue & Ledger", icon: <CreditCard size={18} /> },
        { id: "testimonials", label: "Testimonials", icon: <Star size={18} /> },
        { id: "settings", label: "Business Settings", icon: <Settings size={18} /> },
      ]}
      onSelectTab={(id) => {
        setActiveTab(id as typeof activeTab);
        setNotice(null);
      }}
      pillLayoutId="admin-sidebar-pill"
      portalSubtitle="Admin Operations"
      sidebarFooter={
        <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
          <Link className="dash-logout-btn" to="/">
            <ExternalLink size={16} /> <span>Website View</span>
          </Link>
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
        </div>
      }
      userBadge={<span className="dash-role-badge">Administrator</span>}
      userCardClassName="admin-user"
      userTitle={user.fullName}
    >
      <header className="dash-topbar">
        <div>
          <span className="dash-eyebrow">OPERATIONS CONTROL · LUCKNOW HQ</span>
          <h1 className="dash-title">
            {activeTab === "dashboard" && "Fleet Executive Overview"}
            {activeTab === "bookings" && "Dispatch & Booking Management"}
            {activeTab === "fleet" && `Fleet Inventory Management (${vehicles.length} Vehicles)`}
            {activeTab === "vendors" && "Vendor Applications & Vehicle Approvals"}
            {activeTab === "customers" && `Registered Customers (${customers.length})`}
            {activeTab === "payments" && "Revenue & Payment Summary"}
            {activeTab === "testimonials" && `Guest Testimonials (${testimonials.length})`}
            {activeTab === "settings" && "Business Pricing & Booking Settings"}
          </h1>
        </div>
        <div className="dash-top-actions">
          {activeTab === "fleet" && (
            <motion.button
              className="button button--navy button--sm"
              onClick={() => setShowAddModal(true)}
              type="button"
              whileTap={TACTILE_TAP}
            >
              <Plus size={16} /> Add Vehicle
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
              whileTap={TACTILE_TAP}
            >
              <Plus size={16} /> Add Review
            </motion.button>
          )}
          <button
            className="button button--outline button--sm"
            disabled={dataLoading}
            onClick={() => loadAdminData()}
            type="button"
          >
            {dataLoading ? "Refreshing..." : "Refresh Data"}
          </button>
        </div>
      </header>

      {notice && (
        <div className={`admin-notice-bar ${notice.tone === "error" ? "admin-notice-bar--error" : ""}`} role="status">
          {notice.text}
        </div>
      )}

      <AnimatePresence initial={false} mode="wait">
        {/* TAB 1: REAL OVERVIEW */}
        {activeTab === "dashboard" && (
          <motion.div
            animate="animate"
            className="dash-view-content"
            exit="exit"
            initial="initial"
            key="admin-dashboard"
            variants={tabContentVariants}
          >
            <div className="dash-metrics-grid">
              <div className="dash-metric-card">
                <div className="dash-metric-icon bg-navy-light">
                  <CalendarDays size={22} className="text-navy" />
                </div>
                <div>
                  <span className="dash-metric-label">Total Bookings</span>
                  <strong className="dash-metric-val">
                    <AnimatedCounter immediate value={stats.totalBookings} />
                  </strong>
                  <span className="dash-metric-hint text-muted">
                    {stats.pendingBookings} pending · {stats.confirmedBookings} active/confirmed
                  </span>
                </div>
              </div>

              <div className="dash-metric-card">
                <div className="dash-metric-icon bg-gold-light">
                  <CreditCard size={22} className="text-gold" />
                </div>
                <div>
                  <span className="dash-metric-label">Total Rental Value</span>
                  <strong className="dash-metric-val">
                    <AnimatedCounter formatIndian immediate prefix="₹" value={stats.totalRevenue} />
                  </strong>
                  <span className="dash-metric-hint text-muted">
                    Paid: {formatInr(stats.paidRevenue)} · Pending: {formatInr(stats.pendingRevenue)}
                  </span>
                </div>
              </div>

              <div className="dash-metric-card">
                <div className="dash-metric-icon bg-burgundy-light">
                  <Car size={22} className="text-burgundy" />
                </div>
                <div>
                  <span className="dash-metric-label">Fleet Vehicles</span>
                  <strong className="dash-metric-val">
                    <AnimatedCounter immediate value={stats.totalVehicles || vehicles.length} />
                  </strong>
                  <span className="dash-metric-hint text-gold">
                    {stats.availableVehicles} live · {stats.unavailableVehicles} paused/hidden
                  </span>
                </div>
              </div>

              <div className="dash-metric-card">
                <div className="dash-metric-icon bg-green-light">
                  <Users size={22} className="text-green" />
                </div>
                <div>
                  <span className="dash-metric-label">Customers &amp; Vendors</span>
                  <strong className="dash-metric-val">
                    <AnimatedCounter immediate value={stats.totalCustomers} />
                  </strong>
                  <span className="dash-metric-hint text-muted">
                    {stats.totalVendors} vendors ({stats.pendingVendors} pending approval)
                  </span>
                </div>
              </div>
            </div>

            <AdminAnalyticsCharts
              totalBookings={stats.totalBookings}
              totalRevenue={stats.totalRevenue}
              vehicles={vehicles}
            />

            <div className="dash-card">
              <div className="dash-card-header">
                <h3>Recent Booking Activity</h3>
                <button className="text-link" onClick={() => setActiveTab("bookings")} type="button">
                  Manage all bookings →
                </button>
              </div>
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Reference</th>
                      <th>Customer</th>
                      <th>Vehicle</th>
                      <th>Pickup</th>
                      <th>Amount</th>
                      <th>Payment</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bookings.slice(0, 6).map((b) => (
                      <tr key={b.id || b.booking_reference}>
                        <td>
                          <button
                            className="text-link"
                            onClick={() => setSelectedBooking(b)}
                            type="button"
                          >
                            <strong>{b.booking_reference}</strong>
                          </button>
                        </td>
                        <td>{b.customer_name}</td>
                        <td>{b.vehicle_name}</td>
                        <td>{String(b.pickup_date).slice(0, 10)}</td>
                        <td><strong>{formatInr(b.total_rental_payable ?? b.estimated_rental)}</strong></td>
                        <td><span className="badge-tag">{b.payment_status || "pending_offline"}</span></td>
                        <td><span className={`status-badge status-${b.status}`}>{b.status}</span></td>
                      </tr>
                    ))}
                    {bookings.length === 0 && (
                      <tr>
                        <td colSpan={7} className="text-muted">No booking records in PostgreSQL yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* TAB 2: BOOKING MANAGEMENT */}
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
                  <h3>All Fleet Bookings ({filteredBookings.length})</h3>
                  <p className="text-muted">Live PostgreSQL reservations with validated status &amp; payment transitions.</p>
                </div>
              </div>

              <div className="admin-toolbar">
                <input
                  className="admin-search-input"
                  onChange={(e) => setBookingSearch(e.target.value)}
                  placeholder="Search by reference, customer name, email, phone, or vehicle..."
                  type="search"
                  value={bookingSearch}
                />
                <select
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
                      <th>Customer</th>
                      <th>Vehicle</th>
                      <th>Pickup &amp; Drop</th>
                      <th>Dates</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>Payment</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBookings.map((b) => {
                      const nextOptions = ALLOWED_TRANSITIONS[b.status] || [];
                      return (
                        <tr key={b.id || b.booking_reference}>
                          <td><strong>{b.booking_reference}</strong></td>
                          <td>
                            <div><strong>{b.customer_name}</strong></div>
                            <small className="text-muted">{b.customer_phone}</small>
                          </td>
                          <td>{b.vehicle_name}</td>
                          <td>
                            <div>{b.pickup_address || b.pickup_location}</div>
                            {b.drop_address && b.drop_address !== b.pickup_address && (
                              <small className="text-muted">Drop: {b.drop_address}</small>
                            )}
                          </td>
                          <td>
                            {String(b.pickup_date).slice(0, 10)} → {String(b.return_date).slice(0, 10)}
                          </td>
                          <td><strong>{formatInr(b.total_rental_payable ?? b.estimated_rental)}</strong></td>
                          <td>
                            {nextOptions.length > 0 ? (
                              <select
                                aria-label={`Status for ${b.booking_reference}`}
                                className="admin-inline-select"
                                onChange={(e) => handleBookingUpdate(b.id, { status: e.target.value })}
                                value={b.status}
                              >
                                <option value={b.status}>{b.status}</option>
                                {nextOptions.map((st) => (
                                  <option key={st} value={st}>{st}</option>
                                ))}
                              </select>
                            ) : (
                              <span className={`status-badge status-${b.status}`}>{b.status}</span>
                            )}
                          </td>
                          <td>
                            <select
                              aria-label={`Payment for ${b.booking_reference}`}
                              className="admin-inline-select"
                              onChange={(e) => handleBookingUpdate(b.id, { payment_status: e.target.value })}
                              value={b.payment_status || "pending_offline"}
                            >
                              <option value="pending_offline">pending_offline</option>
                              <option value="pending_online">pending_online</option>
                              <option value="paid_cash">paid_cash</option>
                              <option value="paid_transfer">paid_transfer</option>
                              <option value="paid_online">paid_online</option>
                              <option value="refund_pending">refund_pending</option>
                              <option value="refunded">refunded</option>
                              <option value="payment_failed">payment_failed</option>
                              <option value="payment_expired">payment_expired</option>
                            </select>
                          </td>
                          <td>
                            <button
                              className="dash-action-btn"
                              onClick={() => setSelectedBooking(b)}
                              type="button"
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredBookings.length === 0 && (
                      <tr>
                        <td colSpan={9} className="text-muted">No matching bookings found.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* TAB 3: FLEET MANAGEMENT */}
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
                  <h3>Fleet Inventory ({filteredVehicles.length} of {vehicles.length})</h3>
                  <p className="text-muted">Manage vehicle details, pricing, publish visibility, and availability.</p>
                </div>
              </div>

              <div className="admin-toolbar">
                <input
                  className="admin-search-input"
                  onChange={(e) => setFleetSearch(e.target.value)}
                  placeholder="Search vehicle name, variant, category, or owner..."
                  type="search"
                  value={fleetSearch}
                />
              </div>

              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Vehicle</th>
                      <th>Ownership</th>
                      <th>Daily Price</th>
                      <th>Approval</th>
                      <th>Catalog</th>
                      <th>Availability</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredVehicles.map((v) => (
                      <tr key={v.slug}>
                        <td>
                          <strong>{v.name}</strong>
                          <br />
                          <small className="text-muted">{v.variant} · {v.year} · {v.fuel} · {v.transmission}</small>
                        </td>
                        <td>
                          <span className="badge-tag">
                            {v.ownership_type === "vendor" ? v.vendor_business_name || "Vendor" : "Company"}
                          </span>
                        </td>
                        <td>
                          <strong>{formatInr(v.dailyPrice)}</strong>
                          <br />
                          <small className="text-muted">{v.kmPerDay} km/d · ₹{v.extraKm}/km</small>
                        </td>
                        <td>
                          <span className={`status-badge status-${v.approval_status || "approved"}`}>
                            {v.approval_status || "approved"}
                          </span>
                        </td>
                        <td>
                          <button
                            className={`status-toggle-btn ${v.is_published !== false ? "is-active" : "is-inactive"}`}
                            onClick={() => handleToggleVehicleField(v.slug, "is_published", v.is_published !== false)}
                            type="button"
                          >
                            {v.is_published !== false ? "Published" : "Unpublished"}
                          </button>
                        </td>
                        <td>
                          <button
                            className={`status-toggle-btn ${v.is_available !== false ? "is-active" : "is-inactive"}`}
                            onClick={() => handleToggleVehicleField(v.slug, "is_available", v.is_available !== false)}
                            type="button"
                          >
                            {v.is_available !== false ? "Available" : "Inactive"}
                          </button>
                        </td>
                        <td>
                          <div className="price-display-group">
                            <button
                              className="icon-action-btn"
                              onClick={() => setEditingVehicle(v)}
                              title="Edit Vehicle Details"
                              type="button"
                            >
                              <Edit2 size={15} />
                            </button>
                            <button
                              className="icon-action-btn text-danger"
                              onClick={() => handleDeactivateVehicle(v.slug)}
                              title="Unpublish & Deactivate"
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

        {/* TAB 4: VENDORS & VEHICLE APPROVALS */}
        {activeTab === "vendors" && (
          <motion.div
            animate="animate"
            className="dash-view-content"
            exit="exit"
            initial="initial"
            key="admin-vendors"
            variants={tabContentVariants}
          >
            <div className="dash-card">
              <div className="dash-card-header">
                <div>
                  <h3>Vendor Applications &amp; Partners ({vendors.length})</h3>
                  <p className="text-muted">Review external fleet owners. Rejecting or suspending automatically unpublishes their vehicles.</p>
                </div>
              </div>
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Business &amp; Owner</th>
                      <th>Contact</th>
                      <th>City</th>
                      <th>Vehicles</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vendors.map((vn) => (
                      <tr key={vn.id}>
                        <td>
                          <strong>{vn.business_name}</strong>
                          <br />
                          <small className="text-muted">{vn.owner_name}</small>
                        </td>
                        <td>
                          <div>{vn.email}</div>
                          <small className="text-muted">{vn.phone}</small>
                        </td>
                        <td>{vn.city}, {vn.state}</td>
                        <td>{vn.vehicle_count || 0} ({vn.pending_vehicle_count || 0} pending)</td>
                        <td>
                          <span className={`status-badge status-${vn.status}`}>{vn.status}</span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                            {vn.status !== "approved" && (
                              <button
                                className="dash-action-btn"
                                onClick={() => handleVendorStatus(vn.id, "approved")}
                                type="button"
                              >
                                <CheckCircle2 size={13} /> Approve
                              </button>
                            )}
                            {vn.status !== "rejected" && (
                              <button
                                className="dash-action-btn"
                                onClick={() => handleVendorStatus(vn.id, "rejected")}
                                type="button"
                              >
                                Reject
                              </button>
                            )}
                            {vn.status === "approved" && (
                              <>
                                <button
                                  className="dash-action-btn"
                                  onClick={() => handleRecordVendorPayout(vn.id, vn.business_name)}
                                  type="button"
                                >
                                  Record Payout
                                </button>
                                <button
                                  className="dash-action-btn"
                                  onClick={() => handleVendorStatus(vn.id, "suspended")}
                                  type="button"
                                >
                                  Suspend
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {vendors.length === 0 && (
                      <tr>
                        <td colSpan={6} className="text-muted">No external vendor applications submitted yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="dash-card">
              <div className="dash-card-header">
                <div>
                  <h3>Vendor-Submitted Vehicle Review Queue ({vendorVehicles.length})</h3>
                  <p className="text-muted">Unapproved vehicles cannot appear in public listings or accept bookings.</p>
                </div>
              </div>
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Vehicle</th>
                      <th>Vendor</th>
                      <th>Daily Rate</th>
                      <th>Approval Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vendorVehicles.map((v) => (
                      <tr key={v.slug}>
                        <td><strong>{v.name}</strong> ({v.variant}, {v.year})</td>
                        <td>{v.vendor_business_name || "External Owner"}</td>
                        <td>{formatInr(v.dailyPrice)}</td>
                        <td><span className={`status-badge status-${v.approval_status}`}>{v.approval_status}</span></td>
                        <td>
                          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                            <button
                              className="dash-action-btn"
                              onClick={() => handleVehicleApproval(v.slug, "approved")}
                              type="button"
                            >
                              Approve &amp; Publish
                            </button>
                            <button
                              className="dash-action-btn"
                              onClick={() => handleVehicleApproval(v.slug, "rejected")}
                              type="button"
                            >
                              Reject
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {vendorVehicles.length === 0 && (
                      <tr>
                        <td colSpan={5} className="text-muted">No vendor vehicles awaiting review.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* TAB 5: CUSTOMERS */}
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
                <div>
                  <h3>Registered Customers Directory ({filteredCustomers.length})</h3>
                  <p className="text-muted">Real customer accounts from PostgreSQL. Passwords, tokens, and KYC files are never exposed.</p>
                </div>
              </div>

              <div className="admin-toolbar">
                <input
                  className="admin-search-input"
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Search customers by name, email, phone, or city..."
                  type="search"
                  value={customerSearch}
                />
              </div>

              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Contact</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Bookings</th>
                      <th>Total Spend</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCustomers.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <strong>{c.full_name}</strong>
                          <br />
                          <small className="text-muted">{c.city || "Lucknow"}, {c.state || "UP"}</small>
                        </td>
                        <td>
                          <div>{c.email}</div>
                          <small className="text-muted">{c.phone || "—"}</small>
                        </td>
                        <td><span className="badge-tag">{c.role || "customer"}</span></td>
                        <td>
                          <span className={`status-badge status-${c.account_status || "active"}`}>
                            {c.account_status || "active"}
                          </span>
                        </td>
                        <td>{c.booking_count || 0}</td>
                        <td><strong>{formatInr(c.total_spend)}</strong></td>
                        <td>
                          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                            <button
                              className="dash-action-btn"
                              onClick={() => handleViewCustomerBookings(c.id)}
                              type="button"
                            >
                              History
                            </button>
                            {c.id !== user.id && (
                              <button
                                className="dash-action-btn"
                                onClick={() => handleToggleCustomerStatus(c.id, c.account_status || "active")}
                                type="button"
                              >
                                {c.account_status === "suspended" ? "Reactivate" : "Suspend"}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filteredCustomers.length === 0 && (
                      <tr>
                        <td colSpan={7} className="text-muted">No matching customers found.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* TAB 6: REAL REVENUE & PAYMENT LEDGER */}
        {activeTab === "payments" && (
          <motion.div
            animate="animate"
            className="dash-view-content"
            exit="exit"
            initial="initial"
            key="admin-payments"
            variants={tabContentVariants}
          >
            <div className="dash-card">
              <div className="dash-card-header">
                <div>
                  <h3>Live Revenue &amp; Payment Summary</h3>
                  <p className="text-muted">Computed strictly from real non-cancelled PostgreSQL bookings.</p>
                </div>
                <BarChart3 size={20} className="text-gold" />
              </div>
              <div className="dash-stats-summary-box">
                <div className="summary-col">
                  <span>Total Non-Cancelled Value</span>
                  <strong>{formatInr(stats.totalRevenue)}</strong>
                </div>
                <div className="summary-col">
                  <span>Collected (Cash / Transfer)</span>
                  <strong className="text-success">{formatInr(stats.paidRevenue)}</strong>
                </div>
                <div className="summary-col">
                  <span>Pending Offline Collection</span>
                  <strong>{formatInr(stats.pendingRevenue)}</strong>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* TAB 7: TESTIMONIALS */}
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
                <h3>Guest Testimonials ({testimonials.length})</h3>
              </div>
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Quote</th>
                      <th>Service &amp; Location</th>
                      <th>Rating</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {testimonials.map((t) => (
                      <tr key={t.id}>
                        <td><strong>{t.customerName}</strong></td>
                        <td className="dash-testimonial-quote-cell">{t.quote}</td>
                        <td>{t.serviceCategory} · {t.location}</td>
                        <td>{t.rating} / 5 ★</td>
                        <td>
                          <div className="price-display-group">
                            <button
                              className="icon-action-btn"
                              onClick={() => {
                                setEditingTestimonial(t);
                                setShowTestimonialModal(true);
                              }}
                              title="Edit Review"
                              type="button"
                            >
                              <Edit2 size={15} />
                            </button>
                            <button
                              className="icon-action-btn text-danger"
                              onClick={async () => {
                                await fetch(`/api/testimonials/${t.id}`, {
                                  method: "DELETE",
                                  credentials: "include",
                                });
                                await loadAdminData();
                              }}
                              title="Delete Review"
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

        {/* TAB 8: REAL BUSINESS SETTINGS (pricing_config) */}
        {activeTab === "settings" && (
          <motion.div
            animate="animate"
            className="dash-view-content"
            exit="exit"
            initial="initial"
            key="admin-settings"
            variants={tabContentVariants}
          >
            <div className="dash-card">
              <div className="dash-card-header">
                <div>
                  <h3>Pricing &amp; Booking Policy Settings</h3>
                  <p className="text-muted">
                    Directly updates PostgreSQL <code>pricing_config</code>. Changes apply to new quotes &amp; bookings without altering past bookings.
                  </p>
                </div>
              </div>
              <form className="dash-form" onSubmit={handleSavePricingConfig}>
                <div className="dash-form-row">
                  <label>
                    <span>Tax Label</span>
                    <input
                      onChange={(e) => setPricingConfig({ ...pricingConfig, tax_label: e.target.value })}
                      required
                      value={pricingConfig.tax_label}
                    />
                  </label>
                  <label>
                    <span>Tax Rate (%)</span>
                    <input
                      max={100}
                      min={0}
                      onChange={(e) => setPricingConfig({ ...pricingConfig, tax_rate_percent: Number(e.target.value) })}
                      step="0.01"
                      type="number"
                      value={pricingConfig.tax_rate_percent}
                    />
                  </label>
                </div>
                <div className="dash-form-row">
                  <label>
                    <span>Airport Pickup Fee (₹)</span>
                    <input
                      min={0}
                      onChange={(e) => setPricingConfig({ ...pricingConfig, airport_pickup_fee: Number(e.target.value) })}
                      type="number"
                      value={pricingConfig.airport_pickup_fee}
                    />
                  </label>
                  <label>
                    <span>Outstation Drop Fee (₹)</span>
                    <input
                      min={0}
                      onChange={(e) => setPricingConfig({ ...pricingConfig, outstation_drop_fee: Number(e.target.value) })}
                      type="number"
                      value={pricingConfig.outstation_drop_fee}
                    />
                  </label>
                </div>
                <div className="dash-form-row">
                  <label>
                    <span>Grace Period (Hours, 0–12)</span>
                    <input
                      max={12}
                      min={0}
                      onChange={(e) => setPricingConfig({ ...pricingConfig, grace_period_hours: Number(e.target.value) })}
                      type="number"
                      value={pricingConfig.grace_period_hours}
                    />
                  </label>
                  <label>
                    <span>Turnaround Buffer Between Bookings (Hours, 0–24)</span>
                    <input
                      max={24}
                      min={0}
                      onChange={(e) =>
                        setPricingConfig({ ...pricingConfig, buffer_hours_between_bookings: Number(e.target.value) })
                      }
                      type="number"
                      value={pricingConfig.buffer_hours_between_bookings}
                    />
                  </label>
                </div>
                <div className="dash-form-row">
                  <label>
                    <span>Minimum Booking Duration (Hours)</span>
                    <input
                      min={1}
                      onChange={(e) => setPricingConfig({ ...pricingConfig, min_booking_hours: Number(e.target.value) })}
                      type="number"
                      value={pricingConfig.min_booking_hours}
                    />
                  </label>
                  <label>
                    <span>Maximum Booking Duration (Days)</span>
                    <input
                      min={1}
                      onChange={(e) => setPricingConfig({ ...pricingConfig, max_booking_days: Number(e.target.value) })}
                      type="number"
                      value={pricingConfig.max_booking_days}
                    />
                  </label>
                </div>
                <button className="button button--navy" disabled={savingSettings} type="submit">
                  {savingSettings ? "Saving Settings..." : "Save Business Settings"}
                </button>
              </form>
            </div>

            {/* PHASE 7: INTEGRATIONS HEALTH, RECENT PAYMENTS, PAYOUTS & NOTIFICATION LOGS */}
            <div className="dash-card" style={{ marginTop: "1.25rem" }}>
              <div className="dash-card-header">
                <div>
                  <h3>Integrations Health &amp; Configuration Status</h3>
                  <p className="text-muted">Live server capability flags (secrets are never exposed to the browser).</p>
                </div>
              </div>
              <div className="dash-stats-summary-box">
                <div className="summary-col">
                  <span>Razorpay Gateway</span>
                  <strong>
                    {integrationHealth?.integrations?.razorpay?.configured ? "Configured" : "Not Configured"}
                    {" · "}
                    {integrationHealth?.integrations?.razorpay?.webhookSecretConfigured ? "Webhook Ready" : "No Webhook Secret"}
                  </strong>
                </div>
                <div className="summary-col">
                  <span>Transactional Email (Resend)</span>
                  <strong>
                    {integrationHealth?.integrations?.email?.configured ? "Configured" : "Not Configured (Logging Skipped)"}
                  </strong>
                </div>
                <div className="summary-col">
                  <span>WhatsApp Notifications</span>
                  <strong>
                    {integrationHealth?.integrations?.whatsapp?.cloudApiConfigured ? "Cloud API Active" : "wa.me Fallback Active"}
                  </strong>
                </div>
              </div>
            </div>

            <div className="dash-card" style={{ marginTop: "1.25rem" }}>
              <div className="dash-card-header">
                <div>
                  <h3>Recent Online Payment Transactions ({integrationHealth?.recentPayments?.length || 0})</h3>
                  <p className="text-muted">Verified Razorpay orders, captures, failures, and refund references.</p>
                </div>
              </div>
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Booking Ref</th>
                      <th>Order / Payment ID</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>Refund ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(integrationHealth?.recentPayments || []).map((tx: any) => (
                      <tr key={tx.id}>
                        <td><code>{tx.booking_reference}</code></td>
                        <td>
                          <small>
                            {tx.provider_order_id || "—"}
                            {tx.provider_payment_id ? ` / ${tx.provider_payment_id}` : ""}
                          </small>
                        </td>
                        <td><strong>{formatInr((Number(tx.amount_paise) || 0) / 100)}</strong></td>
                        <td><span className="badge-tag">{tx.status}</span></td>
                        <td><code>{tx.provider_refund_id || "—"}</code></td>
                      </tr>
                    ))}
                    {(integrationHealth?.recentPayments || []).length === 0 && (
                      <tr><td colSpan={5} className="text-muted">No online payment transactions recorded yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="dash-card" style={{ marginTop: "1.25rem" }}>
              <div className="dash-card-header">
                <div>
                  <h3>Recent Vendor Payouts &amp; UTR Ledger ({integrationHealth?.recentPayouts?.length || 0})</h3>
                  <p className="text-muted">Manual admin-recorded settlements with bank UTR references.</p>
                </div>
              </div>
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Vendor</th>
                      <th>Amount</th>
                      <th>Method</th>
                      <th>UTR / Reference</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(integrationHealth?.recentPayouts || []).map((p: any) => (
                      <tr key={p.id}>
                        <td><strong>{p.vendor_name || "Partner"}</strong></td>
                        <td><strong>{formatInr(p.amount)}</strong></td>
                        <td>{p.payment_method}</td>
                        <td><code>{p.transaction_reference || "—"}</code></td>
                        <td><span className="badge-tag">{p.status}</span></td>
                      </tr>
                    ))}
                    {(integrationHealth?.recentPayouts || []).length === 0 && (
                      <tr><td colSpan={5} className="text-muted">No vendor payouts recorded yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="dash-card" style={{ marginTop: "1.25rem" }}>
              <div className="dash-card-header">
                <div>
                  <h3>Recent Notification Logs ({integrationHealth?.recentNotifications?.length || 0})</h3>
                  <p className="text-muted">Audit trail of email and WhatsApp delivery attempts.</p>
                </div>
              </div>
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Channel</th>
                      <th>Event</th>
                      <th>Recipient</th>
                      <th>Ref</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(integrationHealth?.recentNotifications || []).map((n: any) => (
                      <tr key={n.id}>
                        <td style={{ textTransform: "uppercase" }}>{n.channel}</td>
                        <td><code>{n.event_type}</code></td>
                        <td><small>{n.recipient}</small></td>
                        <td><small>{n.reference_id || "—"}</small></td>
                        <td>
                          <span className="badge-tag">{n.status}</span>
                          {n.error_message && (
                            <div className="text-muted" style={{ fontSize: "0.72rem" }}>{n.error_message}</div>
                          )}
                        </td>
                      </tr>
                    ))}
                    {(integrationHealth?.recentNotifications || []).length === 0 && (
                      <tr><td colSpan={5} className="text-muted">No notifications logged yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: BOOKING DETAILS */}
      <AnimatePresence>
        {selectedBooking && (
          <motion.div
            animate="animate"
            className="modal-backdrop"
            exit="exit"
            initial="initial"
            onClick={() => setSelectedBooking(null)}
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
                <h3>Booking {selectedBooking.booking_reference}</h3>
                <button className="modal-close-btn" onClick={() => setSelectedBooking(null)} type="button">×</button>
              </div>
              <div className="admin-detail-grid">
                <div className="admin-detail-item">
                  <span>Customer</span>
                  <strong>{selectedBooking.customer_name}</strong>
                </div>
                <div className="admin-detail-item">
                  <span>Contact</span>
                  <strong>{selectedBooking.customer_phone} · {selectedBooking.customer_email}</strong>
                </div>
                <div className="admin-detail-item">
                  <span>Vehicle</span>
                  <strong>{selectedBooking.vehicle_name}</strong>
                </div>
                <div className="admin-detail-item">
                  <span>Status / Payment</span>
                  <strong>{selectedBooking.status} · {selectedBooking.payment_status}</strong>
                </div>
                <div className="admin-detail-item admin-detail-item--full">
                  <span>Pickup Location &amp; Doorstep Address</span>
                  <strong>
                    {selectedBooking.pickup_location}
                    {selectedBooking.pickup_address ? ` — ${selectedBooking.pickup_address}` : ""}
                  </strong>
                </div>
                <div className="admin-detail-item admin-detail-item--full">
                  <span>Drop Location &amp; Doorstep Address</span>
                  <strong>
                    {selectedBooking.drop_location}
                    {selectedBooking.drop_address ? ` — ${selectedBooking.drop_address}` : ""}
                  </strong>
                </div>
                <div className="admin-detail-item">
                  <span>Schedule</span>
                  <strong>
                    {String(selectedBooking.pickup_date).slice(0, 10)} {selectedBooking.pickup_time} →{" "}
                    {String(selectedBooking.return_date).slice(0, 10)} {selectedBooking.return_time}
                  </strong>
                </div>
                <div className="admin-detail-item">
                  <span>Total Rental / Deposit</span>
                  <strong>
                    {formatInr(selectedBooking.total_rental_payable ?? selectedBooking.estimated_rental)} (Deposit:{" "}
                    {selectedBooking.security_deposit_note || "Manual"})
                  </strong>
                </div>
              </div>
              {selectedBooking.payment_status === "paid_online" && (
                <div style={{ marginTop: "1rem", display: "flex", justifyContent: "flex-end" }}>
                  <button
                    className="button button--outline button--sm"
                    disabled={refundingBookingId === selectedBooking.id}
                    onClick={() => handleRefundOnlineBooking(selectedBooking)}
                    type="button"
                  >
                    {refundingBookingId === selectedBooking.id ? "Initiating Refund…" : "Initiate Online Refund (Razorpay)"}
                  </button>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: CUSTOMER BOOKING HISTORY */}
      <AnimatePresence>
        {selectedCustomerHistory && (
          <motion.div
            animate="animate"
            className="modal-backdrop"
            exit="exit"
            initial="initial"
            onClick={() => setSelectedCustomerHistory(null)}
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
                <h3>{selectedCustomerHistory.customer.full_name} — Booking History</h3>
                <button className="modal-close-btn" onClick={() => setSelectedCustomerHistory(null)} type="button">×</button>
              </div>
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Ref</th>
                      <th>Vehicle</th>
                      <th>Dates</th>
                      <th>Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedCustomerHistory.bookings.map((b) => (
                      <tr key={b.id || b.booking_reference}>
                        <td><strong>{b.booking_reference}</strong></td>
                        <td>{b.vehicle_name}</td>
                        <td>{String(b.pickup_date).slice(0, 10)} → {String(b.return_date).slice(0, 10)}</td>
                        <td>{formatInr(b.total_rental_payable ?? b.estimated_rental)}</td>
                        <td><span className={`status-badge status-${b.status}`}>{b.status}</span></td>
                      </tr>
                    ))}
                    {selectedCustomerHistory.bookings.length === 0 && (
                      <tr>
                        <td colSpan={5} className="text-muted">No bookings recorded for this customer.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: ADD / EDIT VEHICLE */}
      <AnimatePresence>
        {(showAddModal || editingVehicle) && (
          <motion.div
            animate="animate"
            className="modal-backdrop"
            exit="exit"
            initial="initial"
            onClick={() => {
              setShowAddModal(false);
              setEditingVehicle(null);
            }}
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
                <h3>{editingVehicle ? `Edit ${editingVehicle.name}` : "Add New Fleet Vehicle"}</h3>
                <button
                  className="modal-close-btn"
                  onClick={() => {
                    setShowAddModal(false);
                    setEditingVehicle(null);
                  }}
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
                    name: String(fd.get("name") || "").trim(),
                    variant: String(fd.get("variant") || "").trim(),
                    year: Number(fd.get("year")),
                    category: String(fd.get("category") || "SUV & Family"),
                    body_type: String(fd.get("body_type") || "SUV"),
                    fuel: String(fd.get("fuel") || "Diesel"),
                    transmission: String(fd.get("transmission") || "Automatic"),
                    seats: Number(fd.get("seats")),
                    daily_price: Number(fd.get("daily_price")),
                    km_per_day: Number(fd.get("km_per_day")) || 220,
                    extra_km_rate: Number(fd.get("extra_km_rate")) || 20,
                    deposit_note: String(fd.get("deposit_note") || "To be discussed manually").trim(),
                    image_primary: String(fd.get("image_primary") || "").trim() || undefined,
                  };
                  const url = editingVehicle ? `/api/vehicles/${encodeURIComponent(editingVehicle.slug)}` : "/api/vehicles";
                  const method = editingVehicle ? "PUT" : "POST";
                  const res = await fetch(url, {
                    method,
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                  });
                  const data = await res.json().catch(() => null);
                  if (!res.ok) {
                    showToast(data?.error || "Unable to save vehicle.", "error");
                    return;
                  }
                  showToast(editingVehicle ? "Vehicle updated." : "Vehicle added to fleet.");
                  setShowAddModal(false);
                  setEditingVehicle(null);
                  await loadAdminData();
                }}
              >
                <div className="form-grid-2">
                  <label>
                    <span>Vehicle Name</span>
                    <input defaultValue={editingVehicle?.name || ""} name="name" required />
                  </label>
                  <label>
                    <span>Variant</span>
                    <input defaultValue={editingVehicle?.variant || ""} name="variant" required />
                  </label>
                  <label>
                    <span>Model Year</span>
                    <input defaultValue={editingVehicle?.year || 2025} name="year" required type="number" />
                  </label>
                  <label>
                    <span>Daily Price (₹)</span>
                    <input defaultValue={editingVehicle?.dailyPrice || 5000} min={1} name="daily_price" required type="number" />
                  </label>
                  <label>
                    <span>Included KM / Day</span>
                    <input defaultValue={editingVehicle?.kmPerDay || 220} min={50} name="km_per_day" required type="number" />
                  </label>
                  <label>
                    <span>Extra KM Rate (₹)</span>
                    <input defaultValue={editingVehicle?.extraKm || 20} min={0} name="extra_km_rate" required type="number" />
                  </label>
                  <label>
                    <span>Category</span>
                    <select defaultValue={editingVehicle?.category || "SUV & Family"} name="category">
                      <option value="Luxury">Luxury</option>
                      <option value="SUV & Family">SUV &amp; Family</option>
                    </select>
                  </label>
                  <label>
                    <span>Body Type</span>
                    <select defaultValue={editingVehicle?.bodyType || "SUV"} name="body_type">
                      <option value="Luxury">Luxury</option>
                      <option value="SUV">SUV</option>
                      <option value="Sedan">Sedan</option>
                      <option value="MUV">MUV</option>
                      <option value="Hatchback">Hatchback</option>
                    </select>
                  </label>
                  <label>
                    <span>Fuel</span>
                    <select defaultValue={editingVehicle?.fuel || "Diesel"} name="fuel">
                      <option value="Diesel">Diesel</option>
                      <option value="Petrol">Petrol</option>
                    </select>
                  </label>
                  <label>
                    <span>Transmission</span>
                    <select defaultValue={editingVehicle?.transmission || "Automatic"} name="transmission">
                      <option value="Automatic">Automatic</option>
                      <option value="Manual">Manual</option>
                    </select>
                  </label>
                  <label>
                    <span>Seats</span>
                    <select defaultValue={editingVehicle?.seats || 5} name="seats">
                      <option value="4">4 Seats</option>
                      <option value="5">5 Seats</option>
                      <option value="6">6 Seats</option>
                      <option value="7">7 Seats</option>
                    </select>
                  </label>
                  <label>
                    <span>Deposit Note</span>
                    <input defaultValue={editingVehicle?.deposit || "To be discussed manually"} name="deposit_note" />
                  </label>
                </div>
                <label>
                  <span>Primary Image Path / URL</span>
                  <input
                    defaultValue={editingVehicle?.image_primary || ""}
                    name="image_primary"
                    placeholder="/images/vehicles/.../primary.jpg"
                  />
                </label>
                <div className="modal-actions">
                  <button
                    className="button button--outline"
                    onClick={() => {
                      setShowAddModal(false);
                      setEditingVehicle(null);
                    }}
                    type="button"
                  >
                    Cancel
                  </button>
                  <button className="button button--navy" type="submit">
                    {editingVehicle ? "Save Changes" : "Add Vehicle"}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: ADD / EDIT TESTIMONIAL */}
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
                <h3>{editingTestimonial ? "Edit Guest Testimonial" : "Add Guest Testimonial"}</h3>
                <button className="modal-close-btn" onClick={() => setShowTestimonialModal(false)} type="button">×</button>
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
                    rating: Number(fd.get("rating") || 5),
                    quote: String(fd.get("quote") || "").trim(),
                    verifiedBooking: fd.get("verifiedBooking") === "on",
                    isSample: false,
                  };
                  const url = editingTestimonial ? `/api/testimonials/${editingTestimonial.id}` : "/api/testimonials";
                  const method = editingTestimonial ? "PUT" : "POST";
                  const res = await fetch(url, {
                    method,
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                  });
                  if (!res.ok) {
                    showToast("Unable to save testimonial.", "error");
                    return;
                  }
                  setShowTestimonialModal(false);
                  await loadAdminData();
                }}
              >
                <div className="form-grid-2">
                  <label>
                    <span>Customer Name</span>
                    <input defaultValue={editingTestimonial?.customerName || ""} name="customerName" required />
                  </label>
                  <label>
                    <span>Service Category</span>
                    <input defaultValue={editingTestimonial?.serviceCategory || "Luxury Chauffeur"} name="serviceCategory" required />
                  </label>
                  <label>
                    <span>Location</span>
                    <input defaultValue={editingTestimonial?.location || "Gomti Nagar, Lucknow"} name="location" required />
                  </label>
                  <label>
                    <span>Rating</span>
                    <select defaultValue={editingTestimonial?.rating || 5} name="rating">
                      <option value="5">5 Stars</option>
                      <option value="4">4 Stars</option>
                    </select>
                  </label>
                </div>
                <label>
                  <span>Quote</span>
                  <textarea defaultValue={editingTestimonial?.quote || ""} name="quote" required rows={3} />
                </label>
                <div className="modal-actions">
                  <button className="button button--outline" onClick={() => setShowTestimonialModal(false)} type="button">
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
