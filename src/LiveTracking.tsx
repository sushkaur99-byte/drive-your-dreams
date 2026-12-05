import { useCallback, useEffect, useRef, useState } from "react";
import {
  Navigation,
  RefreshCw,
  ShieldCheck,
  Radio,
  AlertTriangle,
  Clock,
} from "lucide-react";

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

type CustomerActiveRide = {
  bookingId: string;
  bookingReference: string;
  vehicleName: string;
  pickupLocation: string;
  dropLocation: string;
  pickupDate: string;
  returnDate: string;
  pickupTime: string;
  returnTime: string;
  session: {
    id: string;
    status: string;
    consentStatus: "pending" | "granted" | "denied";
    consentGrantedAt: string | null;
    startedAt: string;
    lastLat: number | null;
    lastLng: number | null;
    lastAccuracyM: number | null;
    lastPingAt: string | null;
    retentionDays: number;
    signalStatus: SignalStatus;
  } | null;
};

type PendingHandoverRide = {
  bookingId: string;
  bookingReference: string;
  vehicleName: string;
  pickupLocation: string;
  dropLocation: string;
  pickupDate: string;
  returnDate: string;
  pickupTime: string;
  returnTime: string;
  session: {
    id: string;
    status: string;
    consentStatus: "pending" | "granted" | "denied";
    handoverInitiatedAt: string | null;
    retentionDays: number;
    signalStatus: SignalStatus;
  };
};

const CLIENT_PING_INTERVAL_MS = 10_000;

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

// ============================================================================
// 1. CUSTOMER PORTAL LIVE LOCATION SHARING CARD
// ============================================================================

