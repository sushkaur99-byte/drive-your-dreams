export const LOCATION_RETENTION_DAYS = 30;
export const MIN_PING_INTERVAL_MS = 4000;
export const LIVE_SIGNAL_THRESHOLD_SEC = 45;
export const STALE_SIGNAL_THRESHOLD_SEC = 180;

export function validateLocationPayload(body = {}) {
  const lat = Number(body.latitude);
  const lng = Number(body.longitude);

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { valid: false, error: "Invalid latitude. Must be between -90 and 90." };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { valid: false, error: "Invalid longitude. Must be between -180 and 180." };
  }

  const parseOptional = (raw, min, max) => {
    if (raw === undefined || raw === null || raw === "") return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) return null;
    return Math.round(n * 100) / 100;
  };

  return {
    valid: true,
    latitude: Math.round(lat * 1_000_000) / 1_000_000,
    longitude: Math.round(lng * 1_000_000) / 1_000_000,
    accuracy_m: parseOptional(body.accuracy ?? body.accuracy_m, 0, 50000),
    speed_mps: parseOptional(body.speed ?? body.speed_mps, 0, 150),
    heading: parseOptional(body.heading, 0, 360),
  };
}

export function computeTrackingSignalStatus(session, nowMs = Date.now()) {
  if (!session || session.status === "stopped") {
    return {
      state: "stopped",
      label: "Tracking Stopped",
      detail: "Ride is not active.",
      ageSeconds: null,
    };
  }
  if (session.status === "pending_handover") {
    if (session.consent_status === "denied") {
      return {
        state: "denied",
        label: "Permission Denied (Ride Not Started)",
        detail: "Customer denied GPS permission. Booking remains Confirmed until live location is enabled.",
        ageSeconds: null,
      };
    }
    return {
      state: "awaiting_consent",
      label: "Awaiting Customer GPS to Start Ride",
      detail: "Handover initiated by Admin. Ride will activate automatically upon first valid GPS fix.",
      ageSeconds: null,
    };
  }
  if (session.status !== "active") {
    return {
      state: "stopped",
      label: "Tracking Stopped",
      detail: "Ride is not active.",
      ageSeconds: null,
    };
  }
  if (session.consent_status === "denied") {
    return {
      state: "denied",
      label: "Permission Denied",
      detail: "Customer denied location access on their browser.",
      ageSeconds: null,
    };
  }
  if (session.consent_status !== "granted") {
    return {
      state: "awaiting_consent",
      label: "Awaiting Customer Consent",
      detail: "Waiting for customer to enable live location sharing in Customer Portal.",
      ageSeconds: null,
    };
  }
  if (!session.last_ping_at) {
    return {
      state: "awaiting_signal",
      label: "Waiting for GPS Fix",
      detail: "Consent granted; waiting for first GPS coordinate from customer's phone.",
      ageSeconds: null,
    };
  }

  const pingMs = new Date(session.last_ping_at).getTime();
  const ageSeconds = Number.isFinite(pingMs) ? Math.max(0, Math.round((nowMs - pingMs) / 1000)) : null;

  if (ageSeconds === null) {
    return {
      state: "awaiting_signal",
      label: "Waiting for GPS Fix",
      detail: "Waiting for GPS coordinate.",
      ageSeconds: null,
    };
  }
  if (ageSeconds <= LIVE_SIGNAL_THRESHOLD_SEC) {
    return {
      state: "live",
      label: "Live Signal",
      detail: `Updated ${ageSeconds}s ago`,
      ageSeconds,
    };
  }
  if (ageSeconds <= STALE_SIGNAL_THRESHOLD_SEC) {
    return {
      state: "stale",
      label: "Signal Delayed",
      detail: `Last seen ${Math.round(ageSeconds / 60)}m ago · Weak network or tab inactive`,
      ageSeconds,
    };
  }
  const mins = Math.max(1, Math.round(ageSeconds / 60));
  return {
    state: "paused",
    label: "Signal Paused (Phone Locked / Background)",
    detail: `Last seen ${mins}m ago · Mobile browsers pause GPS when locked or backgrounded`,
    ageSeconds,
  };
}

