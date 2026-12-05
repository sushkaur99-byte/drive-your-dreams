import { useCallback, useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapPin, RefreshCw, ShieldCheck, Phone, Car } from "lucide-react";

type SignalState =
  | "live"
  | "stale"
  | "paused"
  | "awaiting_consent"
  | "awaiting_signal"
  | "denied"
  | "stopped";

type SignalStatus = {
  state: SignalState;
  label: string;
  detail: string;
  ageSeconds: number | null;
};

type AdminPendingHandover = {
  bookingId: string;
  bookingReference: string;
  vehicleName: string;
  customerName: string;
  customerPhone: string;
  consentStatus: "pending" | "granted" | "denied";
  handoverInitiatedAt: string | null;
  signalStatus: SignalStatus;
};

type AdminActiveRide = {
  bookingId: string;
  bookingReference: string;
  vehicleName: string;
  customerName: string;
  customerPhone: string;
  pickupLocation: string;
  dropLocation: string;
  pickupDate: string;
  returnDate: string;
  pickupTime: string;
  returnTime: string;
  consentStatus: "pending" | "granted" | "denied";
  consentGrantedAt: string | null;
  startedAt: string | null;
  lastLat: number | null;
  lastLng: number | null;
  lastAccuracyM: number | null;
  lastSpeedMps: number | null;
  lastHeading: number | null;
  lastPingAt: string | null;
  retentionDays: number;
  signalStatus: SignalStatus;
};

type TrailPoint = {
  lat: number;
  lng: number;
  accuracyM: number | null;
  speedMps: number | null;
  heading: number | null;
  recordedAt: string;
};

const LUCKNOW_CENTER: [number, number] = [26.8467, 80.9462];
const ADMIN_POLL_INTERVAL_MS = 15_000;

