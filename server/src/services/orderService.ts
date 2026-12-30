import { pool } from "../config/db";
import { ApiError } from "../middleware/errorHandler";
import { reserveFromBudgetInTx, settleReservationInTx, releaseReservationInTx } from "./budgetService";
import { generateOrderQrPayload, verifyOrderQrPayload } from "../lib/qr";
import * as notificationEvents from "./notificationEvents";
import { getHotelOrderCommissionPercent, PAYOUT_FEE_PERCENT, splitOrderAmountAtRate } from "../lib/hotelCommission";

export interface CartLine {
  itemId: string;
  quantity: number;
}

interface PricedLine extends CartLine {
  name: string;
  unitPrice: number;
  lineTotal: number;
}

function reservationExpired(order: { reserved_at?: string | Date | null }): boolean {
  if (!order.reserved_at) return false;
  const ttlMinutes = Number(process.env.ORDER_HOLD_TTL_MINUTES) || 30;
  return new Date(order.reserved_at).getTime() < Date.now() - ttlMinutes * 60 * 1000;
}

/**
 * Recomputes an order total entirely from menu_items rows in
 * Postgres. The client may only say "these itemIds and quantities" —
 * never the total. This is the single most important anti-fraud
 * function in the ordering flow.
 */
export async function priceCart(hotelId: string, lines: CartLine[]): Promise<{ pricedLines: PricedLine[]; amount: number }> {
  if (!lines.length) {
    throw new ApiError(400, "INVALID_ORDER", "Your order is empty.");
  }

  const hotelResult = await pool.query("SELECT id, status FROM hotels WHERE id = $1", [hotelId]);
  if (hotelResult.rows.length === 0 || hotelResult.rows[0].status !== "active") {
    throw new ApiError(404, "HOTEL_NOT_FOUND", "This hotel is not currently available.");
  }

  const pricedLines: PricedLine[] = [];
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 20) {
      throw new ApiError(400, "INVALID_ORDER", "Invalid item quantity.");
    }
    const itemResult = await pool.query(
      "SELECT id, hotel_id, name, price, available FROM menu_items WHERE id = $1",
      [line.itemId]
    );
    if (itemResult.rows.length === 0) {
      throw new ApiError(409, "ITEM_UNAVAILABLE", "One of the items in your order no longer exists.");
    }
    const item = itemResult.rows[0];
    if (item.hotel_id !== hotelId) {
      throw new ApiError(400, "INVALID_ORDER", "This item does not belong to the selected hotel.");
    }
    if (!item.available) {
      throw new ApiError(409, "ITEM_UNAVAILABLE", `${item.name} is currently unavailable.`);
    }
    const unitPrice = Number(item.price);
    const lineTotal = Math.round(unitPrice * line.quantity * 100) / 100;
    pricedLines.push({ itemId: line.itemId, quantity: line.quantity, name: item.name, unitPrice, lineTotal });
  }

  const amount = Math.round(pricedLines.reduce((sum, l) => sum + l.lineTotal, 0) * 100) / 100;
  return { pricedLines, amount };
}

/**
 * `idempotencyKey` is optional so any other future caller isn't forced
 * to supply one, but the one real caller (MealPassScreen, which places
 * an order automatically on mount with no debounced button to click)
 * always does — see migration 035. A repeated key returns the SAME
 * row instead of inserting a new one, whatever that row's current
 * status is; the caller (payOrderFromBudget) is already idempotent
 * against an already-paid order, so retrying with the same key safely
 * resumes payment on the original order rather than creating another
 * "Pending Payment" duplicate.
 */
export async function createOrder(params: {
  userId: string;
  hotelId: string;
  lines: CartLine[];
  idempotencyKey?: string;
}) {
  if (params.idempotencyKey) {
    const existing = await pool.query("SELECT * FROM orders WHERE idempotency_key = $1", [params.idempotencyKey]);
    if (existing.rows.length > 0) {
      const order = existing.rows[0];
      if (order.user_id !== params.userId) {
        throw new ApiError(403, "FORBIDDEN", "This order does not belong to you.");
      }
      return order;
    }
  }

  const { pricedLines, amount } = await priceCart(params.hotelId, params.lines);
  const commissionPercent = await getHotelOrderCommissionPercent(pool);

  const result = await pool.query(
    `INSERT INTO orders (user_id, hotel_id, items, amount, status, idempotency_key, commission_percent)
     VALUES ($1, $2, $3, $4, 'pending_payment', $5, $6)
     ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL
     DO UPDATE SET idempotency_key = orders.idempotency_key
     RETURNING *`,
    [params.userId, params.hotelId, JSON.stringify(pricedLines), amount, params.idempotencyKey ?? null, commissionPercent]
  );
  // A concurrent insert with the same key may have won the race; never
  // hand back another student's order.
  if (result.rows[0].user_id !== params.userId) {
    throw new ApiError(403, "FORBIDDEN", "This order does not belong to you.");
  }
  return result.rows[0];
}

