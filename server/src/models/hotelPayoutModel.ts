import { PoolClient } from "pg";
import { pool } from "../config/db";
import { ApiError } from "../middleware/errorHandler";
import type { PayoutMode } from "../lib/hotelCommission";
import { calculatePayoutAmounts } from "../lib/payoutAmounts";

export type PayoutStatus =
  | "pending"
  | "review"
  | "approved"
  | "unknown"
  | "processing"
  | "successful"
  | "failed"
  | "cancelled";

export interface HotelPayoutRow {
  id: string;
  hotel_id: string;
  gross_amount: string | null;
  payout_fee_amount: string | null;
  amount: string;
  status: PayoutStatus;
  provider: string;
  transfer_reference: string;
  recipient_code: string | null;
  transfer_code: string | null; // Paystack transfer code, or Cyzora's payout id (what payout.* webhooks are matched on)
  provider_fee_amount: string | null; // provider-side processing fee, kept separate from MEALVEST's payout_fee_amount
  provider_fee_status: "unknown" | "confirmed";
  provider_fee_shortfall_amount: string | null; // provider fee above MEALVEST's 10% commission; hotel share remains untouched
  provider_payout_amount: string | null;
  provider_payout_amount_status: "unknown" | "confirmed";
  fractional_carry_in: string;
  fractional_carry_out: string;
  failure_code: string | null;
  mealvest_net_amount?: string | null;
  failure_reason: string | null;
  initiated_by_admin_id: string | null;
  review_reason?: string | null;
  approved_by_admin_id?: string | null;
  approved_at?: string | null;
  submitted_at?: string | null;
  submission_attempts?: number;
  created_at: string;
  updated_at: string;
}

export interface HotelPendingBalance {
  hotel_id: string;
  hotel_name: string;
  payment_method: string | null;
  payment_details: Record<string, unknown> | null;
  pending_gross_amount: string;
  pending_payout_fee_amount: string;
  pending_amount: string;
  pending_fractional_carry_amount: string;
  pending_order_count: string;
  payout_mode: PayoutMode;
  payout_time: string | null; // "HH:MM" business-timezone wall clock (daily mode)
}

/** Every hotel with unpaid orders or carried fractional KES, for the admin payout screen. */
export async function listHotelsWithPendingBalance(): Promise<HotelPendingBalance[]> {
  const result = await pool.query<HotelPendingBalance>(
    `SELECT h.id AS hotel_id, h.name AS hotel_name, h.payment_method, h.payment_details,
            h.payout_mode, to_char(h.payout_time, 'HH24:MI') AS payout_time,
            COALESCE(SUM(COALESCE(o.hotel_amount, 0) + COALESCE(o.commission_amount, 0)), 0)::numeric(12,2)::text AS pending_gross_amount,
            COALESCE(SUM(o.commission_amount), 0)::numeric(12,2)::text AS pending_payout_fee_amount,
            (COALESCE(SUM(o.hotel_amount), 0) + carry.amount)::numeric(12,2)::text AS pending_amount,
            carry.amount::numeric(12,2)::text AS pending_fractional_carry_amount,
            COUNT(o.id)::text AS pending_order_count
     FROM hotels h
     LEFT JOIN orders o ON o.hotel_id = h.id AND o.redeemed = true AND o.payout_id IS NULL
     CROSS JOIN LATERAL (
       SELECT CASE WHEN EXISTS (
           SELECT 1 FROM hotel_payouts open_payout
            WHERE open_payout.hotel_id = h.id
              AND open_payout.status IN ('pending', 'review', 'approved', 'unknown', 'processing')
              AND (open_payout.provider = 'cyzora' OR open_payout.fractional_carry_in > 0)
         ) THEN 0
         ELSE COALESCE((
           SELECT successful.fractional_carry_out
             FROM hotel_payouts successful
            WHERE successful.hotel_id = h.id AND successful.status = 'successful'
            ORDER BY successful.created_at DESC, successful.id DESC LIMIT 1
         ), 0)
       END AS amount
     ) carry
     GROUP BY h.id, h.name, h.payment_method, h.payment_details, h.payout_mode, h.payout_time, carry.amount
     HAVING COALESCE(SUM(o.hotel_amount), 0) + carry.amount > 0
     ORDER BY COALESCE(SUM(o.hotel_amount), 0) + carry.amount DESC`
  );
  return result.rows;
}

export async function getHotelPaymentDetails(
  hotelId: string
): Promise<{ payment_method: string | null; payment_details: Record<string, unknown> | null; paystack_recipient_code: string | null } | null> {
  const result = await pool.query(
    "SELECT payment_method, payment_details, paystack_recipient_code FROM hotels WHERE id = $1",
    [hotelId]
  );
  return result.rows[0] ?? null;
}