export function CustomerLiveTrackingCard() {
  const [pendingHandovers, setPendingHandovers] = useState<PendingHandoverRide[]>([]);
  const [activeRides, setActiveRides] = useState<CustomerActiveRide[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retentionDays, setRetentionDays] = useState(30);
  const [consentChecked, setConsentChecked] = useState(false);
  const [handoverConsentChecked, setHandoverConsentChecked] = useState(false);
  const [activatingBookingId, setActivatingBookingId] = useState<string | null>(null);
  const [sharingBookingId, setSharingBookingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastSentAt, setLastSentAt] = useState<string | null>(null);
  const [lastAccuracy, setLastAccuracy] = useState<number | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const lastPingSentMsRef = useRef<number>(0);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const sharingIdRef = useRef<string | null>(null);

  const stopWatching = useCallback((reason?: string) => {
    if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
    sharingIdRef.current = null;
    setSharingBookingId(null);
    if (reason) setStatusMessage(reason);
  }, []);

  const loadActiveRides = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    try {
      const res = await fetch("/api/customer/tracking/active", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setLoadError(
          errData?.error || `Unable to check active ride tracking status (HTTP ${res.status}).`
        );
        return;
      }
      const data = await res.json();
      const pending: PendingHandoverRide[] = Array.isArray(data.pendingHandovers) ? data.pendingHandovers : [];
      const rides: CustomerActiveRide[] = Array.isArray(data.activeRides) ? data.activeRides : [];
      setPendingHandovers(pending);
      setActiveRides(rides);
      setLoadError(null);
      if (data.retentionDays) setRetentionDays(Number(data.retentionDays));

      // If the currently tracked ride is no longer active, stop GPS immediately
      if (sharingIdRef.current && !rides.some((r) => r.bookingId === sharingIdRef.current)) {
        stopWatching("Ride completed — live location sharing stopped automatically.");
      }
    } catch {
      setLoadError("Unable to reach server to check active ride tracking status.");
    } finally {
      if (isInitial) setLoading(false);
    }
  }, [stopWatching]);

  useEffect(() => {
    loadActiveRides(true);
    const timer = window.setInterval(() => loadActiveRides(false), 15_000);
    return () => {
      window.clearInterval(timer);
      stopWatching();
    };
  }, [loadActiveRides, stopWatching]);

  const sendPositionPing = useCallback(
    async (bookingId: string, pos: GeolocationPosition, force = false) => {
      const now = Date.now();
      if (!force && now - lastPingSentMsRef.current < CLIENT_PING_INTERVAL_MS) return;
      lastPingSentMsRef.current = now;

      try {
        const res = await fetch(`/api/customer/tracking/${encodeURIComponent(bookingId)}/ping`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            speed: pos.coords.speed,
            heading: pos.coords.heading,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 409 || data?.trackingActive === false) {
          stopWatching("Ride ended — live location sharing stopped automatically.");
          loadActiveRides();
          return;
        }
        if (!res.ok) {
          setErrorMessage(data?.error || "Unable to send location update.");
          return;
        }
        setErrorMessage(null);
        setLastSentAt(data.lastPingAt || new Date().toISOString());
        setLastAccuracy(Math.round(pos.coords.accuracy));
      } catch {
        setErrorMessage("Network temporarily unavailable — will retry automatically when connection resumes.");
      }
    },
    [loadActiveRides, stopWatching]
  );

  // Resume GPS immediately when customer unlocks phone or returns to browser tab
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible" && sharingIdRef.current && navigator.geolocation) {
        const activeId = sharingIdRef.current;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            sendPositionPing(activeId, pos, true);
          },
          () => {},
          { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 }
        );
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [sendPositionPing]);

  const beginContinuousWatch = useCallback(
    async (bookingId: string) => {
      try {
        const navWithWake = navigator as Navigator & {
          wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
        };
        if (navWithWake.wakeLock) {
          wakeLockRef.current = await navWithWake.wakeLock.request("screen");
        }
      } catch {
        // Optional enhancement
      }

      stopWatching();
      sharingIdRef.current = bookingId;
      setSharingBookingId(bookingId);
      setStatusMessage("Sharing live ride location with Drive Your Dreams Admin.");

      const watchId = navigator.geolocation.watchPosition(
        (pos) => {
          setStatusMessage("Sharing live ride location with Drive Your Dreams Admin.");
          sendPositionPing(bookingId, pos);
        },
        async (geoErr) => {
          if (geoErr.code === geoErr.PERMISSION_DENIED) {
            stopWatching();
            setErrorMessage(
              "Location permission was denied. Please allow location access in your browser settings and try again."
            );
            await fetch(`/api/customer/tracking/${encodeURIComponent(bookingId)}/consent`, {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ consentStatus: "denied" }),
            }).catch(() => {});
            loadActiveRides(false);
          } else {
            setErrorMessage("GPS signal is weak — move to an open area or keep this page open.");
          }
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
      );
      watchIdRef.current = watchId;
    },
    [loadActiveRides, sendPositionPing, stopWatching]
  );

  // Mandatory Ride-Start Handover Activation: requires consent + first valid GPS fix before booking becomes ACTIVE
  const handleActivateWithLocation = async (handover: PendingHandoverRide) => {
    setErrorMessage(null);
    setStatusMessage(null);

    if (!handoverConsentChecked) {
      setErrorMessage("Please confirm the consent checkbox before enabling live location to start your ride.");
      return;
    }
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setErrorMessage("Your browser does not support GPS location sharing. Your ride cannot start without live location.");
      return;
    }

    setActivatingBookingId(handover.bookingId);
    setStatusMessage("Requesting GPS permission and capturing your initial location...");

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await fetch(`/api/customer/tracking/${encodeURIComponent(handover.bookingId)}/activate`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              consentGranted: true,
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
              speed: pos.coords.speed,
              heading: pos.coords.heading,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            setActivatingBookingId(null);
            setStatusMessage(null);
            setErrorMessage(data?.error || "Unable to activate ride. Booking remains Confirmed.");
            return;
          }
          setActivatingBookingId(null);
          setLastSentAt(data.session?.lastPingAt || new Date().toISOString());
          setLastAccuracy(Math.round(pos.coords.accuracy));
          await loadActiveRides(false);
          await beginContinuousWatch(handover.bookingId);
        } catch {
          setActivatingBookingId(null);
          setStatusMessage(null);
          setErrorMessage("Network error while activating ride. Booking remains Confirmed — please retry.");
        }
      },
      async (geoErr) => {
        setActivatingBookingId(null);
        setStatusMessage(null);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setErrorMessage(
            "Location permission was denied. Your booking remains Confirmed and the ride has NOT started. Please allow GPS access in your browser settings and tap Retry."
          );
          await fetch(`/api/customer/tracking/${encodeURIComponent(handover.bookingId)}/consent`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ consentStatus: "denied" }),
          }).catch(() => {});
        } else {
          setErrorMessage(
            "Unable to obtain a valid GPS fix right now. Your booking remains Confirmed — move to an open area and tap Retry."
          );
        }
        loadActiveRides(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const handleStartSharing = async (ride: CustomerActiveRide) => {
    setErrorMessage(null);
    setStatusMessage(null);

    if (!consentChecked && ride.session?.consentStatus !== "granted") {
      setErrorMessage("Please confirm the consent checkbox before enabling live location sharing.");
      return;
    }
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setErrorMessage("Your browser does not support GPS location sharing.");
      return;
    }

    try {
      const consentRes = await fetch(`/api/customer/tracking/${encodeURIComponent(ride.bookingId)}/consent`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consentStatus: "granted" }),
      });
      const consentData = await consentRes.json().catch(() => ({}));
      if (!consentRes.ok) {
        setErrorMessage(consentData?.error || "Unable to start location sharing for this ride.");
        if (consentRes.status === 409) loadActiveRides(false);
        return;
      }
    } catch {
      setErrorMessage("Unable to reach server to start tracking.");
      return;
    }

    await beginContinuousWatch(ride.bookingId);
  };

  if (loading) {
    return (
      <div className="tracking-customer-card tracking-customer-card--loading" role="status">
        <div className="tracking-customer-title">
          <Radio size={16} />
          <span style={{ fontSize: "0.86rem", color: "#5C4D3E" }}>
            Checking active ride live-location status...
          </span>
        </div>
      </div>
    );
  }

  if (loadError && activeRides.length === 0 && pendingHandovers.length === 0) {
    return (
      <div className="tracking-customer-card" role="alert">
        <div className="tracking-customer-head">
          <div className="tracking-customer-title">
            <AlertTriangle size={17} />
            <div>
              <h4>Live Ride Location Tracking</h4>
              <p>{loadError}</p>
            </div>
          </div>
          <button
            className="dash-action-btn"
            onClick={() => loadActiveRides(true)}
            type="button"
          >
            <RefreshCw size={13} /> Retry
          </button>
        </div>
      </div>
    );
  }

  if (pendingHandovers.length > 0) {
    const handover = pendingHandovers[0];
    const isActivating = activatingBookingId === handover.bookingId;
    return (
      <div
        className="tracking-customer-card tracking-customer-card--handover"
        role="region"
        aria-label="Mandatory Ride-Start Location Verification"
      >
        <div className="tracking-customer-head">
          <div className="tracking-customer-title">
            <ShieldCheck size={19} />
            <div>
              <h4>Action Required: Enable Live Location to Start Your Ride</h4>
              <p>
                Pending Handover: <strong>{handover.vehicleName}</strong> ({handover.bookingReference})
              </p>
            </div>
          </div>
          <span className="tracking-pill tracking-pill--awaiting_consent">
            Awaiting GPS Permission
          </span>
        </div>

        <p className="tracking-disclosure">
          Drive Your Dreams has initiated vehicle handover. For vehicle safety and concierge support,{" "}
          <strong>live GPS location sharing is mandatory before your booking can become Active</strong>. Tracking
          continues only until your ride is officially completed, and location history is automatically deleted after{" "}
          {retentionDays} days.
        </p>

        <label className="tracking-consent-check">
          <input
            type="checkbox"
            checked={handoverConsentChecked}
            onChange={(e) => {
              setHandoverConsentChecked(e.target.checked);
              setErrorMessage(null);
            }}
          />
          <span>
            I explicitly consent to share my device&apos;s live GPS location with Drive Your Dreams from handover until
            booking <strong>{handover.bookingReference}</strong> is completed.
          </span>
        </label>

        <div className="tracking-customer-actions">
          <button
            className="button button--gold"
            disabled={isActivating}
            onClick={() => handleActivateWithLocation(handover)}
            type="button"
          >
            <Navigation size={15} />{" "}
            {isActivating ? "Verifying GPS & Starting Ride..." : "Enable Live Location & Start Ride"}
          </button>
        </div>

        {statusMessage && <p className="tracking-status-msg">{statusMessage}</p>}
        {errorMessage && (
          <p className="tracking-error-msg" role="alert">
            {errorMessage}
          </p>
        )}
      </div>
    );
  }

  if (activeRides.length === 0) {
    return null;
  }

  const ride = activeRides[0];
  const isSharing = sharingBookingId === ride.bookingId;
  const alreadyConsented = ride.session?.consentStatus === "granted";

  return (
    <div className="tracking-customer-card" role="region" aria-label="Live Ride Location Sharing">
      <div className="tracking-customer-head">
        <div className="tracking-customer-title">
          <Radio size={18} className={isSharing ? "tracking-pulse-icon" : ""} />
          <div>
            <h4>Live Ride Location Sharing</h4>
            <p>
              Active Ride: <strong>{ride.vehicleName}</strong> ({ride.bookingReference})
            </p>
          </div>
        </div>
        <span className={`tracking-pill ${isSharing ? "tracking-pill--live" : "tracking-pill--pending"}`}>
          {isSharing ? "Sharing Live" : "Ready to Share"}
        </span>
      </div>

      <p className="tracking-disclosure">
        Your ride is officially active. Share your live GPS location with the Drive Your Dreams operations team for
        safety and concierge support. Tracking stops automatically the moment your ride is completed, and location
        history is automatically deleted after {retentionDays} days.
      </p>

      {!isSharing && !alreadyConsented && (
        <label className="tracking-consent-check">
          <input
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => {
              setConsentChecked(e.target.checked);
              setErrorMessage(null);
            }}
          />
          <span>
            I explicitly consent to share my device&apos;s live GPS location with Drive Your Dreams only while booking{" "}
            <strong>{ride.bookingReference}</strong> is active.
          </span>
        </label>
      )}

      <div className="tracking-customer-actions">
        {!isSharing ? (
          <button
            className="button button--gold"
            onClick={() => handleStartSharing(ride)}
            type="button"
          >
            <Navigation size={15} /> Enable Live Location
          </button>
        ) : (
          <button
            className="button button--outline"
            onClick={() => stopWatching("Live location sharing paused on this device.")}
            type="button"
          >
            Pause Sharing
          </button>
        )}
        {lastSentAt && (
          <span className="tracking-meta-note">
            <Clock size={13} /> Last sent: {formatRelativeTime(lastSentAt)}
            {lastAccuracy !== null ? ` (±${lastAccuracy}m)` : ""}
          </span>
        )}
      </div>

      {isSharing && (
        <p className="tracking-bg-note">
          <AlertTriangle size={13} /> Keep this browser tab open during your trip. Mobile browsers automatically pause
          GPS updates when your phone is locked or switched to another app, and resume when you return.
        </p>
      )}

      {statusMessage && <p className="tracking-status-msg">{statusMessage}</p>}
      {errorMessage && (
        <p className="tracking-error-msg" role="alert">
          {errorMessage}
        </p>
      )}
    </div>
  );
}
