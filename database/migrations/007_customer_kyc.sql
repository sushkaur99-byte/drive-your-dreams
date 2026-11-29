-- ============================================================================
-- DRIVE YOUR DREAMS (DYD) — Customer KYC Verification Migration (Step 1A)
-- Strictly additive & idempotent. Does not alter or drop existing tables/data.
--
-- Security & Privacy Design:
--   * RLS enabled on every new table with ZERO public read/write policies.
--   * Direct privileges revoked from PUBLIC, anon, and authenticated roles;
--     access is enforced exclusively by the protected Express backend.
--   * No raw document bytes/base64 stored in DB (private storage keys only).
--   * Data minimization: never stores full Aadhaar, full passport, full DL,
--     full IDP numbers, DigiLocker passwords, OTPs, or biometric/face data.
--   * Audit logs survive profile deletion (ON DELETE SET NULL) without PII.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. customer_kyc_profiles
--    One reusable KYC profile per customer (Indian or International).
--    Supports incomplete 'draft' saves; enforces required fields once submitted.
--    Note: valid_until is an OPTIONAL cached summary only. The backend MUST
--    dynamically verify dl_expiry_date, passport_expiry_date, and
--    idp_expiry_date against each booking's return_date before handover.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customer_kyc_profiles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    customer_id UUID UNIQUE NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    customer_type VARCHAR(20) NOT NULL DEFAULT 'indian'
        CHECK (customer_type IN ('indian', 'international')),
    status VARCHAR(30) NOT NULL DEFAULT 'draft'
        CHECK (status IN (
            'draft',
            'pending_review',
            'approved',
            'rejected',
            'reverification_required',
            'expired'
        )),

    -- Personal & Contact Details (nullable while in 'draft'; enforced on submission)
    full_legal_name VARCHAR(120),
    date_of_birth DATE,
    mobile_number VARCHAR(20),
    mobile_verified BOOLEAN NOT NULL DEFAULT FALSE,
    mobile_verified_at TIMESTAMP WITH TIME ZONE,
    residential_address TEXT,
    nationality VARCHAR(60) NOT NULL DEFAULT 'India',

    -- Minimized Identity Metadata (NEVER store full Aadhaar numbers)
    identity_method VARCHAR(30)
        CHECK (identity_method IS NULL OR identity_method IN ('digilocker', 'passport', 'manual_review')),
    identity_last4 VARCHAR(4)
        CHECK (identity_last4 IS NULL OR char_length(identity_last4) <= 4),
    digilocker_verified BOOLEAN NOT NULL DEFAULT FALSE,
    digilocker_verified_at TIMESTAMP WITH TIME ZONE,
    digilocker_consent_id VARCHAR(120),

    -- Minimized Driving Licence Metadata (last 4 + keyed hash only; no plaintext DL)
    dl_number_last4 VARCHAR(4)
        CHECK (dl_number_last4 IS NULL OR char_length(dl_number_last4) <= 4),
    dl_number_hash VARCHAR(64),
    dl_issuing_authority VARCHAR(120),
    dl_vehicle_classes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    dl_issue_date DATE,
    dl_expiry_date DATE,
    dl_verified_via VARCHAR(30)
        CHECK (dl_verified_via IS NULL OR dl_verified_via IN ('digilocker', 'manual_upload')),

    -- Minimized International Traveller Metadata (Passport & IDP where applicable)
    passport_number_last4 VARCHAR(4)
        CHECK (passport_number_last4 IS NULL OR char_length(passport_number_last4) <= 4),
    passport_country VARCHAR(60),
    passport_expiry_date DATE,
    idp_required BOOLEAN NOT NULL DEFAULT FALSE,
    idp_number_last4 VARCHAR(4)
        CHECK (idp_number_last4 IS NULL OR char_length(idp_number_last4) <= 4),
    idp_expiry_date DATE,

    -- Optional Cached Validity Summary & Admin Review Metadata
    -- (Backend always re-checks individual document expiry dates per booking)
    valid_until DATE,
    review_notes TEXT,
    rejection_reason TEXT,
    reviewed_by UUID REFERENCES customers(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMP WITH TIME ZONE,
    submitted_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

    -- Composite uniqueness to guarantee document ownership integrity
    CONSTRAINT uq_kyc_profile_id_customer UNIQUE (id, customer_id),

    -- Draft vs. Submitted Completeness Check
    CONSTRAINT chk_kyc_required_on_submit CHECK (
        status = 'draft' OR (
            full_legal_name IS NOT NULL AND char_length(btrim(full_legal_name)) >= 2
            AND date_of_birth IS NOT NULL
            AND mobile_number IS NOT NULL AND char_length(btrim(mobile_number)) >= 8
            AND residential_address IS NOT NULL AND char_length(btrim(residential_address)) >= 5
        )
    ),

    -- Date Consistency Checks
    CONSTRAINT chk_kyc_dl_dates CHECK (
        dl_issue_date IS NULL OR dl_expiry_date IS NULL OR dl_expiry_date >= dl_issue_date
    ),
    CONSTRAINT chk_kyc_dob_reasonable CHECK (
        date_of_birth IS NULL OR (date_of_birth >= DATE '1900-01-01' AND date_of_birth <= CURRENT_DATE)
    )
);

