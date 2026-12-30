import { Response, NextFunction } from "express";
import { z } from "zod";
import { pool } from "../config/db";
import { ApiError } from "../middleware/errorHandler";
import { AuthedRequest } from "../middleware/auth";
import { normalizeKenyanPhone } from "../lib/phone";
import { env } from "../config/env";
import { cyzoraProvider } from "../services/cyzoraProvider";
import { isCyzoraConfigured } from "../services/cyzoraClient";
import { createPendingTransaction, generatePaymentReference, recordProviderTransactionId } from "../services/paymentService";
import { sendSMS, isSmsConfigured } from "../services/smsService";
import { verifyPassword } from "../lib/password";
const fundSchema = z.object({ studentPhone: z.string().trim().min(9).max(20), amount: z.number().int().min(100).max(50000) });
export async function initializeFamilyFunding(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    if (env.paymentProviderDefault !== "cyzora" || !isCyzoraConfigured()) throw new ApiError(503, "MPESA_NOT_CONFIGURED", "M-PESA payments are not enabled on this server yet.");
    const parsed = fundSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid funding details.");
    const studentPhone = normalizeKenyanPhone(parsed.data.studentPhone);
    if (!studentPhone) throw new ApiError(400, "INVALID_STUDENT_PHONE", "Enter the student's registered Kenyan phone number.");
    const student = await pool.query(`SELECT u.id, s.full_name FROM users u JOIN students s ON s.user_id = u.id WHERE u.role = 'student' AND u.phone_number = $1 AND u.account_status = 'active' LIMIT 2`, [studentPhone]);
    if (!student.rows[0]) throw new ApiError(404, "STUDENT_NOT_FOUND", "No active MealVest student was found with that registered phone number.");
    if (student.rows.length > 1) throw new ApiError(409, "AMBIGUOUS_STUDENT", "That phone number matches more than one student account. Contact support.");
    const relationship = await pool.query(
      "SELECT id FROM family_relationships WHERE parent_user_id = $1 AND student_user_id = $2 AND status = 'active'",
      [req.user!.id, student.rows[0].id]
    );
    if (!relationship.rows[0]) throw new ApiError(403, "FAMILY_LINK_REQUIRED", "The student must accept your family link request before you can fund their wallet.");
    const payer = await pool.query("SELECT email, phone_number FROM users WHERE id = $1 AND role = 'parent' AND account_status = 'active'", [req.user!.id]);
    if (!payer.rows[0]) throw new ApiError(403, "PARENT_ACCOUNT_REQUIRED", "A parent account is required.");
    const payerPhone = normalizeKenyanPhone(payer.rows[0].phone_number || "");
    if (!payerPhone) throw new ApiError(400, "PARENT_PHONE_REQUIRED", "Add a valid phone number to your parent account before funding.");
    const reference = generatePaymentReference();
    await createPendingTransaction({ userId: student.rows[0].id, payerUserId: req.user!.id, hotelId: null, amount: parsed.data.amount, phoneNumber: payerPhone, provider: "cyzora", reference, numberOfDays: 30, channel: "stk_push" });
    const charge = await cyzoraProvider.initializePayment({ userId: req.user!.id, amount: parsed.data.amount, phoneNumber: payerPhone, email: payer.rows[0].email, reference });
    await recordProviderTransactionId(reference, charge.providerReference);
    res.status(201).json({ reference, provider: "cyzora", displayText: charge.displayText, studentName: student.rows[0].full_name, amount: parsed.data.amount });
  } catch (err) { next(err); }
}


const relationshipSchema = z.object({
  studentPhone: z.string().trim().min(9).max(20),
  // Older clients sent Parent; normalize it to the supported Guardian label.
  relationship: z.preprocess(value => value === "Parent" || value == null ? "Guardian" : value, z.enum(["Mother", "Father", "Guardian", "Other"])).default("Guardian"),
});

