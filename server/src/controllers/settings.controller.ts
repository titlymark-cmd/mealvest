import { Response, NextFunction, Request } from "express";
import { z } from "zod";
import { AuthedRequest } from "../middleware/auth";
import { pool } from "../config/db";
import { ApiError } from "../middleware/errorHandler";

const CUSTOMER_CARE_KEY = "customer_care_phone";

const commissionSettingsSchema = z.object({
  hotelOrderPercent: z.number().finite().min(0).max(100).optional(),
  studentWithdrawalPercent: z.number().finite().min(0).max(100).optional(),
});

const onboardingSchema = z.object({
  status: z.enum(["completed", "skipped"]),
});

export async function getOnboardingStatus(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const role = req.user!.role === "student" ? "student" : "hotel_owner";
    const result = await pool.query(
      "SELECT status, completed_at FROM user_onboarding WHERE user_id = $1 AND role = $2",
      [req.user!.id, role]
    );
    res.json({ onboarding: result.rows[0] ?? { status: "pending", completed_at: null } });
  } catch (err) {
    next(err);
  }
}

export async function updateOnboardingStatus(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = onboardingSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid onboarding status.");
    const role = req.user!.role === "student" ? "student" : "hotel_owner";
    const result = await pool.query(
      `INSERT INTO user_onboarding (user_id, role, status, completed_at, updated_at)
       VALUES ($1, $2, $3, CASE WHEN $3 = 'pending' THEN NULL ELSE now() END, now())
       ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, status = EXCLUDED.status,
         completed_at = CASE WHEN EXCLUDED.status = 'pending' THEN NULL ELSE now() END, updated_at = now()
       RETURNING status, completed_at`,
      [req.user!.id, role, parsed.data.status]
    );
    res.json({ onboarding: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function getCommissionSettings(_req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const result = await pool.query(
      `SELECT key, value FROM platform_settings
       WHERE key IN ('hotel_order_commission_percent', 'savings_withdrawal_fee_percent')`
    );
    const values = Object.fromEntries(result.rows.map((row) => [row.key, Number(row.value)]));
    res.json({
      hotelOrderPercent: values.hotel_order_commission_percent ?? 10,
      studentWithdrawalPercent: values.savings_withdrawal_fee_percent ?? 5,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateCommissionSettings(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = commissionSettingsSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid commission setting.");
    if (parsed.data.hotelOrderPercent === undefined && parsed.data.studentWithdrawalPercent === undefined) {
      throw new ApiError(400, "VALIDATION_ERROR", "Provide at least one commission setting.");
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (parsed.data.hotelOrderPercent !== undefined) {
        await client.query(
          `INSERT INTO platform_settings (key, value, updated_at, updated_by)
           VALUES ('hotel_order_commission_percent', $1::text, now(), $2)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
          [String(parsed.data.hotelOrderPercent), req.user!.id]
        );
      }
      if (parsed.data.studentWithdrawalPercent !== undefined) {
        await client.query(
          `INSERT INTO platform_settings (key, value, updated_at, updated_by)
           VALUES ('savings_withdrawal_fee_percent', $1::text, now(), $2)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
          [String(parsed.data.studentWithdrawalPercent), req.user!.id]
        );
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    await getCommissionSettings(req, res, next);
  } catch (err) {
    next(err);
  }
}

export async function getCustomerCarePhone(_req: Request, res: Response, next: NextFunction) {
  try {
    const result = await pool.query("SELECT value FROM platform_settings WHERE key = $1", [CUSTOMER_CARE_KEY]);
    res.json({ phone: result.rows[0]?.value ?? null });
  } catch (err) {
    next(err);
  }
}

const updateCustomerCareSchema = z.object({
  phone: z
    .string()
    .trim()
    .regex(/^0\d{9}$/, "Enter a 10-digit Kenyan number starting with 0, e.g. 0798180082."),
});

export async function updateCustomerCarePhone(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = updateCustomerCareSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid phone number.");
    }
    const result = await pool.query(
      `INSERT INTO platform_settings (key, value, updated_at, updated_by)
       VALUES ($1, $2, now(), $3)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by
       RETURNING value`,
      [CUSTOMER_CARE_KEY, parsed.data.phone, req.user!.id]
    );
    res.json({ phone: result.rows[0].value });
  } catch (err) {
    next(err);
  }
}
