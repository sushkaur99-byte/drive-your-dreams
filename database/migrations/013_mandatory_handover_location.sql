-- Migration 013: Mandatory Customer Live Location Before Ride Activation
-- Applied to Preview Supabase only until Production promotion is approved.

ALTER TABLE public.ride_tracking_sessions
  DROP CONSTRAINT IF EXISTS ride_tracking_sessions_status_check;

ALTER TABLE public.ride_tracking_sessions
  ADD CONSTRAINT ride_tracking_sessions_status_check
  CHECK (status IN ('pending_handover', 'active', 'stopped'));

ALTER TABLE public.ride_tracking_sessions
  ADD COLUMN IF NOT EXISTS handover_initiated_at timestamptz,
  ADD COLUMN IF NOT EXISTS handover_initiated_by uuid REFERENCES public.customers(id) ON DELETE SET NULL;

DROP INDEX IF EXISTS public.idx_ride_tracking_sessions_active;
CREATE INDEX IF NOT EXISTS idx_ride_tracking_sessions_active
  ON public.ride_tracking_sessions (status, last_ping_at DESC)
  WHERE status IN ('pending_handover', 'active');

DROP INDEX IF EXISTS public.idx_ride_tracking_sessions_customer_active;
CREATE INDEX IF NOT EXISTS idx_ride_tracking_sessions_customer_active
  ON public.ride_tracking_sessions (customer_id)
  WHERE status IN ('pending_handover', 'active');