export async function createFamilyRelationship(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = relationshipSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid student details.");
    const phone = normalizeKenyanPhone(parsed.data.studentPhone);
    if (!phone) throw new ApiError(400, "INVALID_STUDENT_PHONE", "Enter a valid Kenyan mobile number.");
    const parent = await pool.query(
      "SELECT COALESCE(fp.full_name, 'A parent') AS full_name FROM family_parents fp WHERE fp.user_id = $1",
      [req.user!.id]
    );
    const parentName = parent.rows[0]?.full_name || "A parent";
    const found = await pool.query(
      "SELECT u.id, s.full_name FROM users u JOIN students s ON s.user_id = u.id WHERE u.role = 'student' AND u.phone_number = $1 AND u.account_status = 'active' LIMIT 2",
      [phone]
    );
    if (found.rows.length > 1) throw new ApiError(409, "AMBIGUOUS_STUDENT", "That phone number matches multiple student accounts.");
    let invitationType: "existing_student" | "new_student";
    let studentName: string | null = null;
    let relationshipId: string | null = null;
    if (found.rows[0]) {
      const student = found.rows[0];
      if (student.id === req.user!.id) throw new ApiError(400, "INVALID_RELATIONSHIP", "You cannot link an account to itself.");
      const inserted = await pool.query(
        "INSERT INTO family_relationships (parent_user_id, student_user_id, relationship_label, status) VALUES ($1, $2, $3, 'pending') ON CONFLICT (parent_user_id, student_user_id) DO UPDATE SET relationship_label = EXCLUDED.relationship_label, status = CASE WHEN family_relationships.status = 'active' THEN 'active' ELSE 'pending' END, updated_at = now() RETURNING id, status, relationship_label, created_at",
        [req.user!.id, student.id, parsed.data.relationship]
      );
      relationshipId = inserted.rows[0].id;
      studentName = student.full_name;
      invitationType = "existing_student";
    } else {
      await pool.query(
        "INSERT INTO family_invites (parent_user_id, student_phone, relationship_label, status) VALUES ($1, $2, $3, 'pending') ON CONFLICT (parent_user_id, student_phone) DO UPDATE SET relationship_label = EXCLUDED.relationship_label, status = 'pending', updated_at = now()",
        [req.user!.id, phone, parsed.data.relationship]
      );
      invitationType = "new_student";
    }

    const registrationUrl = env.appBaseUrl.replace(/\/$/, "") + "/register/student";
    const inviteUrl = registrationUrl + "?phone=" + encodeURIComponent(phone);
    const message = invitationType === "existing_student"
      ? "Hello! " + parentName + " has invited you to link your MealVest student account as their " + parsed.data.relationship.toLowerCase() + ". Sign in to MealVest and review the family request: " + inviteUrl
      : "Hello! " + parentName + " invites you to join MealVest for easier student meal planning and funding. Create your student account using this link: " + inviteUrl + ". Your phone number is prefilled. After registering, accept the family request so your parent can fund your wallet.";
    let sms: { sent: boolean; messageId?: string; error?: string } = { sent: false, error: "SMS is not configured yet." };
    if (isSmsConfigured()) {
      try {
        const sent = await sendSMS({ phoneNumber: phone, message });
        sms = { sent: true, messageId: sent.providerMessageId };
      } catch (smsError) {
        sms = { sent: false, error: smsError instanceof Error ? smsError.message : "SMS could not be sent." };
        console.error("[family-invite] notification SMS failed:", smsError);
      }
    }
    res.status(201).json({
      invitationType,
      inviteUrl,
      relationship: relationshipId ? { id: relationshipId, status: "pending", student_name: studentName } : null,
      sms,
      message: invitationType === "new_student"
        ? "Invitation saved. The student can register with this phone number; the family request will then be available for approval."
        : "Family request created. The student must accept it before funding is enabled.",
    });
  } catch (err) { next(err); }
}

