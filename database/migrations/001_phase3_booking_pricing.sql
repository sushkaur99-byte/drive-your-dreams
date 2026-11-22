-- ============================================================================
-- DRIVE YOUR DREAMS (DYD) — Phase 3 Non-Destructive Migration
-- Booking, Pricing Engine, Vehicle Availability & Concurrency Protection
-- Safe to run multiple times (idempotent). Does not drop tables or data.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- ----------------------------------------------------------------------------
-- 1. Extend vehicles table with catalog & optional configurable deposit fields
-- ----------------------------------------------------------------------------
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS body_type VARCHAR(50);
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS engine VARCHAR(120);
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS mileage VARCHAR(50);
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS security_deposit DECIMAL(10, 2);

-- ----------------------------------------------------------------------------
-- 2. Configurable Pricing Settings Table (no hardcoded tax/fee amounts)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pricing_config (
    id VARCHAR(32) PRIMARY KEY DEFAULT 'default',
    currency VARCHAR(10) NOT NULL DEFAULT 'INR',
    tax_label VARCHAR(50) NOT NULL DEFAULT 'GST',
    tax_rate_percent DECIMAL(5, 2) NOT NULL DEFAULT 0.00 CHECK (tax_rate_percent >= 0 AND tax_rate_percent <= 100),
    airport_pickup_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00 CHECK (airport_pickup_fee >= 0),
    outstation_drop_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00 CHECK (outstation_drop_fee >= 0),
    grace_period_hours INTEGER NOT NULL DEFAULT 2 CHECK (grace_period_hours >= 0 AND grace_period_hours <= 12),
    buffer_hours_between_bookings INTEGER NOT NULL DEFAULT 2 CHECK (buffer_hours_between_bookings >= 0 AND buffer_hours_between_bookings <= 24),
    min_booking_hours INTEGER NOT NULL DEFAULT 4 CHECK (min_booking_hours >= 1),
    max_booking_days INTEGER NOT NULL DEFAULT 90 CHECK (max_booking_days >= 1),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

INSERT INTO pricing_config (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Extend bookings table for exact timestamps, itemized pricing & deposits
-- ----------------------------------------------------------------------------
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS vehicle_slug VARCHAR(100);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS pickup_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS return_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS base_rental DECIMAL(10, 2);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS additional_charges DECIMAL(10, 2) DEFAULT 0;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS tax_rate_percent DECIMAL(5, 2) DEFAULT 0;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(10, 2) DEFAULT 0;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS total_rental_payable DECIMAL(10, 2);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS security_deposit_amount DECIMAL(10, 2);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS security_deposit_note TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS pricing_breakdown JSONB;

-- Ensure return_at is strictly after pickup_at when both are populated
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_valid_window'
    ) THEN
        ALTER TABLE bookings
            ADD CONSTRAINT chk_bookings_valid_window
            CHECK (pickup_at IS NULL OR return_at IS NULL OR return_at > pickup_at);
    END IF;
END $$;

-- Database-level double-booking prevention (handles simultaneous concurrent requests)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'excl_bookings_no_overlap'
    ) THEN
        ALTER TABLE bookings
            ADD CONSTRAINT excl_bookings_no_overlap
            EXCLUDE USING gist (
                vehicle_id WITH =,
                tstzrange(pickup_at, return_at, '[)') WITH &&
            )
            WHERE (
                vehicle_id IS NOT NULL
                AND pickup_at IS NOT NULL
                AND return_at IS NOT NULL
                AND status IN ('enquiry', 'pending', 'confirmed', 'active')
            );
    END IF;
END $$;

-- Performance indexes for availability lookups
CREATE INDEX IF NOT EXISTS idx_bookings_vehicle_window
    ON bookings (vehicle_id, pickup_at, return_at)
    WHERE status IN ('enquiry', 'pending', 'confirmed', 'active');

CREATE INDEX IF NOT EXISTS idx_bookings_vehicle_slug_status
    ON bookings (vehicle_slug, status);

-- ----------------------------------------------------------------------------
-- 4. Row Level Security (RLS) Policies (Supabase / PostgreSQL)
-- ----------------------------------------------------------------------------
ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE pricing_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE services ENABLE ROW LEVEL SECURITY;
ALTER TABLE testimonials ENABLE ROW LEVEL SECURITY;

-- Public catalog read policies (non-sensitive data only)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'vehicles' AND policyname = 'vehicles_public_read'
    ) THEN
        CREATE POLICY vehicles_public_read ON vehicles FOR SELECT USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'pricing_config' AND policyname = 'pricing_config_public_read'
    ) THEN
        CREATE POLICY pricing_config_public_read ON pricing_config FOR SELECT USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'services' AND policyname = 'services_public_read'
    ) THEN
        CREATE POLICY services_public_read ON services FOR SELECT USING (is_active = true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'testimonials' AND policyname = 'testimonials_public_read'
    ) THEN
        CREATE POLICY testimonials_public_read ON testimonials FOR SELECT USING (is_published = true);
    END IF;
END $$;

-- Note: customers and bookings intentionally have NO public SELECT policy so
-- private customer PII and KYC document URLs are never exposed via Supabase anon key.
-- Backend Express server accesses them using privileged DB credentials / service role.
