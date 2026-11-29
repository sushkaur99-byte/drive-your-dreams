-- ============================================================================
-- DRIVE YOUR DREAMS (DYD) — Private Vendor Vehicle Compliance Documents (008)
-- Strictly additive & idempotent. Does not drop tables or alter existing data.
--
-- Security & Privacy Design:
--   * Dedicated private vendor_vehicle_documents table (RLS + REVOKE ALL).
--   * Composite FK (vehicle_id, vendor_id) -> vehicles(id, vendor_id) guarantees
--     ownership integrity and prevents attaching vendor docs to company cars.
--   * Strict server-generated UUID .enc storage key allowlist regex.
--   * Strict 64-character lowercase hexadecimal SHA-256 checksum validation.
--   * Revokes table-level grants on vehicles from PUBLIC/anon/authenticated
--     and grants SELECT ONLY on approved public catalog columns.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. Composite uniqueness on vehicles(id, vendor_id) for ownership FK
--    Safe for all company-owned vehicles where vendor_id IS NULL.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'uq_vehicles_id_vendor'
          AND conrelid = 'public.vehicles'::regclass
    ) THEN
        ALTER TABLE vehicles
            ADD CONSTRAINT uq_vehicles_id_vendor UNIQUE (id, vendor_id);
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Private vendor_vehicle_documents table (RC, Insurance, Permit)
--    * storage_backend has NO default: application must explicitly select
--      'supabase_private' (required in production) or 'local_private' (dev only).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vendor_vehicle_documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    vehicle_id UUID NOT NULL,
    vendor_id UUID NOT NULL,
    document_type VARCHAR(30) NOT NULL
        CHECK (document_type IN ('rc', 'insurance', 'permit')),
    storage_backend VARCHAR(20) NOT NULL
        CHECK (storage_backend IN ('supabase_private', 'local_private')),
    storage_key TEXT NOT NULL,
    mime_type VARCHAR(60) NOT NULL
        CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
    file_size_bytes INTEGER NOT NULL
        CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),
    sha256_checksum VARCHAR(64) NOT NULL,
    is_encrypted BOOLEAN NOT NULL DEFAULT FALSE,
    uploaded_by UUID REFERENCES customers(id) ON DELETE SET NULL,
    uploaded_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

    -- One active compliance document per type per vehicle
    CONSTRAINT uq_vendor_vehicle_doc_type UNIQUE (vehicle_id, document_type),

    -- Ownership integrity: guarantees document vendor_id matches vehicle owner
    -- and cannot reference company-owned vehicles (where vendor_id IS NULL)
    CONSTRAINT fk_vendor_vehicle_docs_owner
        FOREIGN KEY (vehicle_id, vendor_id)
        REFERENCES vehicles (id, vendor_id)
        ON DELETE CASCADE,

    -- Strict server-generated UUID private storage key format (.enc only)
    CONSTRAINT chk_vendor_doc_storage_key_format CHECK (
        storage_key ~ '^vendor-docs/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.enc$'
    ),

    -- Strict 64-character lowercase hexadecimal SHA-256 checksum
    CONSTRAINT chk_vendor_doc_sha256_hex CHECK (
        sha256_checksum ~ '^[0-9a-f]{64}$'
    )
);

ALTER TABLE vendor_vehicle_documents ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_vendor_vehicle_docs_vehicle
    ON vendor_vehicle_documents (vehicle_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_vendor_vehicle_docs_vendor
    ON vendor_vehicle_documents (vendor_id, uploaded_at DESC);

-- Safe updated_at trigger with fixed search_path
CREATE OR REPLACE FUNCTION dyd_set_vendor_doc_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_vendor_vehicle_docs_updated_at ON vendor_vehicle_documents;
CREATE TRIGGER trg_vendor_vehicle_docs_updated_at
    BEFORE UPDATE ON vendor_vehicle_documents
    FOR EACH ROW
    EXECUTE FUNCTION dyd_set_vendor_doc_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Explicit Database Permissions (Defense-in-Depth Alongside RLS)
--    * Lock down vendor_vehicle_documents completely from PUBLIC/anon/authenticated.
--    * Replace table-level grants on vehicles with explicit SELECT on approved
--      public catalog columns only (excludes rc/insurance/permit URLs, vendor_id,
--      registration_number, approval_notes, ownership_type, etc.).
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE vendor_vehicle_documents FROM PUBLIC;
REVOKE ALL ON TABLE vehicles FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE vendor_vehicle_documents FROM anon;
        REVOKE ALL ON TABLE vehicles FROM anon;
        GRANT SELECT (
            id, slug, name, variant, year, category, body_type, fuel,
            transmission, seats, daily_price, km_per_day, extra_km_rate,
            security_deposit, deposit_note, engine, mileage,
            image_primary, image_rear, image_side, image_interior,
            is_available, is_featured, created_at, updated_at
        ) ON TABLE vehicles TO anon;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE vendor_vehicle_documents FROM authenticated;
        REVOKE ALL ON TABLE vehicles FROM authenticated;
        GRANT SELECT (
            id, slug, name, variant, year, category, body_type, fuel,
            transmission, seats, daily_price, km_per_day, extra_km_rate,
            security_deposit, deposit_note, engine, mileage,
            image_primary, image_rear, image_side, image_interior,
            is_available, is_featured, created_at, updated_at
        ) ON TABLE vehicles TO authenticated;
    END IF;
END $$;
