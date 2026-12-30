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
