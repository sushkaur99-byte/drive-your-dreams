-- ============================================================================
-- DRIVE YOUR DREAMS (DYD) — Manual Payment Ledger & Notification Logs (009)
-- Strictly additive & idempotent. Does not drop tables or modify migrations
-- 001–008. Compatible with both fresh production (where 006 is skipped) and
-- development (where 006 Razorpay tables exist and are left untouched).
--
-- Financial & Security Architecture:
--   * booking_payment_records is the immutable, append-only source of truth.
--   * Bookings cache total_paid, total_refunded, and derived payment_status,
--     recalculated transactionally by the backend from ledger entries.
--   * Payment status NEVER alters bookings.status (booking lifecycle).
--   * Legacy paid/refunded bookings with zero ledger totals are NOT marked
--     paid and no fake ledger entries are invented; they are preserved in
--     legacy_payment_status and flagged via payment_needs_reconciliation.
--   * RLS enabled (0 public policies) + REVOKE ALL from PUBLIC/anon/authenticated.
--   * Zero Razorpay tables, checkout fields, expiry fields, or webhook tables.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. Extend bookings with cached ledger totals & reconciliation tracking
--    Verified payable columns in existing schema:
--      * bookings.total_rental_payable DECIMAL(10, 2) (migration 001)
--      * bookings.estimated_rental     DECIMAL(10, 2) NOT NULL (schema.sql)
--    Authoritative payable expression: COALESCE(total_rental_payable, estimated_rental)
-- ----------------------------------------------------------------------------
ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS total_paid NUMERIC(12, 2) NOT NULL DEFAULT 0.00;
ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS total_refunded NUMERIC(12, 2) NOT NULL DEFAULT 0.00;
ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS legacy_payment_status VARCHAR(30);
ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS payment_needs_reconciliation BOOLEAN NOT NULL DEFAULT FALSE;

-- Preserve historical legacy payment statuses without inventing payment rows.
-- Bookings previously marked paid/refunded with zero ledger totals are flagged
-- for admin reconciliation and reset to 'pending' so totals and status never lie.
UPDATE bookings
SET legacy_payment_status = COALESCE(legacy_payment_status, payment_status),
    payment_needs_reconciliation = CASE
        WHEN payment_status IN ('paid', 'partially_paid', 'paid_cash', 'paid_transfer', 'paid_online', 'refunded', 'refund_pending')
             AND total_paid = 0
        THEN TRUE
        ELSE payment_needs_reconciliation
    END,
    payment_status = 'pending'
WHERE payment_status IS NULL
   OR payment_status NOT IN ('pending', 'partially_paid', 'paid', 'refunded')
   OR (payment_status IN ('paid', 'partially_paid', 'refunded') AND total_paid = 0);

ALTER TABLE bookings
    ALTER COLUMN payment_status SET DEFAULT 'pending';
ALTER TABLE bookings
    ALTER COLUMN payment_status SET NOT NULL;

