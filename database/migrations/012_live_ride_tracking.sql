-- Migration 012: Live Ride Location Tracking (30-day retention, strict RLS default-deny)
-- Applied to Preview Supabase only until Production promotion is approved.

CREATE TABLE IF NOT EXISTS public.ride_tracking_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stopped')),
  consent_status text NOT NULL DEFAULT 'pending' CHECK (consent_status IN ('pending', 'granted', 'denied')),
  consent_granted_at timestamptz,
  started_at timestamptz NOT NULL DEFAULT NOW(),
  ended_at timestamptz,
  last_lat double precision CHECK (last_lat IS NULL OR (last_lat >= -90 AND last_lat <= 90)),
  last_lng double precision CHECK (last_lng IS NULL OR (last_lng >= -180 AND last_lng <= 180)),
  last_accuracy_m double precision CHECK (last_accuracy_m IS NULL OR last_accuracy_m >= 0),
  last_speed_mps double precision,
  last_heading double precision,
  last_ping_at timestamptz,
  retention_days integer NOT NULL DEFAULT 30 CHECK (retention_days > 0 AND retention_days <= 365),
  expires_at timestamptz NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ride_location_pings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.ride_tracking_sessions(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  latitude double precision NOT NULL CHECK (latitude >= -90 AND latitude <= 90),
  longitude double precision NOT NULL CHECK (longitude >= -180 AND longitude <= 180),
  accuracy_m double precision CHECK (accuracy_m IS NULL OR accuracy_m >= 0),
  speed_mps double precision,
  heading double precision,
  recorded_at timestamptz NOT NULL DEFAULT NOW(),
  expires_at timestamptz NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ride_tracking_sessions_active
  ON public.ride_tracking_sessions (status, last_ping_at DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_ride_tracking_sessions_customer_active
  ON public.ride_tracking_sessions (customer_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_ride_location_pings_booking_recorded
  ON public.ride_location_pings (booking_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_ride_location_pings_session_recorded
  ON public.ride_location_pings (session_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_ride_location_pings_expires_at
  ON public.ride_location_pings (expires_at);

ALTER TABLE public.ride_tracking_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ride_location_pings ENABLE ROW LEVEL SECURITY;