export async function getOrderById(orderId: string) {
  const result = await pool.query("SELECT * FROM orders WHERE id = $1", [orderId]);
  if (result.rows.length === 0) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
  return result.rows[0];
}

export async function getOrdersForUser(userId: string) {
  const result = await pool.query(
    `SELECT o.*, h.name AS hotel_name
     FROM orders o LEFT JOIN hotels h ON h.id = o.hotel_id
     WHERE o.user_id = $1 ORDER BY o.created_at DESC LIMIT 50`,
    [userId]
  );
  return result.rows;
}

export async function getOrdersForHotel(hotelId: string, status?: string) {
  // student_name: the same name the hotel already sees on its Students list —
  // staff need it to call out a ready meal at the counter. LEFT JOIN so an
  // order is never dropped if a student row is missing.
  const base = `SELECT o.*, s.full_name AS student_name
                FROM orders o LEFT JOIN students s ON s.user_id = o.user_id
                WHERE o.hotel_id = $1`;
  const result = status
    ? await pool.query(`${base} AND o.status = $2 ORDER BY o.created_at DESC LIMIT 100`, [hotelId, status])
    : await pool.query(`${base} ORDER BY o.created_at DESC LIMIT 100`, [hotelId]);
  return result.rows;
}

/**
 * Generates a meal pass from the student's already-active budget (this app's
 * model: M-Pesa/Paystack funds the BUDGET once; meals are then drawn from it,
 * not charged per meal).
 *
 * IMPORTANT (hold, settle on scan): this does NOT spend the money. It places a
 * HOLD (reserveFromBudgetInTx) and mints the QR, marking the order 'paid'
 * (= "authorised, awaiting scan"). The money is only truly deducted when the
 * hotel scans the QR (redeemOrderByQr → settleReservationInTx). If the pass is
 * never scanned, the hold is released (cancelHeldOrder on leave, or the timed
 * sweep) and the money reorganizes back — nothing is lost.
 *
 * Lock order is always order row -> budget row (reserveFromBudgetInTx locks the
 * budget), the global rule that keeps this deadlock-free against scans/sweeps.
 */