-- Table-scoped constraints on bookings payment totals & derived status
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_bookings_total_paid_nonneg'
          AND conrelid = 'public.bookings'::regclass
    ) THEN
        ALTER TABLE bookings
            ADD CONSTRAINT chk_bookings_total_paid_nonneg
            CHECK (total_paid >= 0);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_bookings_total_refunded_bounds'
          AND conrelid = 'public.bookings'::regclass
    ) THEN
        ALTER TABLE bookings
            ADD CONSTRAINT chk_bookings_total_refunded_bounds
            CHECK (total_refunded >= 0 AND total_refunded <= total_paid);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_bookings_payment_status'
          AND conrelid = 'public.bookings'::regclass
    ) THEN
        ALTER TABLE bookings
            ADD CONSTRAINT chk_bookings_payment_status
            CHECK (payment_status IN ('pending', 'partially_paid', 'paid', 'refunded'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_bookings_payment_status_matches_totals'
          AND conrelid = 'public.bookings'::regclass
    ) THEN
        ALTER TABLE bookings
            ADD CONSTRAINT chk_bookings_payment_status_matches_totals
            CHECK (
                (payment_status = 'pending'
                    AND total_paid = 0
                    AND total_refunded = 0)
                OR (payment_status = 'partially_paid'
                    AND (total_paid - total_refunded) > 0
                    AND (total_paid - total_refunded) < COALESCE(total_rental_payable, estimated_rental))
                OR (payment_status = 'paid'
                    AND total_paid > 0
                    AND (total_paid - total_refunded) >= COALESCE(total_rental_payable, estimated_rental))
                OR (payment_status = 'refunded'
                    AND total_paid > 0
                    AND total_refunded = total_paid)
            );
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_bookings_payment_status
    ON bookings (payment_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_payment_reconciliation
    ON bookings (payment_needs_reconciliation)
    WHERE payment_needs_reconciliation = TRUE;

-- ----------------------------------------------------------------------------
-- 2. Immutable Manual Payment Ledger Table (booking_payment_records)
--    * Supports multiple payment and refund entries per booking.
--    * ON DELETE RESTRICT prevents deleting a booking with financial history.
--    * Append-only: UPDATE and DELETE are blocked at the DB layer; corrections
--      must be recorded as offsetting payment or refund entries.
--    * Never stores card numbers or full bank credentials.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS booking_payment_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
    entry_type VARCHAR(20) NOT NULL DEFAULT 'payment'
        CHECK (entry_type IN ('payment', 'refund')),
    amount NUMERIC(12, 2) NOT NULL
        CHECK (amount > 0),
    payment_method VARCHAR(30) NOT NULL
        CHECK (payment_method IN ('cash', 'upi', 'bank_transfer', 'card_offline', 'other')),
    payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
    reference_number VARCHAR(120),
    notes TEXT,
    recorded_by UUID REFERENCES customers(id) ON DELETE RESTRICT,
    recorded_by_role VARCHAR(20) NOT NULL
        CHECK (recorded_by_role IN ('vendor', 'admin')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

ALTER TABLE booking_payment_records ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_booking_payment_records_booking
    ON booking_payment_records (booking_id, payment_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_booking_payment_records_recorded_by
    ON booking_payment_records (recorded_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_booking_payment_records_date
    ON booking_payment_records (payment_date DESC);

-- Enforce append-only immutability on booking_payment_records
CREATE OR REPLACE FUNCTION dyd_prevent_payment_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    RAISE EXCEPTION 'booking_payment_records is append-only; record an offsetting payment or refund entry instead.'
        USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_booking_payment_records_immutable ON booking_payment_records;
CREATE TRIGGER trg_booking_payment_records_immutable
    BEFORE UPDATE OR DELETE ON booking_payment_records
    FOR EACH ROW
    EXECUTE FUNCTION dyd_prevent_payment_ledger_mutation();

-- ----------------------------------------------------------------------------
-- 3. Notification Logs Table (Kept from 006 for Email / WhatsApp audit trail)
--    Idempotent: creates table on fresh production (where 006 is skipped) and
--    safely leaves existing table intact on development (where 006 ran).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    channel VARCHAR(20) NOT NULL CHECK (channel IN ('email', 'whatsapp')),
    event_type VARCHAR(60) NOT NULL,
    recipient VARCHAR(255) NOT NULL,
    reference_id VARCHAR(80),
    status VARCHAR(20) NOT NULL CHECK (status IN ('sent', 'skipped', 'failed')),
    provider_message_id VARCHAR(140),
    error_message TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE notification_logs ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_notification_logs_created
    ON notification_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_logs_ref
    ON notification_logs (reference_id);

-- ----------------------------------------------------------------------------
-- 4. Explicit Database Permissions (Defense-in-Depth Alongside RLS)
--    Revokes direct privileges from PUBLIC, anon, and authenticated roles.
--    All vendor ownership, admin management, and customer read-only access
--    is enforced strictly by authenticated Express backend routes.
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE booking_payment_records FROM PUBLIC;
REVOKE ALL ON TABLE notification_logs FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE booking_payment_records FROM anon;
        REVOKE ALL ON TABLE notification_logs FROM anon;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE booking_payment_records FROM authenticated;
        REVOKE ALL ON TABLE notification_logs FROM authenticated;
    END IF;
END $$;
