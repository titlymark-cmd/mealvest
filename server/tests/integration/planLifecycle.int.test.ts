/**
 * The plan-lifecycle money rules from the codebase review (findings 1, 3 and 5),
 * proven against real Postgres:
 *
 *   #3  A plan stops being spendable after its end_date. It used to stay
 *       'active' forever, so a lapsed plan could still be ordered from.
 *   #1  Money held by a meal pass is owed to a hotel. Withdrawing the whole
 *       balance while a pass is open, then getting it scanned, used to buy a
 *       free meal paid for by MealVest.
 *   #5  A 'ready' pass (hotel already prepared the food) must not be cancelled
 *       on the same 30-minute clock as an unscanned one, and the hotel must be
 *       told when a prepared meal expires.
 *
 *   TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/mealvest_test npm run test:integration
 */
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import bcrypt from "bcrypt";
import { integrationEnabled, MockPaystack, resetDatabase, configureEnv } from "./harness";

const enabled = integrationEnabled();
const skip = enabled ? false : "TEST_DATABASE_URL not set — integration tests skipped";
const mock = new MockPaystack();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const m: Record<string, any> = {};

before(async () => {
  if (!enabled) return;
  await mock.start();
  configureEnv(mock.port);
  await resetDatabase();
  m.db = await import("../../src/config/db");
  m.pay = await import("../../src/services/paymentService");
  m.budget = await import("../../src/services/budgetService");
  m.order = await import("../../src/services/orderService");
});

after(async () => {
  if (!enabled) return;
  await mock.stop();
  await new Promise((r) => setTimeout(r, 300));
  await m.db.pool.end();
});

// ---------------------------------------------------------------- helpers
async function q(sql: string, params: unknown[] = []) {
  return (await m.db.pool.query(sql, params)).rows;
}
let seq = 0;
async function makeUser(role: "student" | "hotel_owner" = "student") {
  seq++;
  const [u] = await q(
    `INSERT INTO users (email, phone_number, password_hash, pin_hash, role, auth_provider, email_verified, account_status)
     VALUES ($1, $2, $3, $4, $5, 'password', false, 'active') RETURNING id`,
    [
      `life${seq}-${crypto.randomBytes(3).toString("hex")}@int.test`,
      `2548${String(seq + 600).padStart(8, "0")}`,
      await bcrypt.hash("password123", 4),
      await bcrypt.hash("1234", 4),
      role,
    ]
  );
  if (role === "student") await q("INSERT INTO students (user_id, full_name) VALUES ($1, $2)", [u.id, `Student ${seq}`]);
  return { id: u.id as string };
}
async function makeHotel(price: number) {
  seq++;
  const [h] = await q(
    `INSERT INTO hotels (name, status, payment_method, payment_details, commission_percent, commission_override_percent)
     VALUES ($1, 'active', 'send_money', $2, 10, 10) RETURNING id`,
    [`Lifecycle Hotel ${seq}`, JSON.stringify({ method: "send_money", phoneNumber: "0700000002", accountHolderName: "Owner" })]
  );
  const [item] = await q(
    "INSERT INTO menu_items (hotel_id, name, price, category, available) VALUES ($1, 'Meal', $2, 'lunch', true) RETURNING id",
    [h.id, price]
  );
  // A hotel with nobody on staff has nobody to notify, so the test creates its
  // owner row the way a real hotel gets one.
  const owner = await makeUser("hotel_owner");
  await q(
    "INSERT INTO hotel_staff (hotel_id, user_id, full_name, permission_level, is_active) VALUES ($1, $2, 'Owner', 'owner', true)",
    [h.id, owner.id]
  );
  return { id: h.id as string, itemId: item.id as string, ownerId: owner.id as string };
}
async function fund(userId: string, amount: number, days: number) {
  const reference = m.pay.generatePaymentReference();
  await m.pay.createPendingTransaction({
    userId,
    hotelId: null,
    amount,
    phoneNumber: "254700000001",
    provider: "paystack",
    reference,
    numberOfDays: days,
  });
  await m.pay.activatePaymentIfNeeded(reference, {
    reference,
    status: "success",
    amount,
    currency: "KES",
    providerTransactionId: "ps_life",
    paidAt: null,
    raw: {},
  });
}
async function rawBudget(userId: string) {
  return (await q("SELECT * FROM budgets WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1", [userId]))[0];
}
/** A real held meal pass: createOrder -> payOrderFromBudget. */
async function hold(userId: string, amount: number) {
  const h = await makeHotel(amount);
  const o = await m.order.createOrder({ userId, hotelId: h.id, lines: [{ itemId: h.itemId, quantity: 1 }] });
  const paid = await m.order.payOrderFromBudget(o.id, userId);
  return { order: paid, hotelId: h.id };
}
const num = (v: unknown) => Number(v);