export async function payOrderFromBudget(orderId: string, userId: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const orderResult = await client.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    if (orderResult.rows.length === 0) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    const order = orderResult.rows[0];

    if (order.user_id !== userId) {
      throw new ApiError(403, "FORBIDDEN", "This is not your order.");
    }
    if (order.status !== "pending_payment") {
      // Idempotency guard — re-submitting an already-paid order id
      // is a no-op that returns the existing paid order.
      await client.query("COMMIT");
      return order;
    }

    // Hold (not spend) the amount; the 'paid' flip, the QR and the hold all
    // commit together or not at all.
    const reservation = await reserveFromBudgetInTx(client, userId, Number(order.amount));

    const qrPayload = generateOrderQrPayload(order.id);

    const updated = await client.query(
      `UPDATE orders SET status = 'paid', qr_token = $1, budget_id = $2, reserved_at = now(), updated_at = now()
       WHERE id = $3 AND status = 'pending_payment' RETURNING *`,
      [qrPayload, reservation.budgetId, orderId]
    );
    if (updated.rows.length === 0) {
      // Cannot happen while we hold the row lock; refuse rather than keep a hold without a paid order.
      throw new ApiError(409, "ORDER_STATE_CHANGED", "This order changed while it was being paid. Please try again.");
    }

    await client.query("COMMIT");

    if (reservation.lowBalance) {
      notificationEvents.lowBudgetWarning(userId, reservation.budget.id, reservation.spendableTodayAfter);
    }
    // Parent low-balance alerts are evaluated only after the order/hold
    // transaction commits, so a rolled-back reservation cannot send an alert.
    const familyAlert = await pool.query(
      "SELECT fr.parent_user_id, s.full_name, c.low_balance_threshold FROM family_relationships fr JOIN family_wallet_controls c ON c.student_user_id = fr.student_user_id AND c.parent_user_id = fr.parent_user_id JOIN students s ON s.user_id = fr.student_user_id WHERE fr.student_user_id = $1 AND fr.status = 'active' AND c.low_balance_alert = true AND ($2::numeric - $3::numeric) <= c.low_balance_threshold LIMIT 1",
      [userId, reservation.budget.remaining_amount, reservation.budget.reserved_amount]
    );
    if (familyAlert.rows[0]) {
      notificationEvents.familyLowBalanceWarning(
        familyAlert.rows[0].parent_user_id,
        familyAlert.rows[0].full_name,
        Math.max(0, Number(reservation.budget.remaining_amount) - Number(reservation.budget.reserved_amount)),
        reservation.budget.id
      );
    }

    const paidOrder = updated.rows[0];
    const hotelResult = await pool.query("SELECT name FROM hotels WHERE id = $1", [paidOrder.hotel_id]);
    const hotelName = hotelResult.rows[0]?.name || "your hotel";
    notificationEvents.mealPassGenerated(userId, hotelName, Number(paidOrder.amount));
    notificationEvents.hotelOrderReceived(paidOrder.hotel_id, Number(paidOrder.amount), paidOrder.id);

    return paidOrder;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * The ONLY function that can mark an order 'redeemed'. Called by the
 * hotel's QR scanner after a successful decode. Everything the spec
 * asks for happens here in one atomic transaction:
 *   - signature verification (throws first if forged/malformed)
 *   - hotel ownership check (this order belongs to THIS hotel)
 *   - hotel ACTIVE check (a suspended hotel cannot redeem, even for
 *     an order that was placed before suspension)
 *   - payment status check (must be 'paid')
 *   - double-redemption check (must not already be 'redeemed')
 *   - the configured payout fee, already snapshotted on the order at creation
 *     (lib/hotelCommission.ts)
 *   - the state flip, via SELECT...FOR UPDATE so two hotel devices
 *     scanning the same QR in true parallel can't both win.
 */
export async function redeemOrderByQr(qrPayload: string, hotelId: string, redeemedByUserId: string) {
  const { orderId } = verifyOrderQrPayload(qrPayload);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const orderResult = await client.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    if (orderResult.rows.length === 0) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "No matching order found for this QR code.");
    }
    const order = orderResult.rows[0];

    if (order.hotel_id !== hotelId) {
      throw new ApiError(403, "FORBIDDEN", "This meal belongs to a different hotel.");
    }

    const hotelResult = await client.query("SELECT status FROM hotels WHERE id = $1", [hotelId]);
    const hotel = hotelResult.rows[0];
    if (!hotel || hotel.status !== "active") {
      throw new ApiError(403, "HOTEL_SUSPENDED", "This hotel account is not currently active.");
    }

    if (order.status === "redeemed") {
      throw new ApiError(409, "ALREADY_REDEEMED", "This QR code has already been redeemed.");
    }
    // 'ready' is a paid order the hotel has prepared — still redeemable.
    if (order.status !== "paid" && order.status !== "ready") {
      throw new ApiError(409, "NOT_PAID", "This order has not been paid for.");
    }
    if (reservationExpired(order)) {
      throw new ApiError(409, "ORDER_EXPIRED", "This meal pass has expired.");
    }

    const amount = Number(order.amount);
    const commissionPercent =
      order.commission_percent != null
        ? Number(order.commission_percent)
        : PAYOUT_FEE_PERCENT;
    const { payoutFeeAmount, hotelAmount } = splitOrderAmountAtRate(amount, commissionPercent);

    const updated = await client.query(
      `UPDATE orders SET status = 'redeemed', redeemed = TRUE, redeemed_at = now(),
              redeemed_by_hotel_user_id = $1, commission_amount = $2, commission_percent = $3,
              hotel_amount = $4, updated_at = now()
       WHERE id = $5 RETURNING *`,
      [redeemedByUserId, payoutFeeAmount, commissionPercent, hotelAmount, orderId]
    );

    // THE scan is the moment money actually leaves the student: settle the
    // hold into a real spend. Same transaction, so the redemption and the
    // deduction commit together. Order was locked first, budget second — the
    // global lock order. Orders created under the pre-reservation model have
    // no budget_id (money was already deducted at pay time), so they are
    // skipped here and never double-charged.
    if (order.budget_id) {
      await settleReservationInTx(client, order.budget_id, amount);
    }

    await client.query("COMMIT");

    const redeemedOrder = updated.rows[0];
    const hotelNameResult = await pool.query("SELECT name FROM hotels WHERE id = $1", [hotelId]);
    const hotelName = hotelNameResult.rows[0]?.name || "the hotel";
    notificationEvents.mealRedeemed(redeemedOrder.user_id, hotelName, Number(redeemedOrder.amount));
    notificationEvents.hotelMealRedeemed(hotelId, hotelAmount, redeemedOrder.id);

    return redeemedOrder;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Read-only counterpart to redeemOrderByQr — lets the hotel's
 * scanner UI show "valid, KSh 250, Chicken + Rice" BEFORE staff
 * commit to redeeming, without mutating anything.
 */
