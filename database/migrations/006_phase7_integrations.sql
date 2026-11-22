-- ============================================================================
-- DRIVE YOUR DREAMS (DYD) — Phase 7 Integrations Migration
-- Razorpay Payment Transactions, Webhook Deduplication, Notification Logs,
-- and Pending-Payment Reservation Expiry Support.
-- Strictly additive & idempotent. Does not drop tables or alter existing data.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. Extend bookings with payment_expires_at for safe pending-payment holds
--    Offline bookings keep payment_expires_at = NULL.
--    Online-payment bookings get a bounded hold window; once paid, cleared.
-- ----------------------------------------------------------------------------
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_expires_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_bookings_payment_expiry
    ON bookings (status, payment_status, payment_expires_at)
    WHERE payment_expires_at IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. Payment Transactions Table (Razorpay orders, captures & refunds)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    booking_reference VARCHAR(20) NOT NULL,
    provider VARCHAR(30) NOT NULL DEFAULT 'razorpay',
    provider_order_id VARCHAR(100) UNIQUE,
    provider_payment_id VARCHAR(100) UNIQUE,
    provider_refund_id VARCHAR(100) UNIQUE,
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    refund_amount_paise INTEGER CHECK (refund_amount_paise IS NULL OR refund_amount_paise > 0),
    currency VARCHAR(10) NOT NULL DEFAULT 'INR',
    status VARCHAR(30) NOT NULL DEFAULT 'created'
        CHECK (status IN ('created', 'authorized', 'captured', 'failed', 'refund_pending', 'refunded', 'refund_failed')),
    payment_method VARCHAR(40),
    failure_reason TEXT,
    raw_payload JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_payment_tx_booking ON payment_transactions (booking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_tx_reference ON payment_transactions (booking_reference);
CREATE INDEX IF NOT EXISTS idx_payment_tx_status ON payment_transactions (status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. Webhook Events Table (Idempotency & audit log for payment webhooks)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS webhook_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    provider VARCHAR(30) NOT NULL DEFAULT 'razorpay',
    event_id VARCHAR(140) UNIQUE NOT NULL,
    event_type VARCHAR(80) NOT NULL,
    signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
    processed BOOLEAN NOT NULL DEFAULT FALSE,
    payload JSONB,
    error_message TEXT,
    received_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_webhook_events_received ON webhook_events (provider, received_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Notification Logs Table (Email & WhatsApp delivery audit trail)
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

CREATE INDEX IF NOT EXISTS idx_notification_logs_created ON notification_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_logs_ref ON notification_logs (reference_id);
