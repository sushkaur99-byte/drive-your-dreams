/**
 * Drive Your Dreams (DYD) — Admin KYC Audit Timeline Sanitizer & Formatter (Phase 8 / L1)
 *
 * Strictly allowlists safe operational metadata fields and excludes any sensitive
 * identity numbers, storage keys, file paths, tokens, or raw document payloads.
 */

export type RawKycAuditLog = {
  id?: string;
  actor_role?: string;
  action?: string;
  metadata?: Record<string, unknown> | null;
  created_at?: string;
};

export type SafeKycAuditTimelineEntry = {
  id: string;
  actionLabel: string;
  actorRoleLabel: string;
  outcome: string | null;
  summary: string | null;
  formattedTimestamp: string;
  createdAtMs: number;
};

export type KycAuditTimelineViewState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "empty"; message: string }
  | { kind: "ready"; entries: SafeKycAuditTimelineEntry[] };

const ACTION_LABELS: Record<string, string> = {
  profile_created: "KYC Profile Created",
  profile_updated: "KYC Profile Updated",
  submitted: "KYC Submitted for Review",
  digilocker_authorized: "DigiLocker Consent Authorized",
  digilocker_fetched: "DigiLocker Document Retrieved",
  document_uploaded: "Private Document Uploaded",
  document_viewed: "Private Document Viewed",
  approved: "KYC Approved & Verified",
  rejected: "KYC Rejected",
  reverification_requested: "Re-verification Requested",
  expired: "KYC Document Expired",
  handover_blocked: "Vehicle Handover Blocked",
  profile_deleted: "KYC Profile Deleted",
};

const ACTOR_ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  customer: "Customer",
  system: "System",
};

function formatSafeToken(raw: unknown): string {
  return String(raw || "")
    .trim()
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 80);
}

/**
 * Formats an ISO timestamp into a concise, readable UTC/local string without throwing.
 */
export function formatAuditTimestamp(rawIso: unknown): { formatted: string; ms: number } {
  const str = String(rawIso || "").trim();
  if (!str) return { formatted: "—", ms: 0 };
  const ms = Date.parse(str);
  if (Number.isNaN(ms)) return { formatted: "—", ms: 0 };
  const iso = new Date(ms).toISOString();
  return {
    formatted: `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`,
    ms,
  };
}

/**
 * Extracts ONLY strictly allowlisted operational fields from metadata.
 * Deliberately ignores storage_key, file_path, dataUrl, aadhaar, pan, dl_number,
 * dl_number_hash, passport_number, token, code_verifier, password, secret, and unknown keys.
 */
export function buildSafeAuditSummary(metadata: Record<string, unknown> | null | undefined): {
  outcome: string | null;
  summary: string | null;
} {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return { outcome: null, summary: null };
  }

  const parts: string[] = [];
  let outcome: string | null = null;

  if (typeof metadata.decision === "string" && metadata.decision.trim()) {
    outcome = formatSafeToken(metadata.decision);
  }
  if (typeof metadata.document_type === "string" && metadata.document_type.trim()) {
    parts.push(`Document: ${formatSafeToken(metadata.document_type)}`);
  }
  if (typeof metadata.booking_reference === "string" && /^[A-Z0-9-]{3,24}$/i.test(metadata.booking_reference.trim())) {
    parts.push(`Booking: ${metadata.booking_reference.trim().toUpperCase()}`);
  }
  if (typeof metadata.reason_code === "string" && metadata.reason_code.trim()) {
    parts.push(`Reason: ${formatSafeToken(metadata.reason_code)}`);
  }
  if (typeof metadata.customer_type === "string" && metadata.customer_type.trim()) {
    parts.push(`Profile: ${formatSafeToken(metadata.customer_type)}`);
  }
  if (typeof metadata.doc_count === "number" && Number.isFinite(metadata.doc_count)) {
    parts.push(`Documents attached: ${Math.max(0, Math.floor(metadata.doc_count))}`);
  }
  if (metadata.has_reason === true) {
    parts.push("Review note recorded");
  }

  return {
    outcome,
    summary: parts.length > 0 ? parts.join(" · ") : null,
  };
}

/**
 * Converts raw kyc_audit_logs rows into sanitized, newest-first timeline entries.
 */
export function buildKycAuditTimelineEntries(rawLogs: unknown): SafeKycAuditTimelineEntry[] {
  if (!Array.isArray(rawLogs) || rawLogs.length === 0) return [];

  return rawLogs
    .map((item, idx): SafeKycAuditTimelineEntry => {
      const row = (item && typeof item === "object" ? item : {}) as RawKycAuditLog;
      const actionKey = String(row.action || "").trim().toLowerCase();
      const roleKey = String(row.actor_role || "").trim().toLowerCase();
      const { formatted, ms } = formatAuditTimestamp(row.created_at);
      const { outcome, summary } = buildSafeAuditSummary(row.metadata);

      return {
        id: String(row.id || `audit-${idx}`),
        actionLabel: ACTION_LABELS[actionKey] || (actionKey ? formatSafeToken(actionKey) : "KYC Event"),
        actorRoleLabel: ACTOR_ROLE_LABELS[roleKey] || "System",
        outcome,
        summary,
        formattedTimestamp: formatted,
        createdAtMs: ms,
      };
    })
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

/**
 * Resolves the exact UI state for the KYC Audit Timeline section.
 */
export function resolveKycAuditTimelineState({
  loading,
  error,
  rawLogs,
}: {
  loading: boolean;
  error: string | null;
  rawLogs: unknown;
}): KycAuditTimelineViewState {
  if (loading) {
    return { kind: "loading" };
  }
  if (error) {
    return { kind: "error", message: error };
  }
  const entries = buildKycAuditTimelineEntries(rawLogs);
  if (entries.length === 0) {
    return { kind: "empty", message: "No KYC audit history recorded yet." };
  }
  return { kind: "ready", entries };
}