export async function saveRecipientCode(hotelId: string, recipientCode: string): Promise<void> {
  await pool.query("UPDATE hotels SET paystack_recipient_code = $1 WHERE id = $2", [recipientCode, hotelId]);
}

export interface PayoutLimits {
  /** A single payout above this is held in 'review' for an admin decision. */
  perPayoutMaxKes: number;
  /** Total payouts created per business day above this are held in 'review'. */
  dailyMaxKes: number;
}

async function inTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const r = await fn(client);
    await client.query("COMMIT");
    return r;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Atomically claims every redeemed-but-unpaid order for this hotel into
 * ONE new payout row. The hotel row is locked first, so concurrent
 * scheduled runs serialize; the second sees no unclaimed orders (or hits the
 * one-unsent-payout-per-hotel index) and never reaches the provider.
 *
 * The entitlement is summed in SQL NUMERIC (exact); Cyzora sends its whole-KES
 * portion and records the remainder as carry on the payout row. Limits are checked here,
 * inside the same transaction: an over-limit payout is created in
 * 'review' and is never sent until an admin approves it.
 */
export async function claimPendingOrdersForPayout(
  hotelId: string,
  transferReference: string,
  initiatedByAdminId: string | null,
  provider: "paystack" | "cyzora",
  limits: PayoutLimits,
  minTotalKes?: number,
): Promise<HotelPayoutRow | null> {
  return inTx(async (client) => {
    const hotel = await client.query<{ id: string; payout_mode: PayoutMode }>(
      "SELECT id, payout_mode FROM hotels WHERE id = $1 FOR UPDATE",
      [hotelId]
    );
    if (hotel.rows.length === 0) return null;
    if (hotel.rows[0].payout_mode !== "daily") return null;

    const blockingPayout = await client.query(
      `SELECT id FROM hotel_payouts
        WHERE hotel_id = $1
          AND status IN ('pending', 'review', 'approved', 'unknown', 'processing')
          AND (provider = 'cyzora' OR fractional_carry_in > 0)
        LIMIT 1`,
      [hotelId]
    );
    if (blockingPayout.rows.length > 0) {
      throw new ApiError(409, "PAYOUT_ALREADY_PENDING", "This hotel has a Cyzora payout or fractional balance awaiting confirmation.");
    }

    const ordersResult = await client.query<{ id: string }>(
      "SELECT id FROM orders WHERE hotel_id = $1 AND redeemed = true AND payout_id IS NULL FOR UPDATE",
      [hotelId]
    );
    if (ordersResult.rows.length === 0) return null;
    const orderIds = ordersResult.rows.map((r) => r.id);

    const totalResult = await client.query<{ total: string; gross: string; payout_fee: string }>(
      `SELECT COALESCE(SUM(hotel_amount), 0)::numeric(12,2)::text AS total,
              COALESCE(SUM(COALESCE(hotel_amount, 0) + COALESCE(commission_amount, 0)), 0)::numeric(12,2)::text AS gross,
              COALESCE(SUM(commission_amount), 0)::numeric(12,2)::text AS payout_fee
         FROM orders WHERE id = ANY($1::uuid[])`,
      [orderIds]
    );
    const total = totalResult.rows[0].total;
    const gross = totalResult.rows[0].gross;
    const payoutFee = totalResult.rows[0].payout_fee;
    if (!Number.isFinite(Number(total)) || Number(total) <= 0) {
      // Nothing payable (e.g. 100% commission orders) — leave orders unclaimed.
      return null;
    }
    const carryResult = await client.query<{ amount: string }>(
      `SELECT COALESCE((
         SELECT fractional_carry_out FROM hotel_payouts
          WHERE hotel_id = $1 AND status = 'successful'
          ORDER BY created_at DESC, id DESC LIMIT 1
       ), 0)::numeric(12,2)::text AS amount`,
      [hotelId]
    );
    const amounts = calculatePayoutAmounts(total, carryResult.rows[0].amount, provider);
    const totalNum = Number(amounts.amountKes);
    const providerFloor = provider === "cyzora" ? 30 : 0;
    if (totalNum < providerFloor) return null;
    // Business threshold (automated payouts): evaluated HERE, under the
    // hotel row lock and over the exact SQL NUMERIC total, so two
    // concurrent evaluations can never both see "below" then both pay.
    // Below the threshold nothing is claimed: the earnings simply stay
    // unpaid (payout_id IS NULL) and keep accumulating.
    if (minTotalKes !== undefined && totalNum < minTotalKes) {
      return null;
    }

    const todayResult = await client.query<{ sum: string }>(
      `SELECT COALESCE(SUM(amount), 0)::text AS sum FROM hotel_payouts
        WHERE status NOT IN ('failed', 'cancelled') AND created_at >= date_trunc('day', now())`
    );
    const todayTotal = Number(todayResult.rows[0].sum);

    let status: PayoutStatus = "pending";
    let reviewReason: string | null = null;
    if (totalNum > limits.perPayoutMaxKes) {
      status = "review";
      reviewReason = `Amount KSh ${amounts.amountKes} exceeds the per-payout limit of KSh ${limits.perPayoutMaxKes}`;
    } else if (todayTotal + totalNum > limits.dailyMaxKes) {
      status = "review";
      reviewReason = `Today's payouts would exceed the daily limit of KSh ${limits.dailyMaxKes}`;
    }

    let payout: HotelPayoutRow;
    try {
      const payoutResult = await client.query<HotelPayoutRow>(
        `INSERT INTO hotel_payouts
           (hotel_id, gross_amount, payout_fee_amount, amount, fractional_carry_in, fractional_carry_out,
            transfer_reference, initiated_by_admin_id, provider, status, review_reason)
         VALUES ($1, $2::numeric, $3::numeric, $4::numeric, $5::numeric, $6::numeric, $7, $8, $9, $10, $11) RETURNING *`,
        [hotelId, gross, payoutFee, amounts.amountKes, amounts.carryInKes, amounts.carryOutKes, transferReference, initiatedByAdminId, provider, status, reviewReason]
      );
      payout = payoutResult.rows[0];
    } catch (err) {
      if ((err as { code?: string }).code === "23505") {
        throw new ApiError(409, "PAYOUT_ALREADY_PENDING", "This hotel already has a payout waiting to be sent or reviewed.");
      }
      throw err;
    }

    await client.query("UPDATE orders SET payout_id = $1 WHERE id = ANY($2::uuid[])", [payout.id, orderIds]);
    return payout;
  });
}

