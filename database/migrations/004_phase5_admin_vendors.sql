-- ============================================================================
-- DRIVE YOUR DREAMS (DYD) — Phase 5 Admin Operations & Vendor Approvals Migration
-- Strictly additive & idempotent. Does not drop tables or alter existing data.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. Vendors Table (External vehicle owner applications & approval status)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vendors (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    customer_id UUID UNIQUE REFERENCES customers(id) ON DELETE SET NULL,
    business_name VARCHAR(140) NOT NULL,
    owner_name VARCHAR(100) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    phone VARCHAR(20) NOT NULL,
    city VARCHAR(60) NOT NULL DEFAULT 'Lucknow',
    state VARCHAR(60) NOT NULL DEFAULT 'Uttar Pradesh',
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
    rejection_reason TEXT,
    reviewed_by UUID REFERENCES customers(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE vendors ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 2. Extend vehicles table for vendor ownership, approval & publishing control
--    Existing 13 company vehicles default to company + approved + published.
-- ----------------------------------------------------------------------------
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id) ON DELETE SET NULL;
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS ownership_type VARCHAR(20) NOT NULL DEFAULT 'company';
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) NOT NULL DEFAULT 'approved';
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS approval_notes TEXT;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_vehicles_ownership_type') THEN
        ALTER TABLE vehicles
            ADD CONSTRAINT chk_vehicles_ownership_type
            CHECK (ownership_type IN ('company', 'vendor'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_vehicles_approval_status') THEN
        ALTER TABLE vehicles
            ADD CONSTRAINT chk_vehicles_approval_status
            CHECK (approval_status IN ('pending', 'approved', 'rejected'));
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Extend customers table with safe account status (active / suspended)
-- ----------------------------------------------------------------------------
ALTER TABLE customers ADD COLUMN IF NOT EXISTS account_status VARCHAR(20) NOT NULL DEFAULT 'active';

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_customers_account_status') THEN
        ALTER TABLE customers
            ADD CONSTRAINT chk_customers_account_status
            CHECK (account_status IN ('active', 'suspended'));
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Performance Indexes
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_vendors_status ON vendors (status);
CREATE INDEX IF NOT EXISTS idx_vehicles_vendor_id ON vehicles (vendor_id);
CREATE INDEX IF NOT EXISTS idx_vehicles_public_listing
    ON vehicles (approval_status, is_published, is_available);
CREATE INDEX IF NOT EXISTS idx_bookings_status_created
    ON bookings (status, created_at DESC);