export async function listParentRelationships(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const result = await pool.query(
      `SELECT fr.id, fr.relationship_label, fr.status, fr.created_at, fr.accepted_at,
              s.full_name AS student_name, s.institution, s.admission_number,
              u.phone_number AS student_phone, b.id AS budget_id, b.remaining_amount,
              b.amount_spent, b.spent_today, b.status AS budget_status,
              COALESCE(c.daily_limit, 1000) AS daily_limit, COALESCE(c.paused, false) AS paused,
              COALESCE(c.low_balance_alert, true) AS low_balance_alert,
              COALESCE(c.low_balance_threshold, 300) AS low_balance_threshold
         FROM family_relationships fr
         JOIN students s ON s.user_id = fr.student_user_id
         JOIN users u ON u.id = fr.student_user_id
         LEFT JOIN budgets b ON b.user_id = fr.student_user_id AND b.status = 'active'
         LEFT JOIN family_wallet_controls c ON c.student_user_id = fr.student_user_id
        WHERE fr.parent_user_id = $1
       UNION ALL
       SELECT fi.id, fi.relationship_label, 'pending' AS status, fi.created_at, NULL::timestamptz AS accepted_at,
              'Awaiting student registration' AS student_name, NULL::text AS institution, NULL::text AS admission_number,
              fi.student_phone, NULL::uuid AS budget_id, NULL::numeric AS remaining_amount,
              NULL::numeric AS amount_spent, NULL::numeric AS spent_today, NULL::text AS budget_status,
              1000::numeric AS daily_limit, false AS paused, true AS low_balance_alert, 300::numeric AS low_balance_threshold
         FROM family_invites fi
        WHERE fi.parent_user_id = $1 AND fi.status = 'pending'
       ORDER BY created_at DESC`,
      [req.user!.id]
    );
    res.json({ relationships: result.rows });
  } catch (err) { next(err); }
}

export async function listStudentFamilyRequests(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const result = await pool.query(
      "SELECT fr.id, fr.relationship_label, fr.status, fr.created_at, fp.full_name AS parent_name, u.email AS parent_email, u.phone_number AS parent_phone FROM family_relationships fr JOIN family_parents fp ON fp.user_id = fr.parent_user_id JOIN users u ON u.id = fr.parent_user_id WHERE fr.student_user_id = $1 AND fr.status = 'pending' ORDER BY fr.created_at DESC",
      [req.user!.id]
    );
    res.json({ requests: result.rows });
  } catch (err) { next(err); }
}

export async function respondToFamilyRequest(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = z.object({ action: z.enum(["accept", "decline"]) }).safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Choose accept or decline.");
    const result = await pool.query(
      "UPDATE family_relationships SET status = $1, accepted_at = CASE WHEN $1 = 'active' THEN now() ELSE NULL END WHERE id = $2 AND student_user_id = $3 AND status = 'pending' RETURNING id, status",
      [parsed.data.action === "accept" ? "active" : "declined", req.params.relationshipId, req.user!.id]
    );
    if (!result.rows[0]) throw new ApiError(404, "FAMILY_REQUEST_NOT_FOUND", "This family request is no longer pending.");
    res.json({ relationship: result.rows[0] });
  } catch (err) {
    if ((err as { code?: string })?.code === "23505") {
      return next(new ApiError(409, "FAMILY_CONTROLLER_EXISTS", "Another parent is already linked to your wallet. Ask them to unlink first."));
    }
    next(err);
  }
}

export async function updateFamilyWalletControls(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = z.object({
      dailyLimit: z.number().min(0).max(50000),
      paused: z.boolean(),
      lowBalanceAlert: z.boolean(),
      lowBalanceThreshold: z.number().min(0).max(50000).default(300),
    }).safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid wallet controls.");
    const linked = await pool.query(
      "SELECT student_user_id FROM family_relationships WHERE id = $1 AND parent_user_id = $2 AND status = 'active'",
      [req.params.relationshipId, req.user!.id]
    );
    if (!linked.rows[0]) throw new ApiError(404, "FAMILY_LINK_NOT_FOUND", "An accepted family link is required to manage this wallet.");
    const studentId = linked.rows[0].student_user_id;
    const saved = await pool.query(
      "INSERT INTO family_wallet_controls (student_user_id, parent_user_id, daily_limit, paused, low_balance_alert, low_balance_threshold) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (student_user_id) DO UPDATE SET parent_user_id = EXCLUDED.parent_user_id, daily_limit = EXCLUDED.daily_limit, paused = EXCLUDED.paused, low_balance_alert = EXCLUDED.low_balance_alert, low_balance_threshold = EXCLUDED.low_balance_threshold RETURNING daily_limit, paused, low_balance_alert, low_balance_threshold",
      [studentId, req.user!.id, parsed.data.dailyLimit, parsed.data.paused, parsed.data.lowBalanceAlert, parsed.data.lowBalanceThreshold]
    );
    res.json({ controls: saved.rows[0] });
  } catch (err) { next(err); }
}