ALTER TABLE customer_kyc_profiles ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_kyc_profiles_status
    ON customer_kyc_profiles (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_kyc_profiles_dl_expiry
    ON customer_kyc_profiles (dl_expiry_date)
    WHERE status = 'approved';
CREATE INDEX IF NOT EXISTS idx_kyc_profiles_valid_until
    ON customer_kyc_profiles (valid_until)
    WHERE status = 'approved';

-- Safe trigger to keep customer_kyc_profiles.updated_at accurate on every UPDATE
CREATE OR REPLACE FUNCTION dyd_set_kyc_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customer_kyc_profiles_updated_at ON customer_kyc_profiles;
CREATE TRIGGER trg_customer_kyc_profiles_updated_at
    BEFORE UPDATE ON customer_kyc_profiles
    FOR EACH ROW
    EXECUTE FUNCTION dyd_set_kyc_updated_at();

-- ----------------------------------------------------------------------------
-- 2. customer_kyc_documents
--    Private document metadata & non-public storage references ONLY.
--    * Composite FK (kyc_profile_id, customer_id) prevents ownership mismatch.
--    * storage_backend has NO default: application must explicitly select
--      'supabase_private' (required in production) or 'local_private' (dev only).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customer_kyc_documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    kyc_profile_id UUID NOT NULL,
    customer_id UUID NOT NULL,
    document_type VARCHAR(40) NOT NULL
        CHECK (document_type IN (
            'digilocker_identity_xml',
            'digilocker_dl_pdf',
            'indian_dl_front',
            'indian_dl_back',
            'passport_front',
            'passport_back',
            'foreign_dl',
            'idp_document'
        )),
    storage_backend VARCHAR(20) NOT NULL
        CHECK (storage_backend IN ('supabase_private', 'local_private')),
    storage_key TEXT NOT NULL,
    mime_type VARCHAR(60) NOT NULL
        CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/xml')),
    file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),
    sha256_checksum VARCHAR(64) NOT NULL,
    is_encrypted BOOLEAN NOT NULL DEFAULT FALSE,
    verification_source VARCHAR(30) NOT NULL DEFAULT 'customer_upload'
        CHECK (verification_source IN ('digilocker', 'customer_upload')),
    uploaded_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

    -- Composite Foreign Key guaranteeing document belongs to the exact profile owner
    CONSTRAINT fk_kyc_documents_profile_owner
        FOREIGN KEY (kyc_profile_id, customer_id)
        REFERENCES customer_kyc_profiles (id, customer_id)
        ON DELETE CASCADE,

    -- Strict server-generated private key format only. The allowlist rejects
    -- URLs, uppercase characters, leading slashes, backslashes, encoded
    -- traversal characters, dot segments, and public storage paths.
    -- Backend validation MUST independently enforce this format and generate
    -- keys server-side; never accept a client-supplied storage key.
    CONSTRAINT chk_kyc_storage_key_private_format CHECK (
        storage_key ~ '^kyc/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.enc$'
    )
);

ALTER TABLE customer_kyc_documents ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_kyc_documents_profile
    ON customer_kyc_documents (kyc_profile_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_kyc_documents_customer
    ON customer_kyc_documents (customer_id);

-- ----------------------------------------------------------------------------
-- 3. kyc_oauth_states
--    Short-lived CSRF state & PKCE verifier for official DigiLocker OAuth 2.0.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kyc_oauth_states (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    state_hash VARCHAR(64) UNIQUE NOT NULL,
    code_verifier_encrypted TEXT NOT NULL,
    booking_reference VARCHAR(20),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_kyc_oauth_expiry CHECK (expires_at > created_at),
    CONSTRAINT chk_kyc_oauth_used CHECK (used_at IS NULL OR used_at >= created_at),
    CONSTRAINT chk_kyc_oauth_max_ttl CHECK (expires_at <= created_at + INTERVAL '30 minutes')
);

ALTER TABLE kyc_oauth_states ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_kyc_oauth_states_customer
    ON kyc_oauth_states (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kyc_oauth_states_expires
    ON kyc_oauth_states (expires_at)
    WHERE used_at IS NULL;

-- ----------------------------------------------------------------------------
-- 4. kyc_audit_logs
--    Immutable security & compliance audit trail.
--    * ON DELETE SET NULL preserves audit history if a KYC profile is deleted.
--    * profile_ref retains the non-PII UUID correlation ID without storing PII.
--    * metadata JSONB must contain operational keys only (status transitions,
--      document_type, reason_code, booking_reference) — NEVER raw PII.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kyc_audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    kyc_profile_id UUID REFERENCES customer_kyc_profiles(id) ON DELETE SET NULL,
    profile_ref UUID NOT NULL,
    actor_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    actor_role VARCHAR(20) NOT NULL
        CHECK (actor_role IN ('customer', 'admin', 'system')),
    action VARCHAR(50) NOT NULL
        CHECK (action IN (
            'profile_created',
            'profile_updated',
            'submitted',
            'digilocker_authorized',
            'digilocker_fetched',
            'document_uploaded',
            'document_viewed',
            'approved',
            'rejected',
            'reverification_requested',
            'expired',
            'handover_blocked',
            'profile_deleted'
        )),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_kyc_audit_profile_ref_matches CHECK (
        kyc_profile_id IS NULL OR kyc_profile_id = profile_ref
    )
);

ALTER TABLE kyc_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_kyc_audit_logs_profile
    ON kyc_audit_logs (kyc_profile_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kyc_audit_logs_profile_ref
    ON kyc_audit_logs (profile_ref, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kyc_audit_logs_action
    ON kyc_audit_logs (action, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Explicit Database Permissions (Defense-in-Depth Alongside RLS)
--    Revoke direct access from PUBLIC and Supabase client roles (anon,
--    authenticated) so only the privileged backend connection can query KYC.
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
    customer_kyc_profiles,
    customer_kyc_documents,
    kyc_oauth_states,
    kyc_audit_logs
FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE
            customer_kyc_profiles,
            customer_kyc_documents,
            kyc_oauth_states,
            kyc_audit_logs
        FROM anon;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE
            customer_kyc_profiles,
            customer_kyc_documents,
            kyc_oauth_states,
            kyc_audit_logs
        FROM authenticated;
    END IF;
END $$;
