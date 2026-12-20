import { Response, NextFunction } from "express";
import { z } from "zod";
import { AuthedRequest } from "../middleware/auth";
import { pool } from "../config/db";
import * as notificationEvents from "../services/notificationEvents";
import * as budgetService from "../services/budgetService";
import * as studentPayoutService from "../services/studentPayoutService";
import { ApiError } from "../middleware/errorHandler";
import { hashPassword } from "../lib/password";
import { normalizeKenyanPhone } from "../lib/phone";
import { pinSchema } from "../schemas/authSchemas";
import { settlementMethodSchema } from "../schemas/settlementMethodSchema";
import { payoutConfigSchema, formatPayoutTime } from "../schemas/payoutModeSchema";
import { getHotelOrderCommissionPercent } from "../lib/hotelCommission";
import { imageUrlSchema } from "../schemas/hotelLocationSchema";
import { cloneDefaultMenuForHotel, DEFAULT_CATEGORY_SLUGS, initializeEmptyHotelMenu } from "../services/defaultMenuService";

const TERMS_VERSION = "2026-01-mealvest-hotel-partnership-v1";

export async function getAdminOverview(_req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const [students, hotels, orders, withdrawals] = await Promise.all([
      pool.query("SELECT COUNT(*) FROM users WHERE role = 'student'"),
      pool.query(
        `SELECT COUNT(*) AS total,
                COUNT(*) FILTER (WHERE status = 'active') AS active,
                COUNT(*) FILTER (WHERE status = 'suspended') AS suspended,
                COUNT(*) FILTER (WHERE status = 'pending_verification') AS pending
         FROM hotels`
      ),
      pool.query(
        `SELECT COUNT(*) AS total,
                COUNT(*) FILTER (WHERE created_at::date = CURRENT_DATE) AS today,
                COUNT(*) FILTER (WHERE status = 'redeemed') AS redeemed,
                COUNT(*) FILTER (WHERE status = 'paid') AS pending,
                COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled,
                COALESCE(SUM(amount) FILTER (WHERE status = 'redeemed'), 0) AS gross_transaction_value,
                COALESCE(SUM(commission_amount) FILTER (WHERE status = 'redeemed'), 0) AS mealvest_commission
         FROM orders`
      ),
      pool.query("SELECT COUNT(*) FILTER (WHERE status = 'pending') AS pending_withdrawals FROM savings_withdrawals"),
    ]);

    res.json({
      students: Number(students.rows[0].count),
      hotels: hotels.rows[0],
      orders: orders.rows[0],
      withdrawals: withdrawals.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

// -----------------------------------------------------------------
// Admin-created hotel registration — a SECOND path to creating a
// hotel_owner account alongside the public self-registration route
// (POST /api/auth/register/hotel, authService.registerHotel). Unlike
// self-registration (which starts pending_verification and gets
// assigned a commercial plan), an admin-created hotel goes live
// immediately with commercial terms (registration fee and current platform payout fee)
// and a login username the admin sets directly — real fields the
// public flow has no equivalent for. Everything else (business type,
// PIN, settlement method) reuses the exact same shared schemas as the
// public flow so the two forms collect the same real data.
// -----------------------------------------------------------------
/** Current platform-wide hotel payout fee; existing orders keep their frozen rate. */
const HOTEL_PAYOUT_COLUMNS = `COALESCE((SELECT value::numeric FROM platform_settings WHERE key = 'hotel_order_commission_percent'), 10::numeric)::numeric(5,2) AS payout_fee_percent,
              payout_mode, to_char(payout_time, 'HH24:MI') AS payout_time`;

const createHotelSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().min(9),
  email: z.string().email(),
  location: z.string().trim().max(160).optional(),
  address: z.string().trim().max(300).optional(),
  businessType: z
    .enum(["hotel", "restaurant", "cafeteria", "canteen", "food_kiosk", "cafe", "catering", "other"])
    .optional()
    .default("hotel"),
  ownerContactName: z.string().trim().min(1).max(120),
  adminUsername: z.string().trim().min(3).max(60),
  password: z.string().min(8),
  pin: pinSchema,
  payment: settlementMethodSchema,
  registrationFee: z.number().min(0).max(10000),
  payout: payoutConfigSchema.optional(),
  loyaltyIncentivePercent: z.number().min(0).max(100).optional().default(0),
  termsAccepted: z.literal(true, {
    errorMap: () => ({ message: "Hotel terms & conditions must be accepted to complete registration." }),
  }),
  contractDays: z.number().int().min(1).max(3650).optional().default(365),
});

/**
 * The platform payout fee is managed centrally by MEALVEST administrators and is not
 * configurable by individual hotels during registration.
 */
export async function createHotel(req: AuthedRequest, res: Response, next: NextFunction) {
  const client = await pool.connect();
  try {
    const parsed = createHotelSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid hotel registration.");
    }
    const d = parsed.data;

    const normalizedPhone = normalizeKenyanPhone(d.phone);
    if (!normalizedPhone) throw new ApiError(400, "INVALID_PHONE_NUMBER", "Enter a valid Kenyan phone number.");

    const passwordHash = await hashPassword(d.password);
    const pinHash = await hashPassword(d.pin);
    const startDate = new Date();
    const endDate = new Date(startDate.getTime() + d.contractDays * 24 * 60 * 60 * 1000);

    await client.query("BEGIN");

    const hotelResult = await client.query(
      `INSERT INTO hotels
         (name, location, address, business_type, contact_phone, contact_email, owner_contact_name, admin_username,
          payment_method, payment_details, registration_fee, loyalty_incentive_percent,
          terms_accepted, terms_accepted_at, terms_version, contract_start_date, contract_end_date, status,
          payout_mode, payout_time)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE,now(),$13,$14,$15,'active',$16,$17)
       RETURNING *`,
      [
        d.name,
        d.location ?? null,
        d.address ?? null,
        d.businessType,
        normalizedPhone,
        d.email.toLowerCase(),
        d.ownerContactName,
        d.adminUsername,
        d.payment.method,
        JSON.stringify(d.payment),
        d.registrationFee,
        d.loyaltyIncentivePercent,
        TERMS_VERSION,
        startDate.toISOString().slice(0, 10),
        endDate.toISOString().slice(0, 10),
        "daily",
        d.payout?.payoutTime ?? "18:00",
      ]
    );
    const hotel = hotelResult.rows[0];

    const userResult = await client.query(
      `INSERT INTO users (email, phone_number, password_hash, pin_hash, role, auth_provider, email_verified, account_status)
       VALUES ($1, $2, $3, $4, 'hotel_owner', 'password', true, 'active')
       RETURNING id`,
      [d.email.toLowerCase(), normalizedPhone, passwordHash, pinHash]
    );
    const userId = userResult.rows[0].id;

    await client.query(
      `INSERT INTO hotel_staff (user_id, hotel_id, full_name, permission_level)
       VALUES ($1, $2, $3, 'owner')`,
      [userId, hotel.id, d.ownerContactName]
    );

    await cloneDefaultMenuForHotel(hotel.id, client);

    await client.query("COMMIT");

    // Never echo the password hash back, even to the admin who just set it.
    delete hotel.payment_details_raw;
    hotel.payout_fee_percent = await getHotelOrderCommissionPercent(pool);
    delete hotel.commission_percent;
    delete hotel.commission_override_percent;
    hotel.payout_time = formatPayoutTime(hotel.payout_time);
    res.status(201).json({ hotel, loginUsername: d.adminUsername, loginEmail: d.email });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if ((err as { code?: string }).code === "23505") {
      next(new ApiError(409, "HOTEL_EXISTS", "A hotel or user with this email/phone/username already exists."));
      return;
    }
    next(err);
  } finally {
    client.release();
  }
}