/**
 * Claims the right to SEND a payout: pending/approved -> unknown, in one
 * conditional UPDATE. Exactly one caller can win; everyone else gets
 * null. The row is marked 'unknown' BEFORE the provider is called, so if
 * the process dies mid-request the record correctly says "outcome not
 * known" and nothing will ever release its orders or re-send it under a
 * new reference.
 */
export async function markSubmitting(payoutId: string): Promise<HotelPayoutRow | null> {
  const result = await pool.query<HotelPayoutRow>(
    `UPDATE hotel_payouts
        SET status = 'unknown', submitted_at = now(), submission_attempts = submission_attempts + 1,
            failure_reason = NULL,
            failure_code = NULL
      WHERE id = $1 AND status IN ('pending', 'approved')
      RETURNING *`,
    [payoutId]
  );
  return result.rows[0] ?? null;
}

/** Records an additional re-send attempt of an 'unknown' payout under the SAME reference. */
export async function recordResendAttempt(payoutId: string): Promise<void> {
  await pool.query(
    "UPDATE hotel_payouts SET submission_attempts = submission_attempts + 1, submitted_at = now() WHERE id = $1 AND status = 'unknown'",
    [payoutId]
  );
}

/** The provider accepted the transfer: unknown -> processing | successful. */
export async function recordSendAccepted(
  payoutId: string,
  fields: {
    status: "processing" | "successful";
    transferCode?: string | null;
    recipientCode?: string | null;
    providerFeeAmount?: number | null;
    providerPayoutAmount?: number | null;
  }
): Promise<HotelPayoutRow | null> {
  const feeValue = Number(fields.providerFeeAmount);
  const amountValue = Number(fields.providerPayoutAmount);
  const providerFeeAmount = fields.providerFeeAmount != null && Number.isFinite(feeValue) && feeValue >= 0 ? feeValue : null;
  const providerPayoutAmount = fields.providerPayoutAmount != null && Number.isFinite(amountValue) && amountValue > 0 ? amountValue : null;

  const result = await pool.query<HotelPayoutRow>(
    `UPDATE hotel_payouts
        SET status = $2,
            transfer_code = COALESCE($3, transfer_code),
            recipient_code = COALESCE($4, recipient_code),
            provider_fee_amount = CASE WHEN provider_fee_status = 'unknown' AND $5::numeric IS NOT NULL THEN $5::numeric(12,2) ELSE provider_fee_amount END,
            provider_fee_shortfall_amount = CASE WHEN provider_fee_status = 'unknown' AND $5::numeric IS NOT NULL
              THEN GREATEST(0, $5::numeric - COALESCE(payout_fee_amount, 0))::numeric(12,2)
              ELSE provider_fee_shortfall_amount END,
            provider_fee_status = CASE WHEN provider_fee_status = 'unknown' AND $5::numeric IS NOT NULL THEN 'confirmed' ELSE provider_fee_status END,
            provider_payout_amount = CASE WHEN provider_payout_amount_status = 'unknown' AND $6::numeric IS NOT NULL THEN $6::numeric(12,2) ELSE provider_payout_amount END,
            provider_payout_amount_status = CASE WHEN provider_payout_amount_status = 'unknown' AND $6::numeric IS NOT NULL THEN 'confirmed' ELSE provider_payout_amount_status END,
            failure_reason = NULL
      WHERE id = $1 AND status = 'unknown'
      RETURNING *`,
    [
      payoutId,
      fields.status,
      fields.transferCode ?? null,
      fields.recipientCode ?? null,
      providerFeeAmount,
      providerPayoutAmount,
    ]
  );
  return result.rows[0] ?? null;
}