export async function initiateHandoverSessionForBooking(
  pool,
  { bookingId, customerId = null, adminId = null }
) {
  if (!pool || !bookingId) return null;
  const result = await pool.query(
    `INSERT INTO public.ride_tracking_sessions (
       booking_id, customer_id, status, consent_status, started_at, ended_at,
       handover_initiated_at, handover_initiated_by,
       retention_days, expires_at, updated_at
     )
     VALUES (
       $1, $2, 'pending_handover', 'pending', NOW(), NULL,
       NOW(), $3,
       $4::int, NOW() + ($4::int * INTERVAL '1 day'), NOW()
     )
     ON CONFLICT (booking_id) DO UPDATE SET
       customer_id = COALESCE(EXCLUDED.customer_id, public.ride_tracking_sessions.customer_id),
       status = CASE
         WHEN public.ride_tracking_sessions.status = 'active' THEN 'active'
         ELSE 'pending_handover'
       END,
       consent_status = CASE
         WHEN public.ride_tracking_sessions.status = 'active' THEN public.ride_tracking_sessions.consent_status
         ELSE 'pending'
       END,
       handover_initiated_at = NOW(),
       handover_initiated_by = COALESCE($3, public.ride_tracking_sessions.handover_initiated_by),
       ended_at = NULL,
       expires_at = NOW() + ($4::int * INTERVAL '1 day'),
       updated_at = NOW()
     RETURNING *`,
    [bookingId, customerId, adminId, LOCATION_RETENTION_DAYS]
  );
  return result.rows[0] || null;
}

export async function startTrackingSessionForBooking(pool, { bookingId, customerId = null }) {
  if (!pool || !bookingId) return null;
  const result = await pool.query(
    `INSERT INTO public.ride_tracking_sessions (
       booking_id, customer_id, status, consent_status, started_at, ended_at,
       retention_days, expires_at, updated_at
     )
     VALUES (
       $1, $2, 'active', 'pending', NOW(), NULL,
       $3::int, NOW() + ($3::int * INTERVAL '1 day'), NOW()
     )
     ON CONFLICT (booking_id) DO UPDATE SET
       customer_id = COALESCE(EXCLUDED.customer_id, public.ride_tracking_sessions.customer_id),
       status = 'active',
       ended_at = NULL,
       expires_at = NOW() + ($3::int * INTERVAL '1 day'),
       updated_at = NOW()
     RETURNING *`,
    [bookingId, customerId, LOCATION_RETENTION_DAYS]
  );
  return result.rows[0] || null;
}

export async function stopTrackingSessionForBooking(pool, { bookingId }) {
  if (!pool || !bookingId) return null;
  const result = await pool.query(
    `UPDATE public.ride_tracking_sessions
     SET status = 'stopped',
         ended_at = COALESCE(ended_at, NOW()),
         updated_at = NOW()
     WHERE booking_id = $1
     RETURNING *`,
    [bookingId]
  );
  return result.rows[0] || null;
}

export async function pruneExpiredLocationData(pool) {
  if (!pool) return { prunedPings: 0 };
  try {
    const res = await pool.query(
      `DELETE FROM public.ride_location_pings WHERE expires_at < NOW()`
    );
    return { prunedPings: res.rowCount || 0 };
  } catch (err) {
    console.warn("[TrackingRetention] Prune skipped:", err.message);
    return { prunedPings: 0 };
  }
}

export function isBookingOwnedByCustomer(booking, user) {
  if (!booking || !user) return false;
  if (booking.customer_id && String(booking.customer_id) === String(user.id)) return true;
  if (
    booking.customer_email &&
    user.email &&
    String(booking.customer_email).trim().toLowerCase() === String(user.email).trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}