export async function revokeFamilyRelationship(req: AuthedRequest, res: Response, next: NextFunction) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      "UPDATE family_relationships SET status = 'revoked' WHERE id = $1 AND parent_user_id = $2 AND status = 'active' RETURNING student_user_id",
      [req.params.relationshipId, req.user!.id]
    );
    if (!result.rows[0]) throw new ApiError(404, "FAMILY_LINK_NOT_FOUND", "No active family link was found.");
    await client.query("DELETE FROM family_wallet_controls WHERE student_user_id = $1 AND parent_user_id = $2", [result.rows[0].student_user_id, req.user!.id]);
    await client.query("COMMIT");
    res.json({ revoked: true });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}


const parentProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phoneNumber: z.string().trim().min(9).max(20),
  email: z.string().trim().email().max(254),
  currentPassword: z.string().min(1).max(128),
});
export async function getParentProfile(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const result = await pool.query(
      "SELECT u.email, u.phone_number, fp.full_name FROM users u JOIN family_parents fp ON fp.user_id = u.id WHERE u.id = $1 AND u.role = 'parent'",
      [req.user!.id]
    );
    if (!result.rows[0]) throw new ApiError(404, "PROFILE_NOT_FOUND", "Parent profile not found.");
    res.json({ profile: result.rows[0] });
  } catch (err) { next(err); }
}
export async function updateParentProfile(req: AuthedRequest, res: Response, next: NextFunction) {
  const parsed = parentProfileSchema.safeParse(req.body);
  if (!parsed.success) return next(new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid profile details."));
  const phone = normalizeKenyanPhone(parsed.data.phoneNumber);
  if (!phone) return next(new ApiError(400, "INVALID_PHONE_NUMBER", "Enter a valid Kenyan phone number."));
  const email = parsed.data.email.trim().toLowerCase();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query<{ password_hash: string | null }>("SELECT password_hash FROM users WHERE id = $1 AND role = 'parent' FOR UPDATE", [req.user!.id]);
    if (!current.rows[0]) throw new ApiError(404, "PROFILE_NOT_FOUND", "Parent profile not found.");
    if (!current.rows[0].password_hash || !(await verifyPassword(parsed.data.currentPassword, current.rows[0].password_hash))) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "Your current password is incorrect.");
    }
    const collision = await client.query("SELECT id FROM users WHERE (LOWER(email) = $1 OR phone_number = $2) AND id <> $3 LIMIT 1", [email, phone, req.user!.id]);
    if (collision.rows.length) throw new ApiError(409, "ACCOUNT_EXISTS", "That email or phone number is already in use.");
    await client.query(
      "UPDATE users SET email = $1, phone_number = $2, email_verified = CASE WHEN LOWER(email) <> $1 THEN false ELSE email_verified END, email_verified_at = CASE WHEN LOWER(email) <> $1 THEN NULL ELSE email_verified_at END, phone_verified = CASE WHEN phone_number <> $2 THEN false ELSE phone_verified END, phone_verified_at = CASE WHEN phone_number <> $2 THEN NULL ELSE phone_verified_at END, updated_at = now() WHERE id = $3",
      [email, phone, req.user!.id]
    );
    await client.query("UPDATE family_parents SET full_name = $1 WHERE user_id = $2", [parsed.data.fullName.trim(), req.user!.id]);
    await client.query("COMMIT");
    res.json({ updated: true, profile: { fullName: parsed.data.fullName.trim(), email, phoneNumber: phone } });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if ((err as { code?: string }).code === "23505") return next(new ApiError(409, "ACCOUNT_EXISTS", "That email or phone number is already in use."));
    next(err);
  } finally { client.release(); }
}