/** Stores a provider-confirmed destination amount once for payout reconciliation. */
export async function recordConfirmedProviderAmount(payoutId: string, providerPayoutAmount: number): Promise<HotelPayoutRow | null> {
  if (!Number.isFinite(providerPayoutAmount) || providerPayoutAmount <= 0) {
    throw new Error("recordConfirmedProviderAmount requires a positive finite provider amount.");
  }
  const result = await pool.query<HotelPayoutRow>(
    `UPDATE hotel_payouts
        SET provider_payout_amount = $2::numeric(12,2),
            provider_payout_amount_status = 'confirmed'
      WHERE id = $1
        AND provider_payout_amount_status = 'unknown'
        AND provider = 'cyzora'
        AND status IN ('unknown', 'processing', 'successful')
      RETURNING *`,
    [payoutId, providerPayoutAmount]
  );
  if (result.rows[0]) return result.rows[0];
  return getPayoutById(payoutId);
}

/** Stores a provider-confirmed fee once; repeated webhooks cannot duplicate or overwrite it. */
export async function recordConfirmedProviderFee(payoutId: string, providerFeeAmount: number): Promise<HotelPayoutRow | null> {
  if (!Number.isFinite(providerFeeAmount) || providerFeeAmount < 0) {
    throw new Error("recordConfirmedProviderFee requires a non-negative finite provider fee.");
  }
  const result = await pool.query<HotelPayoutRow>(
    `UPDATE hotel_payouts
        SET provider_fee_amount = $2::numeric(12,2),
            provider_fee_shortfall_amount = GREATEST(0, $2::numeric - COALESCE(payout_fee_amount, 0))::numeric(12,2),
            provider_fee_status = 'confirmed'
      WHERE id = $1
        AND provider_fee_status = 'unknown'
        AND status IN ('unknown', 'processing', 'successful')
      RETURNING *`,
    [payoutId, providerFeeAmount]
  );
  if (result.rows[0]) return result.rows[0];
  return getPayoutById(payoutId);
}

/** Keeps a Cyzora amount mismatch unresolved, retaining its id for webhook reconciliation. */
export async function recordCyzoraAmountMismatch(
  payoutId: string,
  transferCode: string,
  providerPayoutAmount: number | null,
  providerFeeAmount: number | null,
  reason: string
): Promise<HotelPayoutRow | null> {
  const feeValue = Number(providerFeeAmount);
  const providerFee = providerFeeAmount != null && Number.isFinite(feeValue) && feeValue >= 0 ? feeValue : null;
  const amountValue = Number(providerPayoutAmount);
  const providerAmount =
    providerPayoutAmount != null && Number.isFinite(amountValue) && amountValue > 0 ? amountValue : null;
  const result = await pool.query<HotelPayoutRow>(
    `UPDATE hotel_payouts
        SET transfer_code = COALESCE(transfer_code, $2),
            provider_fee_amount = CASE WHEN provider_fee_status = 'unknown' AND $3::numeric IS NOT NULL THEN $3::numeric(12,2) ELSE provider_fee_amount END,
            provider_fee_shortfall_amount = CASE WHEN provider_fee_status = 'unknown' AND $3::numeric IS NOT NULL
              THEN GREATEST(0, $3::numeric - COALESCE(payout_fee_amount, 0))::numeric(12,2)
              ELSE provider_fee_shortfall_amount END,
            provider_fee_status = CASE WHEN provider_fee_status = 'unknown' AND $3::numeric IS NOT NULL THEN 'confirmed' ELSE provider_fee_status END,
            provider_payout_amount = CASE WHEN provider_payout_amount_status = 'unknown' AND $4::numeric IS NOT NULL THEN $4::numeric(12,2) ELSE provider_payout_amount END,
            provider_payout_amount_status = CASE WHEN provider_payout_amount_status = 'unknown' AND $4::numeric IS NOT NULL THEN 'confirmed' ELSE provider_payout_amount_status END,
            failure_reason = $5
      WHERE id = $1 AND status = 'unknown'
      RETURNING *`,
    [payoutId, transferCode, providerFee, providerAmount, reason.slice(0, 500)]
  );
  return result.rows[0] ?? null;
}

