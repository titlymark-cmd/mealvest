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
    if (!phone) throw new ApiError(400, "INVALID_STUDENT_PHONE", "Enter a valid registered student phone number.");
    const found = await pool.query(
      "SELECT u.id, s.full_name FROM users u JOIN students s ON s.user_id = u.id WHERE u.role = 'student' AND u.phone_number = $1 AND u.account_status = 'active' LIMIT 2",
      [phone]
    );
    if (found.rows.length === 0) throw new ApiError(404, "STUDENT_NOT_FOUND", "No active student account was found for that phone number.");
    if (found.rows.length > 1) throw new ApiError(409, "AMBIGUOUS_STUDENT", "That phone number matches multiple student accounts.");
    const student = found.rows[0];
    if (student.id === req.user!.id) throw new ApiError(400, "INVALID_RELATIONSHIP", "You cannot link an account to itself.");
    const inserted = await pool.query(
      "INSERT INTO family_relationships (parent_user_id, student_user_id, relationship_label, status, accepted_at) VALUES ($1, $2, $3, 'active', now()) ON CONFLICT (parent_user_id, student_user_id) DO UPDATE SET relationship_label = EXCLUDED.relationship_label, status = 'active', accepted_at = COALESCE(family_relationships.accepted_at, now()), updated_at = now() RETURNING id, status, relationship_label, created_at",
      [req.user!.id, student.id, parsed.data.relationship]
    );
    let sms: { sent: boolean; messageId?: string; error?: string } = { sent: false, error: "SMS is not configured yet." };
    if (isSmsConfigured()) {
      const familyUrl = env.appBaseUrl + "/student/family";
      try {
        const sent = await sendSMS({
          phoneNumber: phone,
          message: "MealVest: " + (req.user!.fullName || "A parent") + " has linked your student account as their " + parsed.data.relationship.toLowerCase() + ". You can sign in to view your family link and contact MealVest support if this is unexpected: " + familyUrl,
        });
        sms = { sent: true, messageId: sent.providerMessageId };
      } catch (smsError) {
        sms = { sent: false, error: smsError instanceof Error ? smsError.message : "SMS could not be sent." };
        console.error("[family-link] notification SMS failed:", smsError);
      }
    }
    res.status(201).json({ relationship: { ...inserted.rows[0], student_name: student.full_name }, sms });
  } catch (err) { next(err); }
}

export async function listParentRelationships(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const result = await pool.query(
      "SELECT fr.id, fr.relationship_label, fr.status, fr.created_at, fr.accepted_at, s.full_name AS student_name, s.institution, s.admission_number, u.phone_number AS student_phone, b.id AS budget_id, b.remaining_amount, b.amount_spent, b.spent_today, b.status AS budget_status, COALESCE(c.daily_limit, 1000) AS daily_limit, COALESCE(c.paused, false) AS paused, COALESCE(c.low_balance_alert, true) AS low_balance_alert, COALESCE(c.low_balance_threshold, 300) AS low_balance_threshold FROM family_relationships fr JOIN students s ON s.user_id = fr.student_user_id JOIN users u ON u.id = fr.student_user_id LEFT JOIN budgets b ON b.user_id = fr.student_user_id AND b.status = 'active' LEFT JOIN family_wallet_controls c ON c.student_user_id = fr.student_user_id WHERE fr.parent_user_id = $1 ORDER BY fr.created_at DESC",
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