function formatRelativeTime(iso: string | null): string {
  if (!iso) return "No signal yet";
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "—";
  const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.round(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  return `${hrs}h ago`;
}

export function AdminLiveTrackingPanel({
  initialBookingId = null,
}: {
  initialBookingId?: string | null;
}) {
  const [activeRides, setActiveRides] = useState<AdminActiveRide[]>([]);
  const [pendingHandovers, setPendingHandovers] = useState<AdminPendingHandover[]>([]);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(initialBookingId);
  const [trail, setTrail] = useState<TrailPoint[]>([]);
  const [retentionDays, setRetentionDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const polylineRef = useRef<L.Polyline | null>(null);

  useEffect(() => {
    if (initialBookingId) setSelectedBookingId(initialBookingId);
  }, [initialBookingId]);

  const fetchActiveRides = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/tracking/active", { credentials: "include" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d?.error || "Unable to load live tracking sessions.");
        setLoading(false);
        return;
      }
      const data = await res.json();
      const rides: AdminActiveRide[] = Array.isArray(data.activeRides) ? data.activeRides : [];
      const pending: AdminPendingHandover[] = Array.isArray(data.pendingHandovers) ? data.pendingHandovers : [];
      setActiveRides(rides);
      setPendingHandovers(pending);
      if (data.retentionDays) setRetentionDays(Number(data.retentionDays));
      setLastRefreshedAt(new Date().toISOString());
      setError(null);
      setSelectedBookingId((curr) => {
        if (curr && rides.some((r) => r.bookingId === curr)) return curr;
        return rides[0]?.bookingId || null;
      });
    } catch {
      setError("Network error while loading live tracking.");
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchSelectedTrail = useCallback(async (bookingId: string | null) => {
    if (!bookingId) {
      setTrail([]);
      return;
    }
    try {
      const res = await fetch(`/api/admin/tracking/${encodeURIComponent(bookingId)}`, {
        credentials: "include",
      });
      if (!res.ok) {
        setTrail([]);
        return;
      }
      const data = await res.json();
      setTrail(Array.isArray(data.trail) ? data.trail : []);
    } catch {
      // Keep last known trail on transient error
    }
  }, []);

  // Single visibility-aware polling loop (pauses when browser tab is hidden)
  useEffect(() => {
    fetchActiveRides();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchActiveRides();
      }
    }, ADMIN_POLL_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        fetchActiveRides();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [fetchActiveRides]);

  // Only fetch route trail when an active ride is selected (and pause when tab hidden)
  useEffect(() => {
    if (!selectedBookingId) {
      setTrail([]);
      return;
    }
    fetchSelectedTrail(selectedBookingId);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchSelectedTrail(selectedBookingId);
      }
    }, ADMIN_POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [selectedBookingId, fetchSelectedTrail]);

  const selectedRide = activeRides.find((r) => r.bookingId === selectedBookingId) || null;

  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: LUCKNOW_CENTER,
      zoom: 12,
      zoomControl: true,
    });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      accuracyCircleRef.current = null;
      polylineRef.current = null;
    };
  }, [activeRides.length > 0]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }
    if (accuracyCircleRef.current) {
      accuracyCircleRef.current.remove();
      accuracyCircleRef.current = null;
    }
    if (polylineRef.current) {
      polylineRef.current.remove();
      polylineRef.current = null;
    }

    if (!selectedRide || selectedRide.lastLat === null || selectedRide.lastLng === null) {
      return;
    }

    const pos: [number, number] = [selectedRide.lastLat, selectedRide.lastLng];

    if (trail.length > 1) {
      const latlngs: [number, number][] = trail.map((p) => [p.lat, p.lng]);
      polylineRef.current = L.polyline(latlngs, {
        color: "#7A2330",
        weight: 4,
        opacity: 0.8,
      }).addTo(map);
    }

    if (selectedRide.lastAccuracyM && selectedRide.lastAccuracyM > 0) {
      accuracyCircleRef.current = L.circle(pos, {
        radius: Math.min(selectedRide.lastAccuracyM, 1000),
        color: "#78634D",
        fillColor: "#D0B99B",
        fillOpacity: 0.22,
        weight: 1.5,
      }).addTo(map);
    }

    markerRef.current = L.circleMarker(pos, {
      radius: 9,
      color: "#FFFFFF",
      weight: 3,
      fillColor: "#29231E",
      fillOpacity: 1,
    })
      .bindPopup(
        `<strong>${selectedRide.vehicleName}</strong><br/>${selectedRide.customerName} (${selectedRide.bookingReference})<br/>${selectedRide.signalStatus.label}`
      )
      .addTo(map);

    map.setView(pos, Math.max(map.getZoom(), 14), { animate: true });
    window.setTimeout(() => map.invalidateSize(), 150);
  }, [selectedRide, trail]);

  const handleRecenter = () => {
    if (mapRef.current && selectedRide && selectedRide.lastLat !== null && selectedRide.lastLng !== null) {
      mapRef.current.setView([selectedRide.lastLat, selectedRide.lastLng], 15, { animate: true });
    }
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([fetchActiveRides(), fetchSelectedTrail(selectedBookingId)]);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="admin-tracking-shell">
      <div className="admin-tracking-banner">
        <div>
          <h3>Active Ride Live Location Monitor</h3>
          <p className="text-muted">
            Authorized Admin view only. Tracking starts automatically when a booking is marked <strong>Active</strong>{" "}
            and terminates automatically upon <strong>Completion</strong>. Location history is retained for{" "}
            <strong>{retentionDays} days</strong>.
          </p>
        </div>
        <div className="admin-tracking-actions">
          <button
            className="dash-action-btn"
            disabled={refreshing}
            onClick={handleManualRefresh}
            type="button"
          >
            <RefreshCw size={14} /> {refreshing ? "Refreshing..." : "Refresh"}
          </button>
          {lastRefreshedAt && (
            <span className="text-muted" style={{ fontSize: "0.78rem" }}>
              Synced {formatRelativeTime(lastRefreshedAt)}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="tracking-error-msg" role="alert">
          {error}
        </div>
      )}

      {pendingHandovers.length > 0 && (
        <div className="dash-card" style={{ padding: "1rem 1.2rem" }}>
          <h4 style={{ margin: "0 0 0.55rem", fontSize: "0.95rem" }}>
            Pending Handovers — Awaiting Customer GPS ({pendingHandovers.length})
          </h4>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            {pendingHandovers.map((p) => (
              <div
                key={p.bookingId}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "0.5rem",
                  padding: "0.6rem 0.75rem",
                  background: "#FAF6F0",
                  border: "1px solid #E8D9C5",
                  borderRadius: "0.6rem",
                }}
              >
                <div>
                  <strong>{p.bookingReference}</strong> · {p.vehicleName} · {p.customerName} ({p.customerPhone})
                  <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                    {p.signalStatus.detail}
                  </div>
                </div>
                <span className={`tracking-pill tracking-pill--${p.signalStatus.state}`}>
                  {p.signalStatus.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="dash-card">
          <p className="text-muted">Loading active ride tracking sessions...</p>
        </div>
      ) : activeRides.length === 0 ? (
        <div className="dash-card tracking-empty-state">
          <ShieldCheck size={32} />
          <h4>No Active Rides Currently in Progress</h4>
          <p className="text-muted">
            Customers are never tracked before a ride starts or after it completes. To begin live tracking, open the{" "}
            <strong>Bookings</strong> tab and click <strong>Initiate Handover</strong> on a confirmed booking.
          </p>
        </div>
      ) : (
        <div className="admin-tracking-grid">
          <div className="admin-tracking-list">
            {activeRides.map((ride) => {
              const isSelected = ride.bookingId === selectedBookingId;
              return (
                <button
                  className={`admin-tracking-ride-btn ${isSelected ? "is-selected" : ""}`}
                  key={ride.bookingId}
                  onClick={() => setSelectedBookingId(ride.bookingId)}
                  type="button"
                >
                  <div className="admin-tracking-ride-top">
                    <strong>{ride.bookingReference}</strong>
                    <span className={`tracking-pill tracking-pill--${ride.signalStatus.state}`}>
                      {ride.signalStatus.label}
                    </span>
                  </div>
                  <div className="admin-tracking-ride-meta">
                    <span>
                      <Car size={13} /> {ride.vehicleName}
                    </span>
                    <span>
                      <Phone size={13} /> {ride.customerName} · {ride.customerPhone}
                    </span>
                  </div>
                  <small className="text-muted">{ride.signalStatus.detail}</small>
                </button>
              );
            })}
          </div>

          <div className="admin-tracking-map-card">
            {selectedRide && (
              <div className="admin-tracking-map-header">
                <div>
                  <h4>
                    {selectedRide.vehicleName} · {selectedRide.bookingReference}
                  </h4>
                  <p className="text-muted">
                    {selectedRide.customerName} ({selectedRide.customerPhone}) · {selectedRide.signalStatus.detail}
                  </p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <span className={`tracking-pill tracking-pill--${selectedRide.signalStatus.state}`}>
                    {selectedRide.signalStatus.label}
                  </span>
                  {selectedRide.lastLat !== null && (
                    <button className="dash-action-btn" onClick={handleRecenter} type="button">
                      <MapPin size={13} /> Recenter
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="admin-tracking-map-canvas" ref={mapContainerRef} />

            {selectedRide && (
              <div className="admin-tracking-map-footer">
                {selectedRide.lastLat !== null && selectedRide.lastLng !== null ? (
                  <>
                    <span>
                      Coordinates: <strong>{selectedRide.lastLat.toFixed(5)}, {selectedRide.lastLng.toFixed(5)}</strong>
                    </span>
                    <span>
                      Accuracy: <strong>{selectedRide.lastAccuracyM ? `±${Math.round(selectedRide.lastAccuracyM)}m` : "—"}</strong>
                    </span>
                    <span>
                      Trail Points: <strong>{trail.length}</strong>
                    </span>
                  </>
                ) : (
                  <span className="text-muted">
                    No GPS fix received yet. The customer must grant location permission in their Customer Portal while
                    the ride is active.
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
