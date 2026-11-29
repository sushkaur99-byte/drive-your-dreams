-- ============================================================================
-- DRIVE YOUR DREAMS (DYD) — Extend Customer KYC Document Types (010)
-- Strictly additive & idempotent. Does not drop tables or alter existing rows.
--
-- Adds manual Indian identity document types ('aadhaar_front', 'aadhaar_back',
-- 'pan_card') to customer_kyc_documents.document_type while preserving all
-- existing document types, RLS, REVOKE ALL, and private storage constraints.
-- ============================================================================

DO $$
DECLARE
    constraint_rec RECORD;
BEGIN
    -- Drop any existing CHECK constraint on customer_kyc_documents.document_type
    FOR constraint_rec IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.customer_kyc_documents'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%document_type%'
    LOOP
        EXECUTE format(
            'ALTER TABLE public.customer_kyc_documents DROP CONSTRAINT %I',
            constraint_rec.conname
        );
    END LOOP;

    ALTER TABLE public.customer_kyc_documents
        ADD CONSTRAINT chk_kyc_documents_document_type
        CHECK (document_type IN (
            'digilocker_identity_xml',
            'digilocker_dl_pdf',
            'indian_dl_front',
            'indian_dl_back',
            'aadhaar_front',
            'aadhaar_back',
            'pan_card',
            'passport_front',
            'passport_back',
            'foreign_dl',
            'idp_document'
        ));
END $$;
