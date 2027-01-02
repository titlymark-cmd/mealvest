import { createHash, randomBytes } from "crypto";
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
  status: "invited" | "pending" | "active";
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

    const existingUsers = await client.query<{ id: string; role: string; email: string; phone_number: string }>(
      "SELECT id, role, email, phone_number FROM users WHERE lower(email) = $1 OR phone_number = $2 FOR UPDATE",
      [email, phoneNumber]
    );
    if (existingUsers.rows.length) {
      const match = existingUsers.rows[0];
      const sameAccount = existingUsers.rows.length === 1 &&
        match.email?.toLowerCase() === email && match.phone_number === phoneNumber;
      if (!sameAccount || !["student", "parent", "university_ambassador"].includes(match.role)) {
        throw new ApiError(409, "ACCOUNT_EXISTS", "The email and phone must match the same existing student, parent or ambassador account. For security, other account types need administrator review.");
      }
      userId = match.id;
      const profile = await client.query<{ id: string; activated_at: Date | null }>(
        "SELECT id, activated_at FROM university_ambassadors WHERE user_id = $1 FOR UPDATE",
        [userId]
      );
      if (!profile.rows[0]) {
        const created = await client.query<{ id: string }>(
          "INSERT INTO university_ambassadors (user_id, full_name, phone_number, email, activated_at) VALUES ($1, $2, $3, $4, NULL) RETURNING id",
          [userId, fullName, phoneNumber, email]
        );
        const activeAssignment = await client.query(
          "SELECT 1 FROM ambassador_assignments WHERE university_id = $1 AND status IN ('pending', 'active') LIMIT 1",
          [input.universityId]
        );
        if (activeAssignment.rows.length) throw new ApiError(409, "AMBASSADOR_ALREADY_ASSIGNED", "This university already has an active ambassador. Transfer or deactivate the existing assignment first.");
        await client.query(
          "INSERT INTO ambassador_assignments (ambassador_id, university_id, status) VALUES ($1, $2, 'pending')",
          [created.rows[0].id, input.universityId]
        );
      } else {
        if (profile.rows[0].activated_at) {
          throw new ApiError(409, "INVITE_ALREADY_ACTIVATED", "This ambassador account is already activated. Ask the ambassador to sign in instead of issuing another activation link.");
        }
        const assignment = await client.query<{ university_id: string }>(
          "SELECT university_id FROM ambassador_assignments WHERE ambassador_id = $1 AND status IN ('pending', 'active') FOR UPDATE",
          [profile.rows[0].id]
        );
        if (assignment.rows.some(row => row.university_id !== input.universityId)) {
          throw new ApiError(409, "AMBASSADOR_ASSIGNED_ELSEWHERE", "This ambassador account is already assigned to another university.");
        }
        if (!assignment.rows.length) {
          const activeAssignment = await client.query(
            "SELECT 1 FROM ambassador_assignments WHERE university_id = $1 AND status IN ('pending', 'active') LIMIT 1",
            [input.universityId]
          );
          if (activeAssignment.rows.length) throw new ApiError(409, "AMBASSADOR_ALREADY_ASSIGNED", "This university already has an active ambassador. Transfer or deactivate the existing assignment first.");
          await client.query(
            "INSERT INTO ambassador_assignments (ambassador_id, university_id, status) VALUES ($1, $2, 'pending')",
            [profile.rows[0].id, input.universityId]
          );
        }
      }
    } else {
      const existingAmbassador = await client.query(
        `SELECT 1 FROM ambassador_assignments aa
           JOIN university_ambassadors ua ON ua.id = aa.ambassador_id
          WHERE aa.university_id = $1 AND aa.status IN ('pending', 'active') LIMIT 1`,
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
        "INSERT INTO ambassador_assignments (ambassador_id, university_id, status) VALUES ($1, $2, 'pending')",
        [profile.rows[0].id, input.universityId]
      );
    }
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
    user_id: string; full_name: string; email: string; phone_number: string; university_id: string; university_name: string; activated_at: Date | null; email_verified: boolean;
  }>(
    `SELECT u.id AS user_id, ua.full_name, u.email, u.phone_number, aa.university_id, un.name AS university_name, ua.activated_at, u.email_verified
       FROM users u
       JOIN university_ambassadors ua ON ua.user_id = u.id
       JOIN ambassador_assignments aa ON aa.ambassador_id = ua.id AND aa.status IN ('pending', 'active')
       JOIN universities un ON un.id = aa.university_id
      WHERE u.id = $1 AND u.role = 'university_ambassador'`,
    [userId]
  );
  const row = r.rows[0];
  if (!row) throw new ApiError(404, "AMBASSADOR_NOT_FOUND", "Ambassador account not found.");
  if (row.activated_at || row.email_verified) throw new ApiError(409, "INVITE_ALREADY_ACTIVATED", "This ambassador has already activated their account.");
  const delivery = await sendInvite(row.user_id, row.full_name, row.email, row.university_name);
  return {
    userId: row.user_id, fullName: row.full_name, email: row.email, phoneNumber: row.phone_number,
    universityId: row.university_id, universityName: row.university_name, status: "invited", ...delivery,
  };
}