/** Outcome still unknown — keep the status, record why (for the admin screen). */
export async function recordUnknownOutcome(
  payoutId: string,
  reason: string,
  transferCode: string | null = null
): Promise<HotelPayoutRow | null> {
  const result = await pool.query<HotelPayoutRow>(
    `UPDATE hotel_payouts
        SET failure_reason = $2, transfer_code = COALESCE($3, transfer_code), last_reconciled_at = now()
      WHERE id = $1 AND status = 'unknown' RETURNING *`,
    [payoutId, reason.slice(0, 500), transferCode]
  );
  return result.rows[0] ?? null;
}

export async function recordReconciliationNote(payoutId: string, reason: string): Promise<HotelPayoutRow | null> {
  const result = await pool.query<HotelPayoutRow>(
    `UPDATE hotel_payouts SET failure_reason = $2, last_reconciled_at = now()
      WHERE id = $1 AND status IN ('unknown', 'processing') RETURNING *`,
    [payoutId, reason.slice(0, 500)]
  );
  return result.rows[0] ?? null;
}

export async function touchReconciled(payoutId: string): Promise<void> {
  await pool.query("UPDATE hotel_payouts SET last_reconciled_at = now() WHERE id = $1", [payoutId]);
}

/**
 * Moves a payout to a confirmed final state, and — for 'failed' and
 * 'cancelled' only — releases its orders back to the unpaid pool, in
 * the SAME transaction, and only if this call actually performed the
 * transition (so orders are released at most once and never for a
 * payout that was concurrently marked successful).
 */
export async function transitionToFinal(
  payoutId: string,
  to: "successful" | "failed" | "cancelled",
  from: PayoutStatus[],
  extra: { failureReason?: string | null; failureCode?: string | null; adminId?: string | null; transferCode?: string | null } = {}
): Promise<HotelPayoutRow | null> {
  return inTx(async (client) => {
    const result = await client.query<HotelPayoutRow>(
      `UPDATE hotel_payouts
          SET status = $2,
              failure_reason = CASE WHEN $2 = 'successful' THEN NULL ELSE COALESCE($4, failure_reason) END,
              transfer_code = COALESCE($6, transfer_code),
              failure_code = CASE WHEN $2 = 'successful' THEN NULL ELSE COALESCE($7, failure_code) END,
              cancelled_by_admin_id = CASE WHEN $2 = 'cancelled' THEN $5::uuid ELSE cancelled_by_admin_id END,
              cancelled_at = CASE WHEN $2 = 'cancelled' THEN now() ELSE cancelled_at END,
              last_reconciled_at = now()
        WHERE id = $1 AND status = ANY($3::text[])
        RETURNING *`,
      [payoutId, to, from, extra.failureReason ?? null, extra.adminId ?? null, extra.transferCode ?? null, extra.failureCode ?? null]
    );
    const row = result.rows[0] ?? null;
    if (row && (to === "failed" || to === "cancelled")) {
      await client.query("UPDATE orders SET payout_id = NULL WHERE payout_id = $1", [payoutId]);
    }
    return row;
  });
}

/**
 * review -> approved, with dual control (M8): the approving admin must
 * differ from the initiating admin. The condition is part of the single
 * UPDATE, so two simultaneous requests can't bypass it; migration 049's
 * trigger enforces the same rule in the database.
 */
export async function approvePayout(payoutId: string, adminId: string): Promise<HotelPayoutRow | null> {
  const result = await pool.query<HotelPayoutRow>(
    `UPDATE hotel_payouts SET status = 'approved', approved_by_admin_id = $2, approved_at = now()
      WHERE id = $1 AND status = 'review'
        AND (initiated_by_admin_id IS NULL OR initiated_by_admin_id <> $2)
      RETURNING *`,
    [payoutId, adminId]
  );
  return result.rows[0] ?? null;
}

/**
 * Claims a bounded batch of unresolved payouts for the reconciliation
 * cron. SKIP LOCKED + a short lease means overlapping cron runs never
 * work on the same payout at the same time.
 */
export async function claimForReconciliation(limit: number): Promise<HotelPayoutRow[]> {
  const result = await pool.query<HotelPayoutRow>(
    `UPDATE hotel_payouts SET reconcile_claimed_until = now() + interval '10 minutes'
      WHERE id IN (
        SELECT id FROM hotel_payouts
         WHERE status IN ('unknown', 'processing')
           AND (reconcile_claimed_until IS NULL OR reconcile_claimed_until < now())
         ORDER BY created_at
         LIMIT $1
         FOR UPDATE SKIP LOCKED)
      RETURNING *`,
    [limit]
  );
  return result.rows;
}

