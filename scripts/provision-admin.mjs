/**
 * Secure one-time CLI utility to provision or promote an Admin account in PostgreSQL.
 *
 * Usage:
 *   $env:ADMIN_EMAIL="admin@driveyourdreams.in"
 *   $env:ADMIN_PASSWORD="YourStrongPassword123!"
 *   $env:ADMIN_NAME="Fleet Administrator"
 *   $env:ADMIN_PHONE="+91 6390000439"
 *   node scripts/provision-admin.mjs
 *
 * NEVER commit real credentials into git or expose admin provisioning over HTTP.
 */
import dotenv from "dotenv";
import { Pool } from "pg";
import { hashPassword, validatePasswordStrength } from "../server/auth.js";
import { buildPostgresPoolConfig, buildPostgresSslConfig } from "../server/security.js";

dotenv.config();

const dbUrl = (process.env.DATABASE_URL || "").trim();
if (!dbUrl) {
  console.error("ERROR: DATABASE_URL is not configured in .env.");
  process.exit(1);
}

const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const password = String(process.env.ADMIN_PASSWORD || "");
const fullName = String(process.env.ADMIN_NAME || "Fleet Administrator").trim();
const phone = String(process.env.ADMIN_PHONE || "+91 6390000439").trim();

if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
  console.error("ERROR: Set a valid ADMIN_EMAIL environment variable.");
  process.exit(1);
}
const pwdCheck = validatePasswordStrength(password);
if (!pwdCheck.valid) {
  console.error("ERROR:", pwdCheck.error);
  process.exit(1);
}

const sslConfig = buildPostgresSslConfig(process.env);
const pool = new Pool({
  ...buildPostgresPoolConfig(process.env, sslConfig),
  connectionTimeoutMillis: 15000,
});

try {
  const passwordHash = hashPassword(password);
  const res = await pool.query(
    `INSERT INTO customers (full_name, email, phone, password_hash, role, account_status, kyc_verified)
     VALUES ($1, $2, $3, $4, 'admin', 'active', TRUE)
     ON CONFLICT (email) DO UPDATE SET
       full_name = EXCLUDED.full_name,
       phone = EXCLUDED.phone,
       password_hash = EXCLUDED.password_hash,
       role = 'admin',
       account_status = 'active',
       updated_at = NOW()
     RETURNING id, full_name, email, role, account_status`,
    [fullName, email, phone, passwordHash]
  );
  console.log("Admin account provisioned successfully:", res.rows[0]);
} finally {
  await pool.end();
}