const defaultMenuCategorySchema = z.object({
  slug: z.string().trim().min(1).max(40).regex(/^[a-z0-9_-]+$/),
  label: z.string().trim().min(1).max(80),
  sortOrder: z.number().int().min(0).max(999).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

const defaultMenuItemSchema = z.object({
  category: z.enum([...DEFAULT_CATEGORY_SLUGS]).default("other"),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(300).optional(),
  price: z.number().positive().max(10_000, "Price can't exceed KSh 10000.").finite(),
  imageUrl: imageUrlSchema.optional(),
  sortOrder: z.number().int().min(0).max(999).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export async function listDefaultMenuCatalogue(_req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const [categories, items] = await Promise.all([
      pool.query(`SELECT * FROM default_menu_categories WHERE is_active = TRUE ORDER BY sort_order, label, slug`),
      pool.query(`SELECT * FROM default_menu_items WHERE is_active = TRUE ORDER BY category, sort_order, name`),
    ]);
    res.json({ categories: categories.rows, items: items.rows });
  } catch (err) {
    next(err);
  }
}

export async function createDefaultMenuCategory(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = defaultMenuCategorySchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid default menu category.");
    const d = parsed.data;

    const existing = await pool.query("SELECT id FROM default_menu_categories WHERE slug = $1", [d.slug]);
    if (existing.rows.length > 0) throw new ApiError(409, "CATEGORY_EXISTS", "A default menu category with that slug already exists.");

    const result = await pool.query(
      `INSERT INTO default_menu_categories (slug, label, sort_order, is_active)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [d.slug, d.label, d.sortOrder, d.isActive]
    );
    res.status(201).json({ category: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function updateDefaultMenuCategory(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = defaultMenuCategorySchema.partial().safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid default menu category update.");
    const d = parsed.data;
    const result = await pool.query(
      `UPDATE default_menu_categories
       SET label = COALESCE($1, label),
           sort_order = COALESCE($2, sort_order),
           is_active = COALESCE($3, is_active),
           updated_at = now()
       WHERE id = $4
       RETURNING *`,
      [d.label, d.sortOrder, d.isActive, req.params.categoryId]
    );
    if (result.rows.length === 0) throw new ApiError(404, "CATEGORY_NOT_FOUND", "Default menu category not found.");
    res.json({ category: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function deleteDefaultMenuCategory(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const inUse = await pool.query("SELECT COUNT(*)::int AS count FROM default_menu_items WHERE category = (SELECT slug FROM default_menu_categories WHERE id = $1)", [req.params.categoryId]);
    if (Number(inUse.rows[0].count) > 0) {
      throw new ApiError(409, "CATEGORY_IN_USE", "This category still has default items. Remove or reassign those items before deleting it.");
    }
    const result = await pool.query("DELETE FROM default_menu_categories WHERE id = $1 RETURNING id", [req.params.categoryId]);
    if (result.rows.length === 0) throw new ApiError(404, "CATEGORY_NOT_FOUND", "Default menu category not found.");
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
}

export async function createDefaultMenuItem(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = defaultMenuItemSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid default menu item.");
    const d = parsed.data;

    const categoryExists = await pool.query("SELECT 1 FROM default_menu_categories WHERE slug = $1 AND is_active = TRUE", [d.category]);
    if (categoryExists.rows.length === 0) throw new ApiError(404, "CATEGORY_NOT_FOUND", "Please create the default category before adding items to it.");

    const result = await pool.query(
      `INSERT INTO default_menu_items (category, name, description, price, image_url, sort_order, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [d.category, d.name, d.description ?? null, d.price, d.imageUrl ?? null, d.sortOrder, d.isActive]
    );
    res.status(201).json({ item: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function updateDefaultMenuItem(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = defaultMenuItemSchema.partial().safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid default menu item update.");
    const d = parsed.data;

    if (d.category) {
      const categoryExists = await pool.query("SELECT 1 FROM default_menu_categories WHERE slug = $1 AND is_active = TRUE", [d.category]);
      if (categoryExists.rows.length === 0) throw new ApiError(404, "CATEGORY_NOT_FOUND", "Default menu category not found.");
    }

    const result = await pool.query(
      `UPDATE default_menu_items
       SET category = COALESCE($1, category),
           name = COALESCE($2, name),
           description = COALESCE($3, description),
           price = COALESCE($4, price),
           image_url = COALESCE($5, image_url),
           sort_order = COALESCE($6, sort_order),
           is_active = COALESCE($7, is_active),
           updated_at = now()
       WHERE id = $8
       RETURNING *`,
      [d.category, d.name, d.description, d.price, d.imageUrl, d.sortOrder, d.isActive, req.params.itemId]
    );
    if (result.rows.length === 0) throw new ApiError(404, "ITEM_NOT_FOUND", "Default menu item not found.");
    res.json({ item: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function deleteDefaultMenuItem(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const result = await pool.query("DELETE FROM default_menu_items WHERE id = $1 RETURNING id", [req.params.itemId]);
    if (result.rows.length === 0) throw new ApiError(404, "ITEM_NOT_FOUND", "Default menu item not found.");
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
}

export async function initializeEmptyHotelMenuForAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { hotelId } = req.params;
    const result = await initializeEmptyHotelMenu(hotelId);
    res.json({
      hotelId,
      initialized: result.initialized,
      cloned: result.cloned,
      reason: result.reason,
      skipped: !result.initialized,
    });
  } catch (err) {
    if ((err as Error).message === "HOTEL_NOT_FOUND") {
      next(new ApiError(404, "HOTEL_NOT_FOUND", "Hotel not found."));
      return;
    }
    next(err);
  }
}

export async function suspendHotel(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { hotelId } = req.params;
    const result = await pool.query(
      "UPDATE hotels SET status = 'suspended', updated_at = now() WHERE id = $1 RETURNING id, name, status",
      [hotelId]
    );
    if (result.rows.length === 0) throw new ApiError(404, "HOTEL_NOT_FOUND", "Hotel not found.");
    res.json({ hotel: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function reactivateHotel(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { hotelId } = req.params;
    const result = await pool.query(
      "UPDATE hotels SET status = 'active', updated_at = now() WHERE id = $1 RETURNING id, name, status",
      [hotelId]
    );
    if (result.rows.length === 0) throw new ApiError(404, "HOTEL_NOT_FOUND", "Hotel not found.");
    res.json({ hotel: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/admin/hotels/:hotelId/payout-settings — change a hotel's
 * daily payout time. Unpaid earnings and reserved payout amounts are
 * untouched.
 * The UPDATE takes the hotel row lock the payout claim also uses, so it
 * serialises with an in-flight reservation.
 */
export async function updateHotelPayoutSettings(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { hotelId } = req.params;
    const parsed = payoutConfigSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid payout settings.");
    const d = parsed.data;

    const result = await pool.query(
      `UPDATE hotels SET payout_time = $1::time, updated_at = now()
       WHERE id = $2
       RETURNING id, name, ${HOTEL_PAYOUT_COLUMNS}`,
      [d.payoutTime, hotelId]
    );
    if (result.rows.length === 0) throw new ApiError(404, "HOTEL_NOT_FOUND", "Hotel not found.");
    res.json({ hotel: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function listHotels(_req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const result = await pool.query(
      `SELECT id, name, location, status, contract_start_date, contract_end_date,
              registration_fee, ${HOTEL_PAYOUT_COLUMNS}, loyalty_incentive_percent, payment_method,
              image_url, created_at
       FROM hotels ORDER BY created_at DESC`
    );
    res.json({ hotels: result.rows });
  } catch (err) {
    next(err);
  }
}

/**
 * Platform-wide order view with the filters the spec calls for.
 * hotelId/studentId/status/from/to are all optional; passing none
 * returns everything (bounded to the most recent 200).
 */
export async function listAllOrders(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { hotelId, studentId, status, from, to } = req.query as Record<string, string | undefined>;

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (hotelId) { params.push(hotelId); conditions.push(`o.hotel_id = $${params.length}`); }
    if (studentId) { params.push(studentId); conditions.push(`o.user_id = $${params.length}`); }
    if (status) { params.push(status); conditions.push(`o.status = $${params.length}`); }
    if (from) { params.push(from); conditions.push(`o.created_at >= $${params.length}`); }
    if (to) { params.push(to); conditions.push(`o.created_at <= $${params.length}`); }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const result = await pool.query(
      `SELECT o.*, h.name AS hotel_name, u.email AS student_email
       FROM orders o
       JOIN hotels h ON h.id = o.hotel_id
       JOIN users u ON u.id = o.user_id
       ${where}
       ORDER BY o.created_at DESC
       LIMIT 200`,
      params
    );
    res.json({ orders: result.rows });
  } catch (err) {
    next(err);
  }
}

/**
 * status=unresolved (the default for the admin "Follow-up" list) means
 * "not yet completed" — pending/processing/failed/rejected — since
 * those are the withdrawals that still need someone's attention.
 * Passing an explicit status (including 'completed') overrides that.
 */
export async function listWithdrawals(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const status = req.query.status as string | undefined;
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (status && status !== "unresolved") {
      params.push(status);
      conditions.push(`w.status = $${params.length}`);
    } else if (!status || status === "unresolved") {
      conditions.push(`w.status IN ('pending', 'processing', 'failed', 'rejected')`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const result = await pool.query(
      `SELECT w.*, u.email AS student_email, s.full_name AS student_name, h.name AS hotel_name,
              COALESCE((
                SELECT json_agg(a ORDER BY a.attempt_number DESC)
                FROM savings_withdrawal_attempts a
                WHERE a.withdrawal_id = w.id
              ), '[]'::json) AS attempts
       FROM savings_withdrawals w
       JOIN users u ON u.id = w.user_id
       LEFT JOIN students s ON s.user_id = w.user_id
       LEFT JOIN hotels h ON h.id = w.hotel_id
       ${where}
       ORDER BY w.created_at DESC LIMIT 200`,
      params
    );
    res.json({ withdrawals: result.rows });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/admin/ledger?date=YYYY-MM-DD (defaults to today)
 *
 * Every figure here comes from a real, already-frozen column —
 * nothing is estimated or extrapolated:
 *   - plansCollected: successful M-Pesa top-ups (transactions.type =
 *     'budget_topup') on that date — this is the ONLY transaction
 *     type this codebase ever actually creates (order redemption
 *     spends from an already-topped-up budget, it doesn't create a
 *     fresh transaction row).
 *   - mealsRedeemed: orders actually redeemed that date (real
 *     redeemed_at timestamp, not order-creation time).
 *   - failedPayments: failed top-up attempts that date.
 *   - commissionEarned: orders.commission_amount, frozen onto the
 *     order at redemption time (migration 020) — not recomputed here.
 */
export async function getDailyLedger(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const dateParam = req.query.date as string | undefined;
    const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
    if (dateParam && !dateSchema.safeParse(dateParam).success) {
      throw new ApiError(400, "VALIDATION_ERROR", "date must be in YYYY-MM-DD format.");
    }
    const date = dateParam || null; // NULL -> CURRENT_DATE in SQL below

    const [plans, meals, failed, commission] = await Promise.all([
      pool.query(
        `SELECT COALESCE(SUM(amount), 0) AS amount, COUNT(*) AS count
         FROM transactions
         WHERE type = 'budget_topup' AND status = 'success'
           AND created_at::date = COALESCE($1::date, CURRENT_DATE)`,
        [date]
      ),
      pool.query(
        `SELECT COALESCE(SUM(amount), 0) AS amount, COUNT(*) AS count
         FROM orders
         WHERE status = 'redeemed' AND redeemed_at::date = COALESCE($1::date, CURRENT_DATE)`,
        [date]
      ),
      pool.query(
        `SELECT COALESCE(SUM(amount), 0) AS amount, COUNT(*) AS count
         FROM transactions
         WHERE status = 'failed' AND created_at::date = COALESCE($1::date, CURRENT_DATE)`,
        [date]
      ),
      pool.query(
        `SELECT COALESCE(SUM(commission_amount), 0) AS amount, COUNT(*) AS count
         FROM orders
         WHERE status = 'redeemed' AND redeemed_at::date = COALESCE($1::date, CURRENT_DATE)`,
        [date]
      ),
    ]);

    res.json({
      date: dateParam || new Date().toISOString().slice(0, 10),
      plansCollected: plans.rows[0],
      mealsRedeemed: meals.rows[0],
      failedPayments: failed.rows[0],
      commissionEarned: commission.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/admin/hotels/top?period=today|all&limit=5
 *
 * Ranks active hotels by real redeemed-order revenue — never a
 * fabricated "popularity" score. Hotels with zero redeemed orders in
 * the window are excluded rather than shown with a misleading KSh 0.
 */
export async function getTopHotels(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const period = req.query.period === "all" ? "all" : "today";
    const limitParam = Number(req.query.limit);
    const limit = Number.isFinite(limitParam) && limitParam > 0 && limitParam <= 20 ? Math.floor(limitParam) : 5;

    const dateFilter = period === "today" ? "AND o.redeemed_at::date = CURRENT_DATE" : "";
    const result = await pool.query(
      `SELECT h.id, h.name, h.location,
              COALESCE(SUM(o.amount), 0) AS revenue,
              COUNT(o.id) AS orders_count
       FROM hotels h
       JOIN orders o ON o.hotel_id = h.id AND o.status = 'redeemed' ${dateFilter}
       WHERE h.status = 'active'
       GROUP BY h.id
       HAVING COALESCE(SUM(o.amount), 0) > 0
       ORDER BY revenue DESC
       LIMIT $1`,
      [limit]
    );

    res.json({ period, hotels: result.rows });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/admin/alerts
 *
 * "Needs attention" = things with a real pending action, composed
 * from two already-real states — never a synthetic health score:
 *   - hotels stuck at status='pending_verification' (an approve action
 *     genuinely exists for these — see approveHotel/reactivateHotel)
 *   - recently failed M-Pesa top-ups (real transactions.status='failed'
 *     rows, not a made-up "issue" count)
 */
export async function getAlerts(_req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const [pendingHotels, failedPayments] = await Promise.all([
      pool.query(
        `SELECT id, name, location, created_at
         FROM hotels
         WHERE status = 'pending_verification'
         ORDER BY created_at ASC
         LIMIT 10`
      ),
      pool.query(
        `SELECT t.id, t.amount, t.created_at, t.result_description,
                s.full_name AS student_name, u.email AS student_email, h.name AS hotel_name
         FROM transactions t
         JOIN users u ON u.id = t.user_id
         LEFT JOIN students s ON s.user_id = t.user_id
         LEFT JOIN hotels h ON h.id = t.hotel_id
         WHERE t.status = 'failed'
         ORDER BY t.created_at DESC
         LIMIT 10`
      ),
    ]);

    res.json({
      pendingHotels: pendingHotels.rows,
      failedPayments: failedPayments.rows,
      totalCount: pendingHotels.rows.length + failedPayments.rows.length,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/admin/students?search=<name>
 *
 * Each student's CURRENT plan is their most recent active budget row
 * (a student can have older completed/cancelled budgets, but only one
 * active one at a time per budgetService's own invariant) — real
 * amount/duration/hotel columns, never estimated. Students with no
 * active budget still show up, with a null plan the frontend renders
 * as "No active plan" rather than inventing one.
 */
/**
 * GET /api/admin/analytics/revenue?days=7|30|90
 *
 * Everything here comes from the same frozen columns getDailyLedger
 * already trusts (orders.commission_amount, frozen at redemption time)
 * — this just widens the window from "today" to a real time series and
 * lifetime totals, and adds a by-hotel commission breakdown. Nothing
 * new is computed or estimated; it's the same source of truth, sliced
 * differently for a trend view instead of a single day.
 */
const ANALYTICS_DAY_OPTIONS = [7, 30, 90] as const;
const ANALYTICS_MAX_RANGE_DAYS = 366;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Resolves the analytics window. Either an explicit custom range
 * (?from=YYYY-MM-DD&to=YYYY-MM-DD, inclusive, at most a year) or one
 * of the preset day counts (?days=7|30|90, ending today). Dates are
 * validated as real calendar dates before touching SQL.
 */
function resolveAnalyticsWindow(query: Record<string, unknown>): { from: string; to: string; days: number; preset: boolean } {
  const fromParam = typeof query.from === "string" ? query.from : undefined;
  const toParam = typeof query.to === "string" ? query.to : undefined;
  if (fromParam || toParam) {
    if (!fromParam || !toParam || !ISO_DATE.test(fromParam) || !ISO_DATE.test(toParam)) {
      throw new ApiError(400, "VALIDATION_ERROR", "from and to must both be given as YYYY-MM-DD.");
    }
    const from = new Date(fromParam + "T00:00:00Z");
    const to = new Date(toParam + "T00:00:00Z");
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from.toISOString().slice(0, 10) !== fromParam || to.toISOString().slice(0, 10) !== toParam) {
      throw new ApiError(400, "VALIDATION_ERROR", "from/to are not valid calendar dates.");
    }
    if (to < from) throw new ApiError(400, "VALIDATION_ERROR", "to must not be before from.");
    const days = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
    if (days > ANALYTICS_MAX_RANGE_DAYS) {
      throw new ApiError(400, "VALIDATION_ERROR", `Date range may cover at most ${ANALYTICS_MAX_RANGE_DAYS} days.`);
    }
    return { from: fromParam, to: toParam, days, preset: false };
  }
  const daysParam = Number(query.days);
  const days = (ANALYTICS_DAY_OPTIONS as readonly number[]).includes(daysParam) ? daysParam : 30;
  const to = new Date();
  const from = new Date(to.getTime() - (days - 1) * 86_400_000);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10), days, preset: true };
}

export async function getRevenueAnalytics(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const window = resolveAnalyticsWindow(req.query as Record<string, unknown>);
    const { from, to, days } = window;

    const [lifetime, daily, byHotel] = await Promise.all([
      // Lifetime totals — never bounded by the selected window, so the
      // headline "how much has MEALVEST made, ever" figure doesn't
      // silently change meaning when someone picks a different range.
      pool.query(
        `SELECT
           COALESCE(SUM(amount) FILTER (WHERE status = 'redeemed'), 0) AS gross_transaction_value,
           COALESCE(SUM(commission_amount) FILTER (WHERE status = 'redeemed'), 0) AS total_commission,
           COUNT(*) FILTER (WHERE status = 'redeemed') AS total_redeemed,
           (SELECT COALESCE(SUM(amount), 0) FROM transactions WHERE type = 'budget_topup' AND status = 'success') AS total_plans_collected,
           (SELECT COUNT(*) FROM transactions WHERE type = 'budget_topup' AND status = 'success') AS total_plans_count
         FROM orders`
      ),
      // Zero-filled daily series over the window — a day with no
      // activity shows as a real 0, not a gap the chart has to guess
      // how to draw.
      pool.query(
        `SELECT d::date AS date,
                COALESCE(o_agg.gross, 0) AS gross,
                COALESCE(o_agg.commission, 0) AS commission,
                COALESCE(o_agg.orders_count, 0) AS orders_count,
                COALESCE(t_agg.plans_amount, 0) AS plans_amount
         FROM generate_series($1::date, $2::date, INTERVAL '1 day') AS d
         LEFT JOIN (
           SELECT redeemed_at::date AS date,
                  SUM(amount) AS gross, SUM(commission_amount) AS commission, COUNT(*) AS orders_count
           FROM orders
           WHERE status = 'redeemed' AND redeemed_at::date BETWEEN $1::date AND $2::date
           GROUP BY redeemed_at::date
         ) o_agg ON o_agg.date = d::date
         LEFT JOIN (
           SELECT created_at::date AS date, SUM(amount) AS plans_amount
           FROM transactions
           WHERE type = 'budget_topup' AND status = 'success'
             AND created_at::date BETWEEN $1::date AND $2::date
           GROUP BY created_at::date
         ) t_agg ON t_agg.date = d::date
         ORDER BY d ASC`,
        [from, to]
      ),
      // Which hotels actually generated MEALVEST's commission in this
      // window — distinct from getTopHotels (which ranks by the
      // hotel's own gross revenue); zero-commission hotels are
      // excluded rather than shown with a misleading KSh 0.
      pool.query(
        `SELECT h.id, h.name,
                COALESCE(SUM(o.amount), 0) AS gross,
                COALESCE(SUM(o.commission_amount), 0) AS commission,
                COUNT(o.id) AS orders_count
         FROM hotels h
         JOIN orders o ON o.hotel_id = h.id AND o.status = 'redeemed'
           AND o.redeemed_at::date BETWEEN $1::date AND $2::date
         GROUP BY h.id
         HAVING COALESCE(SUM(o.commission_amount), 0) > 0
         ORDER BY commission DESC
         LIMIT 10`,
        [from, to]
      ),
    ]);

    // Window totals — what the selected dates add up to, alongside the
    // unchanging lifetime figures.
    const windowTotals = daily.rows.reduce(
      (acc, r) => ({
        gross: acc.gross + Number(r.gross),
        commission: acc.commission + Number(r.commission),
        orders_count: acc.orders_count + Number(r.orders_count),
        plans_amount: acc.plans_amount + Number(r.plans_amount),
      }),
      { gross: 0, commission: 0, orders_count: 0, plans_amount: 0 }
    );

    res.json({
      days,
      from,
      to,
      preset: window.preset,
      lifetime: lifetime.rows[0],
      window: windowTotals,
      daily: daily.rows,
      byHotel: byHotel.rows,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/admin/students/:userId
 *
 * A single student's full profile for the admin detail view. Returns
 * the user + student columns, the current active budget (if any), and
 * lifetime order stats — but NEVER password_hash or pin_hash: those are
 * not selected at all, so they can't leak through this endpoint even by
 * accident.
 */
export async function getStudentDetail(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { userId } = req.params;

    const profile = await pool.query(
      `SELECT u.id, u.email, u.phone_number, u.alternate_phone_number, u.account_status,
              u.auth_provider, u.email_verified, u.created_at,
              s.full_name, s.institution, s.admission_number, s.avatar_url
       FROM users u
       JOIN students s ON s.user_id = u.id
       WHERE u.id = $1 AND u.role = 'student'`,
      [userId]
    );
    if (profile.rows.length === 0) throw new ApiError(404, "STUDENT_NOT_FOUND", "Student not found.");

    const [budget, stats, recent] = await Promise.all([
      pool.query(
        `SELECT b.id, b.total_amount, b.remaining_amount, b.daily_allowance,
                b.number_of_days, b.start_date, b.end_date, b.status, h.name AS hotel_name
         FROM budgets b
         LEFT JOIN hotels h ON h.id = b.hotel_id
         WHERE b.user_id = $1 AND b.status = 'active'
         ORDER BY b.created_at DESC LIMIT 1`,
        [userId]
      ),
      pool.query(
        `SELECT COUNT(*) AS total_orders,
                COUNT(*) FILTER (WHERE status = 'redeemed') AS redeemed_orders,
                COALESCE(SUM(amount) FILTER (WHERE status = 'redeemed'), 0) AS total_spent,
                MAX(created_at) AS last_order_at
         FROM orders WHERE user_id = $1`,
        [userId]
      ),
      pool.query(
        `SELECT o.id, o.amount, o.status, o.created_at, h.name AS hotel_name
         FROM orders o
         LEFT JOIN hotels h ON h.id = o.hotel_id
         WHERE o.user_id = $1
         ORDER BY o.created_at DESC LIMIT 5`,
        [userId]
      ),
    ]);

    res.json({
      student: profile.rows[0],
      currentBudget: budget.rows[0] || null,
      stats: stats.rows[0],
      recentOrders: recent.rows,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/admin/hotels/:hotelId
 *
 * A single hotel's full profile for the admin detail view: the hotel
 * columns, its owner's contact (from the owner hotel_staff row), and
 * lifetime stats. `removable` is true only when the hotel has no order
 * or payout history — the exact condition under which deleteHotel can
 * actually hard-delete it (orders/payouts are ON DELETE RESTRICT), so
 * the UI can show Remove as enabled vs. "suspend instead".
 */
export async function getHotelDetail(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { hotelId } = req.params;

    const hotel = await pool.query(
      `SELECT id, name, location, address, business_type, status,
              contact_phone, contact_email, owner_contact_name, admin_username,
              payment_method, payment_details,
              registration_fee, ${HOTEL_PAYOUT_COLUMNS}, loyalty_incentive_percent,
              terms_accepted, terms_accepted_at, terms_version,
              contract_start_date, contract_end_date, image_url, created_at, updated_at
       FROM hotels WHERE id = $1`,
      [hotelId]
    );
    if (hotel.rows.length === 0) throw new ApiError(404, "HOTEL_NOT_FOUND", "Hotel not found.");

    const [owner, stats, counts, payouts] = await Promise.all([
      pool.query(
        `SELECT st.full_name, u.email, u.phone_number
         FROM hotel_staff st
         JOIN users u ON u.id = st.user_id
         WHERE st.hotel_id = $1 AND st.permission_level = 'owner'
         ORDER BY st.created_at ASC LIMIT 1`,
        [hotelId]
      ),
      pool.query(
        `SELECT COUNT(*) AS total_orders,
                COUNT(*) FILTER (WHERE status = 'redeemed') AS redeemed_orders,
                COALESCE(SUM(amount) FILTER (WHERE status = 'redeemed'), 0) AS gross_redeemed,
                MAX(created_at) AS last_order_at
         FROM orders WHERE hotel_id = $1`,
        [hotelId]
      ),
      pool.query(
        `SELECT
           (SELECT COUNT(*) FROM hotel_staff WHERE hotel_id = $1) AS staff_count,
           (SELECT COUNT(*) FROM menu_items WHERE hotel_id = $1) AS menu_count`,
        [hotelId]
      ),
      pool.query("SELECT COUNT(*) AS payout_count FROM hotel_payouts WHERE hotel_id = $1", [hotelId]),
    ]);

    const totalOrders = Number(stats.rows[0].total_orders);
    const payoutCount = Number(payouts.rows[0].payout_count);

    res.json({
      hotel: hotel.rows[0],
      owner: owner.rows[0] || null,
      stats: stats.rows[0],
      counts: counts.rows[0],
      removable: totalOrders === 0 && payoutCount === 0,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/admin/hotels/:hotelId
 *
 * Permanently removes a hotel that has no financial history. orders and
 * hotel_payouts both reference hotels with ON DELETE RESTRICT, so a
 * hotel that has ever transacted CANNOT be deleted — Postgres aborts
 * the delete and we return a 409 telling the admin to suspend it
 * instead (financial history is never destroyed). For a hotel with no
 * such history (e.g. an erroneous or never-used registration), the
 * delete cascades its staff/menu/onboarding rows and nulls its
 * references on budgets/transactions/withdrawals; we then remove the
 * now-orphaned owner/staff login accounts (role-guarded so only
 * hotel_owner/hotel_staff users are ever touched).
 */
export async function deleteHotel(req: AuthedRequest, res: Response, next: NextFunction) {
  const client = await pool.connect();
  try {
    const { hotelId } = req.params;
    await client.query("BEGIN");

    const staff = await client.query("SELECT user_id FROM hotel_staff WHERE hotel_id = $1", [hotelId]);
    const staffUserIds = staff.rows.map((r) => r.user_id);

    const deleted = await client.query("DELETE FROM hotels WHERE id = $1 RETURNING name", [hotelId]);
    if (deleted.rows.length === 0) {
      await client.query("ROLLBACK");
      throw new ApiError(404, "HOTEL_NOT_FOUND", "Hotel not found.");
    }

    if (staffUserIds.length > 0) {
      await client.query(
        "DELETE FROM users WHERE id = ANY($1::uuid[]) AND role IN ('hotel_owner', 'hotel_staff')",
        [staffUserIds]
      );
    }

    await client.query("COMMIT");
    res.json({ removed: true, hotelId, name: deleted.rows[0].name });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if ((err as { code?: string }).code === "23503") {
      next(
        new ApiError(
          409,
          "HOTEL_HAS_HISTORY",
          "This hotel has order or payout history and can't be removed. Suspend it instead to keep its records intact."
        )
      );
      return;
    }
    next(err);
  } finally {
    client.release();
  }
}

export async function listStudents(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const search = (req.query.search as string | undefined)?.trim();
    const registrationSort = req.query.registrationSort === "oldest" ? "ASC" : "DESC";
    const planStatus = (req.query.planStatus as string | undefined)?.trim();
    const hotelId = (req.query.hotelId as string | undefined)?.trim();
    const institution = (req.query.institution as string | undefined)?.trim();
    const accountStatus = (req.query.accountStatus as string | undefined)?.trim();
    const limit = Math.min(300, Math.max(1, Number(req.query.limit) || 300));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const params: unknown[] = [];
    let searchClause = "";
    let filterClauses = "";
    if (search) {
      params.push(`%${search}%`);
      searchClause = `AND s.full_name ILIKE $${params.length}`;
    }
    if (planStatus === "active") filterClauses += " AND b.id IS NOT NULL";
    if (planStatus === "inactive") filterClauses += " AND b.id IS NULL";
    if (hotelId) {
      params.push(hotelId);
      filterClauses += ` AND b.hotel_id = $${params.length}`;
    }
    if (institution) {
      params.push(`%${institution}%`);
      filterClauses += ` AND s.institution ILIKE $${params.length}`;
    }
    if (accountStatus) {
      params.push(accountStatus);
      filterClauses += ` AND u.account_status = $${params.length}`;
    }
    params.push(limit, offset);

    const result = await pool.query(
      `SELECT u.id, u.email, u.created_at, u.account_status, s.full_name, s.institution, s.admission_number,
              b.id AS budget_id, b.total_amount, b.remaining_amount, b.daily_allowance,
              b.number_of_days, b.start_date, b.end_date, b.status AS budget_status,
              h.id AS hotel_id, h.name AS hotel_name
       FROM users u
       JOIN students s ON s.user_id = u.id
       LEFT JOIN LATERAL (
         SELECT * FROM budgets WHERE budgets.user_id = u.id AND budgets.status = 'active'
         ORDER BY budgets.created_at DESC LIMIT 1
       ) b ON true
       LEFT JOIN hotels h ON h.id = b.hotel_id
       WHERE u.role = 'student' ${searchClause} ${filterClauses}
       ORDER BY u.created_at ${registrationSort}
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({ students: result.rows });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/admin/transactions?from&to&status&provider&type&search&limit
 *
 * The full payment ledger (transactions table) for the admin Payments
 * screen — every plan payment / boost attempt with its provider, our
 * reference, the provider's own id and the student it belongs to.
 * Dates are inclusive calendar days (YYYY-MM-DD); every filter is
 * optional and validated before it reaches SQL. Newest first, capped.
 */
const TRANSACTION_STATUSES = ["pending", "processing", "success", "failed", "cancelled", "expired", "refunded"] as const;
const TRANSACTION_PROVIDERS = ["daraja", "paystack", "cyzora"] as const;
const TRANSACTION_TYPES = ["order_payment", "budget_topup", "refund", "plan_boost"] as const;

export async function listTransactions(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const q = req.query as Record<string, unknown>;
    const conditions: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      conditions.push(sql.replace("?", `$${params.length}`));
    };

    for (const key of ["from", "to"] as const) {
      const v = q[key];
      if (v !== undefined) {
        if (typeof v !== "string" || !ISO_DATE.test(v) || Number.isNaN(new Date(v + "T00:00:00Z").getTime())) {
          throw new ApiError(400, "VALIDATION_ERROR", `${key} must be a valid YYYY-MM-DD date.`);
        }
        add(key === "from" ? "t.created_at::date >= ?::date" : "t.created_at::date <= ?::date", v);
      }
    }
    if (typeof q.status === "string" && q.status) {
      if (!(TRANSACTION_STATUSES as readonly string[]).includes(q.status)) throw new ApiError(400, "VALIDATION_ERROR", "Unknown status filter.");
      add("t.status = ?", q.status);
    }
    if (typeof q.provider === "string" && q.provider) {
      if (!(TRANSACTION_PROVIDERS as readonly string[]).includes(q.provider)) throw new ApiError(400, "VALIDATION_ERROR", "Unknown provider filter.");
      add("t.provider = ?", q.provider);
    }
    if (typeof q.type === "string" && q.type) {
      if (!(TRANSACTION_TYPES as readonly string[]).includes(q.type)) throw new ApiError(400, "VALIDATION_ERROR", "Unknown type filter.");
      add("t.type = ?", q.type);
    }
    if (typeof q.search === "string" && q.search.trim()) {
      const term = `%${q.search.trim().slice(0, 80)}%`;
      params.push(term);
      conditions.push(
        `(t.provider_reference ILIKE $${params.length} OR t.provider_transaction_id ILIKE $${params.length} OR u.email ILIKE $${params.length} OR s.full_name ILIKE $${params.length} OR t.phone_number ILIKE $${params.length})`
      );
    }
    const limitRaw = Number(q.limit);
    const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 500) : 100;
    params.push(limit);

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [rows, totals] = await Promise.all([
      pool.query(
        `SELECT t.id, t.type, t.amount, t.status, t.provider, t.provider_reference, t.provider_transaction_id,
                t.provider_channel, t.phone_number, t.number_of_days, t.result_description, t.created_at, t.updated_at,
                u.email AS student_email, s.full_name AS student_name, h.name AS hotel_name
         FROM transactions t
         JOIN users u ON u.id = t.user_id
         LEFT JOIN students s ON s.user_id = t.user_id
         LEFT JOIN hotels h ON h.id = t.hotel_id
         ${where}
         ORDER BY t.created_at DESC
         LIMIT $${params.length}`,
        params
      ),
      pool.query(
        `SELECT COUNT(*) AS count,
                COALESCE(SUM(t.amount) FILTER (WHERE t.status = 'success'), 0) AS success_amount,
                COUNT(*) FILTER (WHERE t.status = 'success') AS success_count,
                COALESCE(SUM(t.amount) FILTER (WHERE t.status = 'failed'), 0) AS failed_amount,
                COUNT(*) FILTER (WHERE t.status = 'failed') AS failed_count,
                COUNT(*) FILTER (WHERE t.status IN ('pending', 'processing')) AS pending_count
         FROM transactions t
         JOIN users u ON u.id = t.user_id
         LEFT JOIN students s ON s.user_id = t.user_id
         ${where}`,
        params.slice(0, -1)
      ),
    ]);

    res.json({ transactions: rows.rows, totals: totals.rows[0], limit });
  } catch (err) {
    next(err);
  }
}

/** POST /api/admin/withdrawals/:withdrawalId/retry */
export async function retryStudentWithdrawal(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const withdrawal = await studentPayoutService.retryFailedWithdrawal(req.params.withdrawalId, req.user!.id);
    res.status(201).json({ withdrawal });
  } catch (err) {
    next(err);
  }
}

/** POST /api/admin/withdrawals/:withdrawalId/refresh */
export async function refreshStudentWithdrawal(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const withdrawal = await studentPayoutService.refreshWithdrawal(req.params.withdrawalId);
    res.json({ withdrawal });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/admin/withdrawals/:withdrawalId
 *   { status: 'processing' | 'completed' | 'failed' | 'rejected', payoutReference?, note? }
 *
 * Records how an admin closed a student's savings withdrawal after
 * paying it out (manually, from the business M-Pesa for now). Only an
 * open request (pending/processing/failed) can be moved; a completed
 * or rejected one is final, so a double-click or stale tab can't flip
 * a paid-out withdrawal back and forth. Changing status here moves no
 * money by itself — it's the audit record of what the admin did.
 */
const updateWithdrawalSchema = z.object({
  status: z.enum(["processing", "completed", "failed", "rejected"]),
  payoutReference: z.string().trim().max(80).optional(),
  note: z.string().trim().max(300).optional(),
});

export async function updateWithdrawalStatus(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = updateWithdrawalSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.errors[0]?.message || "Invalid request.");
    const { status, payoutReference, note } = parsed.data;
    if (status === "completed" && !payoutReference) {
      throw new ApiError(400, "VALIDATION_ERROR", "Enter the M-Pesa/bank reference of the payout to mark it completed.");
    }

    if (status === "rejected") {
      const current = await pool.query("SELECT status, provider FROM savings_withdrawals WHERE id = $1", [req.params.withdrawalId]);
      if (current.rows.length === 0) throw new ApiError(404, "WITHDRAWAL_NOT_FOUND", "No matching withdrawal found.");
      if (current.rows[0].provider && current.rows[0].status !== "failed") {
        throw new ApiError(409, "WITHDRAWAL_OUTCOME_UNRESOLVED", "Only a confirmed failed provider payout can be declined and restored.");
      }
      const w = (await budgetService.rejectWithdrawalAndRestore({
        withdrawalId: req.params.withdrawalId,
        adminUserId: req.user!.id,
        note: note ?? null,
      })) as { user_id: string; student_amount: string };
      notificationEvents.savingsWithdrawalStatusChanged(w.user_id, "rejected", Number(w.student_amount));
      res.json({ withdrawal: w });
      return;
    }

    const current = await pool.query("SELECT provider FROM savings_withdrawals WHERE id = $1", [req.params.withdrawalId]);
    if (current.rows.length === 0) throw new ApiError(404, "WITHDRAWAL_NOT_FOUND", "No matching withdrawal found.");
    if (current.rows[0].provider) {
      throw new ApiError(409, "PROVIDER_PAYOUT_MANAGED", "Provider-managed withdrawals must be retried or reconciled using the payout actions.");
    }

    const result = await pool.query(
      `UPDATE savings_withdrawals
       SET status = $2,
           payout_reference = COALESCE($3, payout_reference),
           admin_note = COALESCE($4, admin_note),
           processed_at = CASE WHEN $2 IN ('completed', 'rejected', 'failed') THEN now() ELSE processed_at END,
           processed_by = $5
       WHERE id = $1 AND status IN ('pending', 'processing', 'failed')
       RETURNING *`,
      [req.params.withdrawalId, status, payoutReference ?? null, note ?? null, req.user!.id]
    );
    if (result.rows.length === 0) {
      const exists = await pool.query("SELECT status FROM savings_withdrawals WHERE id = $1", [req.params.withdrawalId]);
      if (exists.rows.length === 0) throw new ApiError(404, "WITHDRAWAL_NOT_FOUND", "No matching withdrawal found.");
      throw new ApiError(409, "WITHDRAWAL_FINAL", `This withdrawal is already ${exists.rows[0].status} and can't be changed.`);
    }
    const w = result.rows[0];
    if (status === "completed") {
      notificationEvents.savingsWithdrawalStatusChanged(w.user_id, status, Number(w.student_amount));
    }
    res.json({ withdrawal: w });
  } catch (err) {
    next(err);
  }
}