export async function getPayoutByReference(transferReference: string): Promise<HotelPayoutRow | null> {
  const result = await pool.query<HotelPayoutRow>("SELECT * FROM hotel_payouts WHERE transfer_reference = $1", [
    transferReference,
  ]);
  return result.rows[0] ?? null;
}

/** Reverse lookup by the PROVIDER's own payout id (transfer_code) — how a Cyzora payout.* webhook finds its row (index from migration 040). */
export async function getPayoutByProviderId(provider: string, providerPayoutId: string): Promise<HotelPayoutRow | null> {
  const result = await pool.query<HotelPayoutRow>(
    "SELECT * FROM hotel_payouts WHERE provider = $1 AND transfer_code = $2",
    [provider, providerPayoutId]
  );
  return result.rows[0] ?? null;
}

export async function getPayoutById(payoutId: string): Promise<HotelPayoutRow | null> {
  const result = await pool.query<HotelPayoutRow>("SELECT * FROM hotel_payouts WHERE id = $1", [payoutId]);
  return result.rows[0] ?? null;
}

export async function listPayoutsForHotel(hotelId: string): Promise<HotelPayoutRow[]> {
  const result = await pool.query<HotelPayoutRow>(
    "SELECT * FROM hotel_payouts WHERE hotel_id = $1 ORDER BY created_at DESC LIMIT 50",
    [hotelId]
  );
  return result.rows;
}

export type AdminPayoutRow = HotelPayoutRow & {
  hotel_name: string;
  hotel_payout_mode: PayoutMode;
  automated: boolean; // created by the automatic trigger (no initiating admin)
  needs_attention: boolean; // unknown, stuck 'processing' past the stale window, or failed
};

export async function listAllPayouts(staleProcessingMinutes = 120): Promise<AdminPayoutRow[]> {
  const result = await pool.query<AdminPayoutRow>(
    `SELECT p.*, h.name AS hotel_name, h.payout_mode AS hotel_payout_mode,
            CASE WHEN p.provider_fee_status = 'confirmed'
              THEN (COALESCE(p.payout_fee_amount, 0) - p.provider_fee_amount)::numeric(12,2)::text
              ELSE NULL END AS mealvest_net_amount,
            (p.initiated_by_admin_id IS NULL) AS automated,
            (p.status = 'unknown'
             OR (p.status = 'failed' AND p.updated_at > now() - interval '7 days')
             OR (p.status = 'processing' AND COALESCE(p.submitted_at, p.created_at) < now() - make_interval(mins => $1::int))) AS needs_attention
       FROM hotel_payouts p JOIN hotels h ON h.id = p.hotel_id
      ORDER BY p.created_at DESC LIMIT 100`,
    [Math.ceil(staleProcessingMinutes)]
  );
  return result.rows;
}

export interface AdminPayoutFinancialSummary {
  total_hotel_payouts: string;
  total_mealvest_commission: string;
  total_confirmed_cyzora_fees: string;
  mealvest_net_confirmed: string;
  unknown_provider_fee_payout_count: number;
}

/** All-time successful payout totals; unknown fees are excluded from net and reported separately. */
export async function getAdminPayoutFinancialSummary(): Promise<AdminPayoutFinancialSummary> {
  const result = await pool.query<AdminPayoutFinancialSummary>(
    `SELECT
        COALESCE(SUM(amount), 0)::numeric(12,2)::text AS total_hotel_payouts,
        COALESCE(SUM(payout_fee_amount), 0)::numeric(12,2)::text AS total_mealvest_commission,
        COALESCE(SUM(provider_fee_amount) FILTER (WHERE provider = 'cyzora' AND provider_fee_status = 'confirmed'), 0)::numeric(12,2)::text AS total_confirmed_cyzora_fees,
        COALESCE(SUM(payout_fee_amount - provider_fee_amount) FILTER (WHERE provider_fee_status = 'confirmed'), 0)::numeric(12,2)::text AS mealvest_net_confirmed,
        COUNT(*) FILTER (WHERE provider_fee_status = 'unknown')::int AS unknown_provider_fee_payout_count
       FROM hotel_payouts
      WHERE status = 'successful'`
  );
  return result.rows[0];
}

export interface UnpaidBalance {
  total: string; // exact NUMERIC as text, 2dp
  gross: string;
  payoutFee: string;
  fractionalCarry: string;
  orderCount: number;
}