export async function verifyOrderQr(qrPayload: string, hotelId: string) {
  const { orderId } = verifyOrderQrPayload(qrPayload);

  const result = await pool.query("SELECT * FROM orders WHERE id = $1", [orderId]);
  if (result.rows.length === 0) {
    throw new ApiError(404, "ORDER_NOT_FOUND", "No matching order found for this QR code.");
  }
  const order = result.rows[0];

  if (order.hotel_id !== hotelId) {
    throw new ApiError(403, "FORBIDDEN", "This meal belongs to a different hotel.");
  }
  if (order.status === "redeemed") {
    throw new ApiError(409, "ALREADY_REDEEMED", "This QR code has already been redeemed.");
  }
  if (order.status !== "paid" && order.status !== "ready") {
    throw new ApiError(409, "NOT_PAID", "This order has not been paid for.");
  }
  if (reservationExpired(order)) {
    throw new ApiError(409, "ORDER_EXPIRED", "This meal pass has expired.");
  }

  return order;
}

/**
 * Only one legitimate transition exists outside of payment/redemption:
 * paid -> ready (the hotel marking a meal as prepared and waiting for
 * pickup). Every other transition (to 'redeemed') only ever happens
 * through the QR flow above — this function deliberately does not
 * accept 'redeemed' as a target status, so a hotel can never mark an
 * order redeemed without a real, signature-verified QR scan.
 */
export async function markOrderReady(orderId: string, hotelId: string) {
  const result = await pool.query(
    `UPDATE orders SET status = 'ready', updated_at = now()
     WHERE id = $1 AND hotel_id = $2 AND status = 'paid'
     RETURNING *`,
    [orderId, hotelId]
  );
  if (result.rows.length === 0) {
    throw new ApiError(
      409,
      "INVALID_TRANSITION",
      "This order cannot be marked ready — it may already be ready, redeemed, or belong to a different hotel."
    );
  }
  return result.rows[0];
}

/**
 * Cancels a held (paid/ready) but unscanned meal pass and releases its hold
 * back to the student's plan — "if it's not scanned and the student moves back,
 * money is not deducted, it just reorganizes." Called when the student leaves
 * the meal-pass screen. Safe and idempotent:
 *   - a pass the hotel already SCANNED is 'redeemed', so this is a no-op (the
 *     money stays correctly settled — a race where the scan just happened can
 *     never un-redeem a real sale),
 *   - an already-cancelled pass is a no-op.
 * Locks the order first, then the budget — the global lock order.
 */
export async function cancelHeldOrder(orderId: string, userId: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const orderResult = await client.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    if (orderResult.rows.length === 0) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    const order = orderResult.rows[0];
    if (order.user_id !== userId) {
      throw new ApiError(403, "FORBIDDEN", "This is not your order.");
    }
    if (order.status !== "paid" && order.status !== "ready") {
      // redeemed / cancelled / pending_payment — nothing held to release.
      await client.query("COMMIT");
      return order;
    }

    const updated = await client.query(
      `UPDATE orders SET status = 'cancelled', idempotency_key = NULL, updated_at = now()
       WHERE id = $1 AND status IN ('paid', 'ready') RETURNING *`,
      [orderId]
    );
    if (updated.rows.length === 0) {
      await client.query("COMMIT");
      return order;
    }
    if (order.budget_id) {
      await releaseReservationInTx(client, order.budget_id, Number(order.amount));
    }
    await client.query("COMMIT");
    return updated.rows[0];
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
