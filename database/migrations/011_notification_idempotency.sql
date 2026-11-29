-- ============================================================================
-- DRIVE YOUR DREAMS (DYD) — Notification Deduplication & Idempotency (011)
-- PROPOSED MIGRATION — DO NOT EXECUTE WITHOUT EXPLICIT APPROVAL.
--
-- Strictly additive & idempotent. Preserves 100% of existing notification_logs
-- history while enabling durable per-channel deduplication, atomic processing
-- locks, crash recovery, and bounded transient retries.
-- ============================================================================

-- 1. Add idempotency, retry, and crash-recovery columns
ALTER TABLE notification_logs
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(160),
    ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 3,
    ADD COLUMN IF NOT EXISTS is_permanent_failure BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS locked_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW();

-- 2. Extend status CHECK constraint to support full delivery lifecycle
DO $$
DECLARE
    constraint_rec RECORD;
BEGIN
    FOR constraint_rec IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.notification_logs'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%status%'
    LOOP
        EXECUTE format(
            'ALTER TABLE public.notification_logs DROP CONSTRAINT %I',
            constraint_rec.conname
        );
    END LOOP;

    ALTER TABLE public.notification_logs
        ADD CONSTRAINT chk_notification_logs_status
        CHECK (status IN ('pending', 'processing', 'sent', 'skipped', 'failed'));
END $$;

-- 3. Durable uniqueness constraint per logical (channel, event_type, reference_id, qualifier)
--    Partial index preserves legacy rows where idempotency_key IS NULL.
CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_logs_idempotency
    ON notification_logs (idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- 4. Operational indexes for retry scheduling and stale-lock crash recovery
CREATE INDEX IF NOT EXISTS idx_notification_logs_retry_queue
    ON notification_logs (status, next_retry_at)
    WHERE status IN ('pending', 'failed') AND is_permanent_failure = FALSE;

CREATE INDEX IF NOT EXISTS idx_notification_logs_stale_locks
    ON notification_logs (locked_at)
    WHERE status = 'processing';

-- 5. Defense-in-depth permissions alongside RLS (backend-only access)
REVOKE ALL ON TABLE notification_logs FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE notification_logs FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE notification_logs FROM authenticated;
    END IF;
END $$;