/** Redeemed-but-unclaimed earnings plus any unreserved fractional payout carry. */
export async function getUnpaidBalance(hotelId: string): Promise<UnpaidBalance> {
  const r = await pool.query<{ total: string; gross: string; payout_fee: string; carry: string; payable_total: string; n: string }>(
    `SELECT COALESCE(SUM(o.hotel_amount), 0)::numeric(12,2)::text AS total,
            COALESCE(SUM(COALESCE(o.hotel_amount, 0) + COALESCE(o.commission_amount, 0)), 0)::numeric(12,2)::text AS gross,
            COALESCE(SUM(o.commission_amount), 0)::numeric(12,2)::text AS payout_fee,
            carry.amount::numeric(12,2)::text AS carry,
            (COALESCE(SUM(o.hotel_amount), 0) + carry.amount)::numeric(12,2)::text AS payable_total,
            COUNT(o.id)::text AS n
       FROM hotels h
       CROSS JOIN LATERAL (
         SELECT CASE WHEN EXISTS (
             SELECT 1 FROM hotel_payouts open_payout
              WHERE open_payout.hotel_id = $1
                AND open_payout.status IN ('pending', 'review', 'approved', 'unknown', 'processing')
                AND (open_payout.provider = 'cyzora' OR open_payout.fractional_carry_in > 0)
           ) THEN 0
           ELSE COALESCE((
             SELECT successful.fractional_carry_out
               FROM hotel_payouts successful
              WHERE successful.hotel_id = $1 AND successful.status = 'successful'
              ORDER BY successful.created_at DESC, successful.id DESC LIMIT 1
           ), 0)
         END AS amount
       ) carry
       LEFT JOIN orders o
         ON o.hotel_id = h.id AND o.redeemed = true AND o.payout_id IS NULL
      WHERE h.id = $1
      GROUP BY carry.amount`,
    [hotelId]
  );
  const row = r.rows[0];
  if (!row) {
    throw new Error(`Cannot calculate unpaid balance: hotel ${hotelId} was not found.`);
  }
  return {
    total: row.payable_total,
    gross: row.gross,
    payoutFee: row.payout_fee,
    fractionalCarry: row.carry,
    orderCount: Number(row.n),
  };
}

/**
 * Why an AUTOMATIC payout is paused for this hotel (null = free to go).
 * Explicit administrator retries remain available for confirmed failures.
 *  - another payout is pending/review/approved/unknown: an uncertain or
 *    unsent payout must be resolved before another is initiated.
 *    ('processing' does not block Paystack-only new earnings; Cyzora
 *    payouts and any payout consuming fractional carry remain reserved.)
 *  - the last N payouts all failed, or the latest failed recently:
 *    no unbounded automatic retrying.
 */
export async function autoPayoutBlockReason(hotelId: string, maxFailures: number, cooldownMinutes: number): Promise<string | null> {
  const open = await pool.query<{ status: string }>(
    `SELECT status FROM hotel_payouts WHERE hotel_id = $1
      AND status IN ('pending','review','approved','unknown','processing')
      AND (status <> 'processing' OR provider = 'cyzora' OR fractional_carry_in > 0)
      LIMIT 1`,
    [hotelId]
  );
  if (open.rows[0]) return `payout_${open.rows[0].status}`;
  const recent = await pool.query<{ status: string; failure_code: string | null; recent: boolean }>(
    `SELECT status, failure_code, (updated_at > now() - make_interval(mins => $2::int)) AS recent
       FROM hotel_payouts WHERE hotel_id = $1 AND status IN ('failed','successful')
      ORDER BY created_at DESC LIMIT $3`,
    [hotelId, Math.ceil(cooldownMinutes), Math.ceil(maxFailures)]
  );
  if (recent.rows[0]?.status === "failed" && recent.rows[0].failure_code === "CYZORA_DESTINATION_TEMPORARILY_UNAVAILABLE") {
    return "destination_unavailable";
  }
  let consecutive = 0;
  for (const row of recent.rows) {
    if (row.status !== "failed") break;
    consecutive++;
  }
  if (consecutive >= maxFailures) return "repeated_failures";
  if (recent.rows[0]?.status === "failed" && recent.rows[0].recent) return "failure_cooldown";
  return null;
}

/**
 * Payouts left in 'pending' (claimed, never sent — e.g. the process died
 * between claim and send). 'pending' means NO provider call was made
 * (markSubmitting flips to 'unknown' BEFORE the call), so sending is
 * safe. Leased + SKIP LOCKED like claimForReconciliation.
 */
export async function claimStalePending(limit: number, olderThanMinutes: number): Promise<HotelPayoutRow[]> {
  const result = await pool.query<HotelPayoutRow>(
    `UPDATE hotel_payouts SET reconcile_claimed_until = now() + interval '10 minutes'
      WHERE id IN (
        SELECT id FROM hotel_payouts
         WHERE status = 'pending'
           AND created_at < now() - make_interval(mins => $2::int)
           AND (reconcile_claimed_until IS NULL OR reconcile_claimed_until < now())
         ORDER BY created_at
         LIMIT $1
         FOR UPDATE SKIP LOCKED)
      RETURNING *`,
    [limit, Math.ceil(olderThanMinutes)]
  );
  return result.rows;
}

