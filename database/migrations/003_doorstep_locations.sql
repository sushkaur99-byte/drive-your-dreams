-- ============================================================================
-- DRIVE YOUR DREAMS (DYD) — Doorstep Delivery Address & Coordinates Migration
-- Strictly additive & idempotent. Does not drop tables or alter existing data.
-- ============================================================================

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS pickup_address TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS drop_address TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS pickup_latitude DOUBLE PRECISION;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS pickup_longitude DOUBLE PRECISION;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS drop_latitude DOUBLE PRECISION;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS drop_longitude DOUBLE PRECISION;