/** The plan's period is moved into the past, exactly as the calendar would: it ended yesterday. */
async function finishPlan(userId: string) {
  await q(
    `UPDATE budgets SET end_date = $2::date - 1, start_date = LEAST(start_date, $2::date - 1)
      WHERE user_id = $1 AND status = 'active'`,
    [userId, new Date().toISOString().slice(0, 10)]
  );
}

// ============================================================ scenarios

describe("plan period (#3)", { skip }, () => {
  test("a plan past its end_date refuses a new cart, a new hold and stops a pending order", async () => {
    const student = await makeUser();
    await fund(student.id, 3000, 3);

    // An order built while the plan was live, left unpaid.
    const live = await makeHotel(200);
    const pending = await m.order.createOrder({
      userId: student.id,
      hotelId: live.id,
      lines: [{ itemId: live.itemId, quantity: 1 }],
    });
    assert.equal(pending.status, "pending_payment");

    await finishPlan(student.id);

    // 1. The till: paying the pending order cannot take a hold.
    await assert.rejects(
      () => m.order.payOrderFromBudget(pending.id, student.id),
      (err: any) => err.code === "PLAN_ENDED"
    );

    // 2. The menu: a new cart is refused, so nobody walks through a payment
    //    screen for a meal they cannot fund.
    await assert.rejects(
      () => m.order.createOrder({ userId: student.id, hotelId: live.id, lines: [{ itemId: live.itemId, quantity: 1 }] }),
      (err: any) => err.code === "PLAN_ENDED"
    );

    // 3. The hold itself, called directly, refuses on its own terms.
    const direct = m.db.pool.connect();
    const client = await direct;
    try {
      await client.query("BEGIN");
      await assert.rejects(
        () => m.budget.reserveFromBudgetInTx(client, student.id, 200),
        (err: any) => {
          assert.equal(err.status, 409);
          assert.equal(err.code, "PLAN_ENDED");
          return true;
        }
      );
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }

    // Nothing was held and no money moved.
    const b = await rawBudget(student.id);
    assert.equal(num(b.reserved_amount), 0);
    assert.equal(num(b.remaining_amount), 3000);
    assert.equal(num(b.amount_spent), 0);
  });

  test("the end date itself is still a full day of meals", async () => {
    const student = await makeUser();
    await fund(student.id, 3000, 3);
    // end_date == today: the last day of the plan is still spendable.
    const b = await rawBudget(student.id);
    await q("UPDATE budgets SET end_date = $2::date WHERE id = $1", [b.id, new Date().toISOString().slice(0, 10)]);
    const { order } = await hold(student.id, 500);
    assert.equal(order.status, "paid");
  });

  test("an unspent balance stays withdrawable after the period ends", async () => {
    const student = await makeUser();
    await fund(student.id, 3000, 3);
    await finishPlan(student.id);
    const b = await rawBudget(student.id);
    assert.equal(b.status, "active", "the row is deliberately left active so the money can be withdrawn");
    assert.ok(num(b.remaining_amount) > 0);
    const view = await m.budget.getActiveBudget(student.id);
    assert.ok(view, "the student still sees the plan to withdraw from");
  });
});