/** The hotel's authoritative payout mode, or null when the hotel does not exist. */
export async function getHotelPayoutMode(hotelId: string): Promise<PayoutMode | null> {
  const r = await pool.query<{ payout_mode: PayoutMode }>("SELECT payout_mode FROM hotels WHERE id = $1", [hotelId]);
  return r.rows[0]?.payout_mode ?? null;
}

// ---------------------------------------------------------------------------
// Daily payout scheduling (migration 051: hotel_daily_payout_runs)
// ---------------------------------------------------------------------------

export type DailyRunStatus = "claimed" | "initiated" | "below_threshold" | "nothing" | "skipped" | "error";

export interface DailyRunClaim {
  id: string;
  hotel_id: string;
  run_date: string;
  attempts: number;
}

/** Hotels in daily mode whose configured time has arrived today and that still need (another) evaluation. */
export async function listDailyHotelsDue(localDate: string, localTime: string, limit: number): Promise<{ hotel_id: string; payout_time: string }[]> {
  const r = await pool.query<{ hotel_id: string; payout_time: string }>(
    `SELECT h.id AS hotel_id, h.payout_time::text AS payout_time
       FROM hotels h
       LEFT JOIN hotel_daily_payout_runs r ON r.hotel_id = h.id AND r.run_date = $1::date
      WHERE h.payout_mode = 'daily' AND h.payout_time IS NOT NULL AND h.payout_time <= $2::time
        AND (r.id IS NULL OR r.status IN ('claimed', 'skipped', 'error'))
      ORDER BY h.payout_time, h.id
      LIMIT $3`,
    [localDate, localTime, limit]
  );
  return r.rows;
}

/**
 * Claims today's evaluation of one hotel. Exactly one of any number of
 * concurrent callers gets a row back:
 *   - first evaluation of the day: INSERT wins;
 *   - a 'claimed' row whose lease expired (the previous run died): re-claimed;
 *   - a 'skipped'/'error' row older than the retry spacing and under the
 *     attempt cap: retried.
 * 'initiated', 'below_threshold' and 'nothing' are final for the day.
 * This only prevents re-EVALUATING; it is not what prevents double
 * payment — the order claim under the hotel row lock is.
 */
export async function claimDailyRun(
  hotelId: string,
  localDate: string,
  scheduledTime: string,
  opts: { maxAttempts: number; retryAfterMinutes: number; leaseMinutes: number }
): Promise<DailyRunClaim | null> {
  const r = await pool.query<DailyRunClaim>(
    `INSERT INTO hotel_daily_payout_runs AS runs (hotel_id, run_date, scheduled_time, status, attempts, claimed_until)
     VALUES ($1, $2::date, $3::time, 'claimed', 1, now() + make_interval(mins => $4::int))
     ON CONFLICT (hotel_id, run_date) DO UPDATE
        SET status = 'claimed', attempts = runs.attempts + 1, scheduled_time = EXCLUDED.scheduled_time,
            claimed_until = now() + make_interval(mins => $4::int)
      WHERE runs.attempts < $5::int
        AND ((runs.status = 'claimed' AND runs.claimed_until < now())
          OR (runs.status IN ('skipped', 'error') AND runs.updated_at < now() - make_interval(mins => $6::int)))
     RETURNING runs.id, runs.hotel_id, runs.run_date::text AS run_date, runs.attempts`,
    [hotelId, localDate, scheduledTime, Math.ceil(opts.leaseMinutes), Math.ceil(opts.maxAttempts), Math.ceil(opts.retryAfterMinutes)]
  );
  return r.rows[0] ?? null;
}

export async function finishDailyRun(runId: string, status: Exclude<DailyRunStatus, "claimed">, detail: string | null, payoutId: string | null): Promise<void> {
  await pool.query(
    `UPDATE hotel_daily_payout_runs SET status = $2, detail = $3, payout_id = COALESCE($4::uuid, payout_id), claimed_until = NULL
      WHERE id = $1`,
    [runId, status, detail ? detail.slice(0, 300) : null, payoutId]
  );
}

/** Today's scheduled-evaluation record for a hotel (admin/hotel visibility), or null. */
export async function getDailyRun(hotelId: string, localDate: string): Promise<{ status: DailyRunStatus; detail: string | null; payout_id: string | null } | null> {
  const r = await pool.query(
    "SELECT status, detail, payout_id FROM hotel_daily_payout_runs WHERE hotel_id = $1 AND run_date = $2::date",
    [hotelId, localDate]
  );
  return r.rows[0] ?? null;
}