export async function markUniversityAmbassadorInviteSent(userId: string): Promise<{ status: "pending" | "active" }> {
  const result = await pool.query<{ activated_at: Date | null }>(
    `UPDATE university_ambassadors ua
        SET invite_sent_at = COALESCE(invite_sent_at, now())
       FROM ambassador_assignments aa
      WHERE ua.user_id = $1 AND aa.ambassador_id = ua.id AND aa.status IN ('pending', 'active')
      RETURNING ua.activated_at`,
    [userId]
  );
  if (!result.rows.length) throw new ApiError(404, "INVITATION_NOT_FOUND", "Pending ambassador invitation not found.");
  return { status: result.rows[0].activated_at ? "active" : "pending" };
}


export interface ExistingAccountMembershipApprovalInput {
  universityId: string;
  fullName: string;
  email: string;
  reason: string;
  approvedBy: string;
}

export async function createExistingAccountMembershipApproval(input: ExistingAccountMembershipApprovalInput): Promise<{
  userId: string; fullName: string; email: string; universityName: string; approvalUrl: string; expiresAt: string;
}> {
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  const reason = input.reason.trim();
  if (fullName.length < 2 || fullName.length > 120) throw new ApiError(400, "INVALID_NAME", "Enter the student's full name.");
  if (!EMAIL_RE.test(email) || email.length > 254) throw new ApiError(400, "INVALID_EMAIL", "Enter the email on the existing MealVest account.");
  if (reason.length < 8 || reason.length > 500) throw new ApiError(400, "INVALID_REASON", "Provide an approval reason of at least 8 characters.");
  if (!env.appBaseUrl) throw new ApiError(503, "APP_URL_NOT_CONFIGURED", "Membership acceptance links are unavailable until APP_BASE_URL is configured.");

  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const client = await pool.connect();
  let result: { userId: string; fullName: string; email: string; universityName: string; expiresAt: string };
  try {
    await client.query("BEGIN");
    const account = await client.query<{ id: string; role: string; account_status: string; email: string }>(
      "SELECT id, role, account_status, email FROM users WHERE lower(email) = $1 FOR UPDATE",
      [email]
    );
    if (account.rows.length !== 1) throw new ApiError(404, "EXISTING_ACCOUNT_NOT_FOUND", "No existing MealVest account was found for that email.");
    const user = account.rows[0];
    if (user.role !== "student" || user.account_status !== "active") {
      throw new ApiError(409, "ACCOUNT_NOT_ELIGIBLE", "This workflow currently supports active student accounts. No account was changed.");
    }
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`ambassador-membership-approval:${input.universityId}`]);
    const university = await client.query<{ id: string; name: string; is_active: boolean }>(
      "SELECT id, name, is_active FROM universities WHERE id = $1 FOR SHARE", [input.universityId]
    );
    if (!university.rows[0]?.is_active) throw new ApiError(404, "UNIVERSITY_NOT_FOUND", "This university is unavailable.");
    const existingProfile = await client.query<{ id: string }>(
      "SELECT id FROM university_ambassadors WHERE user_id = $1 FOR UPDATE", [user.id]
    );
    if (existingProfile.rows.length) throw new ApiError(409, "AMBASSADOR_PROFILE_EXISTS", "This account already has an ambassador profile. Use the existing membership controls.");
    const occupied = await client.query(
      "SELECT 1 FROM ambassador_assignments WHERE university_id = $1 AND status IN ('pending','active','suspended') LIMIT 1 FOR UPDATE",
      [input.universityId]
    );
    if (occupied.rows.length) throw new ApiError(409, "UNIVERSITY_ALREADY_ASSIGNED", "This university already has an ambassador membership or pending invitation.");
    const profile = await client.query<{ id: string }>(
      "INSERT INTO university_ambassadors (user_id, full_name, email, phone_number, activated_at) VALUES ($1,$2,$3,NULL,NULL) RETURNING id",
      [user.id, fullName, user.email]
    );
    await client.query(
      "INSERT INTO ambassador_assignments (ambassador_id, university_id, status) VALUES ($1,$2,'pending')",
      [profile.rows[0].id, input.universityId]
    );
    const approval = await client.query<{ expires_at: Date }>(
      "INSERT INTO ambassador_membership_approvals (user_id, university_id, approved_by, approval_reason, token_hash, expires_at) VALUES ($1,$2,$3,$4,$5,NOW() + INTERVAL '72 hours') RETURNING expires_at",
      [user.id, input.universityId, input.approvedBy, reason, tokenHash]
    );
    await client.query(
      `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, target_id, outcome, metadata)
       VALUES ($1,'mealvest_admin','ambassador_existing_account_approved','ambassador_membership',$2,'success',$3::jsonb)`,
      [input.approvedBy, user.id, JSON.stringify({ userId: user.id, email: user.email, fullName, universityId: input.universityId, universityName: university.rows[0].name, reason })]
    );
    await client.query("COMMIT");
    result = { userId: user.id, fullName, email: user.email, universityName: university.rows[0].name, expiresAt: approval.rows[0].expires_at.toISOString() };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return { ...result, approvalUrl: `${env.appBaseUrl}/ambassador/accept-membership?token=${encodeURIComponent(rawToken)}` };
}