describe("no free meal (#1)", { skip }, () => {
  test("withdrawing while a meal pass is open is refused, so a later scan cannot be free", async () => {
    const student = await makeUser();
    await fund(student.id, 3000, 3);
    const { order } = await hold(student.id, 500);
    await finishPlan(student.id);

    const before = await rawBudget(student.id);
    assert.equal(num(before.reserved_amount), 500, "the pass is holding money owed to a hotel");

    await assert.rejects(
      () =>
        m.budget.withdrawSavings({
          userId: student.id,
          payoutMethod: "mpesa",
          payoutDestination: "254700000001",
        }),
      (err: any) => {
        assert.equal(err.status, 409);
        assert.equal(err.code, "MEAL_PASS_OPEN");
        return true;
      }
    );

    // Nothing moved: the plan is still active with its hold intact.
    const after = await rawBudget(student.id);
    assert.equal(after.status, "active");
    assert.equal(num(after.reserved_amount), 500);
    assert.equal(num(after.remaining_amount), num(before.remaining_amount));

    // And the pass is still redeemable, so the hotel can still be paid for it.
    const staff = await makeUser("hotel_owner");
    const redeemed = await m.order.redeemOrderByQr(order.qr_token, order.hotel_id, staff.id);
    assert.equal(redeemed.status, "redeemed");
    const settled = await rawBudget(student.id);
    assert.equal(num(settled.reserved_amount), 0);
    assert.equal(num(settled.amount_spent), 500);
  });

  test("a cancelled pass cannot be scanned afterwards", async () => {
    const student = await makeUser();
    await fund(student.id, 3000, 3);
    const { order } = await hold(student.id, 400);
    await m.order.cancelHeldOrder(order.id, student.id);
    const staff = await makeUser("hotel_owner");
    await assert.rejects(
      () => m.order.redeemOrderByQr(order.qr_token, order.hotel_id, staff.id),
      (err: any) => err.code === "NOT_PAID"
    );
  });
});

describe("ready passes get their own clock (#5)", { skip }, () => {
  test("a prepared meal survives the 30-minute paid TTL and expires later, with the hotel told", async () => {
    const student = await makeUser();
    await fund(student.id, 3000, 3);
    const { order, hotelId } = await hold(student.id, 600);
    await m.order.markOrderReady(order.id, hotelId);

    // 45 minutes old: past the unpaid-pass TTL, inside the ready window.
    await q("UPDATE orders SET reserved_at = now() - interval '45 minutes' WHERE id = $1", [order.id]);
    const first = await m.budget.releaseExpiredReservations();
    assert.equal(first.released, 0, "a prepared meal must not be swept on the 30-minute clock");
    const [stillReady] = await q("SELECT status FROM orders WHERE id = $1", [order.id]);
    assert.equal(stillReady.status, "ready");
    const held = await rawBudget(student.id);
    assert.equal(num(held.reserved_amount), 600, "the hotel can still be paid for the meal it made");

    // Now past the ready window (default 180 minutes).
    await q("UPDATE orders SET reserved_at = now() - interval '200 minutes' WHERE id = $1", [order.id]);
    const second = await m.budget.releaseExpiredReservations();
    assert.equal(second.released, 1);

    const [expired] = await q("SELECT status FROM orders WHERE id = $1", [order.id]);
    assert.equal(expired.status, "cancelled");
    const released = await rawBudget(student.id);
    assert.equal(num(released.reserved_amount), 0, "the hold went back to the plan");
    assert.equal(num(released.remaining_amount), 3000, "no money was taken for an uncollected meal");

    // Both audiences are told: the student about the money, the hotel about the
    // prepared meal nobody collected. Notifications are dispatched after the
    // transaction, so give the background write a moment.
    await new Promise((r) => setTimeout(r, 500));
    const notes = await q("SELECT type FROM notifications WHERE type IN ('meal_pass_expired', 'hotel_order_expired')");
    const types = notes.map((n: { type: string }) => n.type);
    assert.ok(types.includes("meal_pass_expired"), "student notified");
    assert.ok(types.includes("hotel_order_expired"), "hotel notified");

    // And the expired pass cannot be scanned back to life.
    const staff = await makeUser("hotel_owner");
    await assert.rejects(
      () => m.order.redeemOrderByQr(order.qr_token, hotelId, staff.id),
      (err: any) => err.code === "NOT_PAID" || err.code === "ORDER_EXPIRED"
    );
  });

  test("an unscanned pass is still swept on the 30-minute clock", async () => {
    const student = await makeUser();
    await fund(student.id, 3000, 3);
    const { order } = await hold(student.id, 300);
    await q("UPDATE orders SET reserved_at = now() - interval '45 minutes' WHERE id = $1", [order.id]);
    const result = await m.budget.releaseExpiredReservations();
    assert.equal(result.released, 1);
    const [swept] = await q("SELECT status FROM orders WHERE id = $1", [order.id]);
    assert.equal(swept.status, "cancelled");
  });
});
