-- ============================================================================
-- DRIVE YOUR DREAMS (DYD) — Phase 6 Vendor Portal, Documents & Payouts Migration
-- Strictly additive & idempotent. Does not drop tables or alter existing data.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. Extend vendors table with commission rate, hub, and safe payout metadata
-- ----------------------------------------------------------------------------
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS commission_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 20.00;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS operating_hub VARCHAR(120) NOT NULL DEFAULT 'Lucknow';
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS bank_account_holder VARCHAR(120);
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS bank_account_number_last4 VARCHAR(4);
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS bank_ifsc VARCHAR(20);
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS upi_id VARCHAR(100);
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS gst_number VARCHAR(30);
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS pan_number_last4 VARCHAR(4);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'chk_vendors_commission_rate'
          AND conrelid = 'public.vendors'::regclass
    ) THEN
        ALTER TABLE vendors
            ADD CONSTRAINT chk_vendors_commission_rate
            CHECK (commission_rate_percent >= 0 AND commission_rate_percent <= 100);
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Extend vehicles table with registration & compliance document references
-- ----------------------------------------------------------------------------
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS registration_number VARCHAR(30);
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS rc_document_url TEXT;
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS insurance_document_url TEXT;
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS permit_document_url TEXT;
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS resubmission_count INTEGER NOT NULL DEFAULT 0;

-- ----------------------------------------------------------------------------
-- 3. Vendor Payouts / Settlement Ledger Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vendor_payouts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    vendor_id UUID NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'processing', 'paid', 'cancelled')),
    payment_method VARCHAR(40) NOT NULL DEFAULT 'bank_transfer',
    transaction_reference VARCHAR(120),
    period_start DATE,
    period_end DATE,
    notes TEXT,
    processed_by UUID REFERENCES customers(id) ON DELETE SET NULL,
    paid_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE vendor_payouts ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_vendor_payouts_vendor_created
    ON vendor_payouts (vendor_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Tighten vehicles_public_read RLS Policy
--    Ensures unapproved or unpublished vendor vehicles are never publicly readable.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS vehicles_public_read ON vehicles;
CREATE POLICY vehicles_public_read
    ON vehicles
    FOR SELECT
    USING (approval_status = 'approved' AND is_published = TRUE);