export async function acceptExistingAccountMembership(userId: string, rawToken: string): Promise<{ universityId: string; universityName: string; fullName: string }> {
  if (typeof rawToken !== "string" || rawToken.length < 30 || rawToken.length > 200) throw new ApiError(400, "INVALID_MEMBERSHIP_TOKEN", "This membership link is invalid.");
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const client = await pool.connect();
  let accepted: { universityId: string; universityName: string; fullName: string };
  try {
    await client.query("BEGIN");
    const approval = await client.query<{ id: string; user_id: string; university_id: string; approved_by: string; expires_at: Date; accepted_at: Date | null; revoked_at: Date | null; full_name: string; university_name: string }>(
      `SELECT ama.id, ama.user_id, ama.university_id, ama.approved_by, ama.expires_at, ama.accepted_at, ama.revoked_at,
              ua.full_name, un.name AS university_name
         FROM ambassador_membership_approvals ama
         JOIN university_ambassadors ua ON ua.user_id = ama.user_id
         JOIN universities un ON un.id = ama.university_id
        WHERE ama.token_hash = $1 FOR UPDATE OF ama`,
      [tokenHash]
    );
    const row = approval.rows[0];
    if (!row || row.user_id !== userId || row.revoked_at || row.accepted_at || row.expires_at.getTime() <= Date.now()) {
      throw new ApiError(400, "MEMBERSHIP_LINK_INVALID", "This link is invalid, expired, already used, or belongs to another MealVest account. Sign in to the approved student account and use its personal link.");
    }
    await client.query(
      "UPDATE ambassador_membership_approvals SET accepted_at = NOW() WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL",
      [row.id]
    );
    await client.query(
      "UPDATE ambassador_assignments SET status = 'active', updated_at = NOW() WHERE ambassador_id = (SELECT id FROM university_ambassadors WHERE user_id = $1) AND university_id = $2 AND status = 'pending'",
      [userId, row.university_id]
    );
    await client.query("UPDATE university_ambassadors SET activated_at = NOW(), updated_at = NOW() WHERE user_id = $1", [userId]);
    await client.query(
      "INSERT INTO user_roles (user_id, role, granted_by) VALUES ($1,'university_ambassador',$2) ON CONFLICT (user_id,role) DO NOTHING",
      [userId, row.approved_by]
    );
    await client.query(
      `INSERT INTO admin_audit_log (actor_user_id, actor_role, action, target_type, target_id, outcome, metadata)
       VALUES ($1,'student','ambassador_membership_accepted','ambassador_membership',$2,'success',$3::jsonb)`,
      [userId, row.id, JSON.stringify({ universityId: row.university_id, universityName: row.university_name, approvedBy: row.approved_by })]
    );
    await client.query("COMMIT");
    accepted = { universityId: row.university_id, universityName: row.university_name, fullName: row.full_name };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return accepted;
}
