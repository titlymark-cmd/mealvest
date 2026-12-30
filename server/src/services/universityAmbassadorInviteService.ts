import { randomBytes } from "crypto";
import { pool } from "../config/db";
import { env } from "../config/env";
import { ApiError } from "../middleware/errorHandler";
import { hashPassword } from "../lib/password";
import { normalizeKenyanPhone } from "../lib/phone";
import { issuePasswordSetupToken } from "./authService";
import { emailConfigProblem, isEmailConfigured, sendUniversityAmbassadorInviteEmail } from "./emailService";

export const AMBASSADOR_INVITE_TTL_HOURS = 72;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface CreateAmbassadorInviteInput {
  universityId: string;
  fullName: string;
  email: string;
  phoneNumber: string;
}

export interface AmbassadorInviteResult {
  userId: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  universityId: string;
  universityName: string;
  status: "invited";
  inviteUrl: string;
  emailSent: boolean;
  emailError?: string;
}

async function sendInvite(userId: string, fullName: string, email: string, universityName: string): Promise<{ inviteUrl: string; emailSent: boolean; emailError?: string }> {
  const token = await issuePasswordSetupToken(userId, AMBASSADOR_INVITE_TTL_HOURS * 60);
  const inviteUrl = `${env.appBaseUrl}/reset-password?token=${encodeURIComponent(token)}&invite=1`;
  try {
    if (!isEmailConfigured()) throw new ApiError(503, "EMAIL_NOT_CONFIGURED", emailConfigProblem() || "Email is not configured.");
    await sendUniversityAmbassadorInviteEmail(email, {
      ambassadorName: fullName,
      universityName,
      inviteUrl,
      ttlHours: AMBASSADOR_INVITE_TTL_HOURS,
    });
    return { inviteUrl, emailSent: true };
  } catch (err) {
    // Keep the one-time token alive so the administrator can share the
    // same secure URL through WhatsApp, Gmail or SMS when email is unavailable.
    return {
      inviteUrl,
      emailSent: false,
      emailError: err instanceof Error ? err.message : "Invitation email could not be sent.",
    };
  }
}

export async function createUniversityAmbassadorInvite(input: CreateAmbassadorInviteInput): Promise<AmbassadorInviteResult> {
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  const phoneNumber = normalizeKenyanPhone(input.phoneNumber);
  if (fullName.length < 2 || fullName.length > 120) throw new ApiError(400, "INVALID_NAME", "Enter the ambassador's full name.");
  if (!EMAIL_RE.test(email) || email.length > 254) throw new ApiError(400, "INVALID_EMAIL", "Enter a valid email address.");
  if (!phoneNumber) throw new ApiError(400, "INVALID_PHONE_NUMBER", "Enter a valid Kenyan mobile number.");
  if (!env.appBaseUrl) throw new ApiError(503, "APP_URL_NOT_CONFIGURED", "Account activation is unavailable until APP_BASE_URL is configured.");

  const client = await pool.connect();
  let userId = "";
  let universityName = "";
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`ambassador-invite:${input.universityId}`]);
    const uni = await client.query<{ id: string; name: string; is_active: boolean }>(
      "SELECT id, name, is_active FROM universities WHERE id = $1 FOR SHARE", [input.universityId]
    );
    if (!uni.rows[0] || !uni.rows[0].is_active) throw new ApiError(404, "UNIVERSITY_NOT_FOUND", "This university is unavailable.");
    universityName = uni.rows[0].name;

    const existingUser = await client.query("SELECT 1 FROM users WHERE lower(email) = $1 OR phone_number = $2 LIMIT 1", [email, phoneNumber]);
    if (existingUser.rows.length) throw new ApiError(409, "ACCOUNT_EXISTS", "An account with this email or phone number already exists.");

    const existingAmbassador = await client.query(
      `SELECT 1 FROM ambassador_assignments aa
         JOIN university_ambassadors ua ON ua.id = aa.ambassador_id
        WHERE aa.university_id = $1 AND aa.status = 'active' LIMIT 1`,
      [input.universityId]
    );
    if (existingAmbassador.rows.length) throw new ApiError(409, "AMBASSADOR_ALREADY_ASSIGNED", "This university already has an active ambassador. Transfer or deactivate the existing assignment first.");

    const randomPasswordHash = await hashPassword(randomBytes(48).toString("hex"));
    const user = await client.query<{ id: string }>(
      `INSERT INTO users (email, phone_number, password_hash, pin_hash, role, auth_provider, email_verified, account_status)
       VALUES ($1, $2, $3, NULL, 'university_ambassador', 'password', false, 'active') RETURNING id`,
      [email, phoneNumber, randomPasswordHash]
    );
    userId = user.rows[0].id;
    const profile = await client.query<{ id: string }>(
      "INSERT INTO university_ambassadors (user_id, full_name, phone_number, email, activated_at) VALUES ($1, $2, $3, $4, NULL) RETURNING id",
      [userId, fullName, phoneNumber, email]
    );
    await client.query(
      "INSERT INTO ambassador_assignments (ambassador_id, university_id, status) VALUES ($1, $2, 'active')",
      [profile.rows[0].id, input.universityId]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if ((err as { code?: string }).code === "23505") throw new ApiError(409, "ACCOUNT_EXISTS", "An account with this email or phone number already exists.");
    throw err;
  } finally {
    client.release();
  }

  const delivery = await sendInvite(userId, fullName, email, universityName);
  return {
    userId, fullName, email, phoneNumber, universityId: input.universityId, universityName,
    status: "invited", ...delivery,
  };
}

export async function resendUniversityAmbassadorInvite(userId: string): Promise<AmbassadorInviteResult> {
  const r = await pool.query<{
    user_id: string; full_name: string; email: string; phone_number: string; university_id: string; university_name: string; activated_at: Date | null;
  }>(
    `SELECT u.id AS user_id, ua.full_name, u.email, u.phone_number, aa.university_id, un.name AS university_name, ua.activated_at
       FROM users u
       JOIN university_ambassadors ua ON ua.user_id = u.id
       JOIN ambassador_assignments aa ON aa.ambassador_id = ua.id AND aa.status = 'active'
       JOIN universities un ON un.id = aa.university_id
      WHERE u.id = $1 AND u.role = 'university_ambassador'`,
    [userId]
  );
  const row = r.rows[0];
  if (!row) throw new ApiError(404, "AMBASSADOR_NOT_FOUND", "Ambassador account not found.");
  if (row.activated_at || row.email_verified) throw new ApiError(409, "INVITE_ALREADY_ACTIVATED", "This ambassador has already activated their account.");
  const recent = await pool.query(
    "SELECT 1 FROM password_reset_tokens WHERE user_id = $1 AND expires_at > now()",
    [userId]
  );
  if (recent.rows.length) throw new ApiError(429, "INVITE_ALREADY_ACTIVE", "An activation link is already active. Wait for it to expire before requesting another.");
  const delivery = await sendInvite(row.user_id, row.full_name, row.email, row.university_name);
  return {
    userId: row.user_id, fullName: row.full_name, email: row.email, phoneNumber: row.phone_number,
    universityId: row.university_id, universityName: row.university_name, status: "invited", ...delivery,
  };
}
