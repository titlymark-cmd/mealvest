/**
 * Daily-only hotel payouts, the fixed 10% payout fee, and the payout
 * scheduler. REAL Postgres (TEST_DATABASE_URL, localhost
 * only) + the in-process mock Paystack. No real provider is called, no
 * money moves, no production credentials are used.
 *   TEST_DATABASE_URL=postgres://user:pass@127.0.0.1:5432/mealvest_test npm run test:integration
 */
import { describe, test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import bcrypt from "bcrypt";
import { integrationEnabled, MockPaystack, MockCyzora, resetDatabase, configureEnv, listen, http_ } from "./harness";

const enabled = integrationEnabled();
const skip = enabled ? false : "TEST_DATABASE_URL not set — integration tests skipped";
const mock = new MockPaystack();
const cyzora = new MockCyzora();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const m: Record<string, any> = {};
let api: { base: string; close: () => Promise<void> };

// 2026-10-24 21:00 in Africa/Nairobi (UTC+3, no DST)
const NAIROBI_2100 = new Date("2026-10-24T18:00:00Z");
const NEXT_DAY_2100 = new Date("2026-10-25T18:00:00Z");

before(async () => {
  if (!enabled) return;
  await mock.start();
  await cyzora.start();
  configureEnv(mock.port);
  process.env.CYZORA_SECRET_KEY = "sk_test_local_cyzora";
  process.env.CYZORA_WEBHOOK_SECRET = "whsec_local_test_only";
  process.env.CYZORA_BASE_URL = `http://127.0.0.1:${cyzora.port}/api/v1`;
  process.env.AUTO_PAYOUTS_ENABLED = "true";
  process.env.AUTO_PAYOUT_THRESHOLD_KES = "40";
  await resetDatabase();
  m.db = await import("../../src/config/db");
  m.env = await import("../../src/config/env");
  m.order = await import("../../src/services/orderService");
  m.payout = await import("../../src/services/hotelPayoutService");
  m.daily = await import("../../src/services/dailyPayoutService");
  m.model = await import("../../src/models/hotelPayoutModel");
  m.jwt = await import("../../src/lib/jwt");
  m.qr = await import("../../src/lib/qr");
  const { createApp } = await import("../../src/app");
  api = await listen(createApp());
});

after(async () => {
  if (!enabled) return;
  await api.close();
  await mock.stop();
  await cyzora.stop();
  await new Promise((r) => setTimeout(r, 300));
  await m.db.pool.end();
});

// ---------------------------------------------------------------- helpers
async function q(sql: string, params: unknown[] = []) {
  return (await m.db.pool.query(sql, params)).rows;
}
let seq = 0;
async function makeUser(role: "student" | "mealvest_admin" | "hotel_owner" = "student") {
  seq++;
  const [u] = await q(
    `INSERT INTO users (email, phone_number, password_hash, pin_hash, role, auth_provider, email_verified, account_status)
     VALUES ($1, $2, $3, $4, $5, 'password', false, 'active') RETURNING id`,
    [`pm${seq}-${crypto.randomBytes(3).toString("hex")}@int.test`, `2547${String(seq + 7000).padStart(8, "0")}`, await bcrypt.hash("password123", 4), await bcrypt.hash("1234", 4), role]
  );
  if (role === "student") await q("INSERT INTO students (user_id, full_name) VALUES ($1, $2)", [u.id, `Student ${seq}`]);
  return { id: u.id as string, token: m.jwt.signAccessToken({ userId: u.id, role }) as string };
}
async function makeHotel(opts: { time?: string; noSettlement?: boolean } = {}) {
  seq++;
  const [h] = await q(
    `INSERT INTO hotels (name, status, payment_method, payment_details, payout_mode, payout_time)
     VALUES ($1, 'active', $2, $3, 'daily', $4::time) RETURNING id`,
    [
      `PM Hotel ${seq}`,
      opts.noSettlement ? null : "send_money",
      opts.noSettlement ? null : JSON.stringify({ method: "send_money", phoneNumber: "0700000001", accountHolderName: "Owner" }),
      opts.time ?? "21:00",
    ]
  );
  return h.id as string;
}
async function earn(userId: string, hotelId: string, hotelAmounts: number[]) {
  for (const a of hotelAmounts) {
    await q(
      `INSERT INTO orders (user_id, hotel_id, items, amount, status, redeemed, commission_amount, hotel_amount)
       VALUES ($1, $2, '[]', $3, 'redeemed', true, 0, $3)`,
      [userId, hotelId, a]
    );
  }
}
async function earnSplit(userId: string, hotelId: string, gross: number) {
  const commission = Math.round(gross * 10) / 100;
  await q(
    `INSERT INTO orders (user_id, hotel_id, items, amount, status, redeemed, commission_amount, hotel_amount)
     VALUES ($1, $2, '[]', $3, 'redeemed', true, $4, $5)`,
    [userId, hotelId, gross, commission, gross - commission]
  );
}
async function unpaid(hotelId: string): Promise<number> {
  return Number((await q("SELECT COALESCE(SUM(hotel_amount),0) s FROM orders WHERE hotel_id=$1 AND redeemed AND payout_id IS NULL", [hotelId]))[0].s);
}
const payoutsOf = (hotelId: string) => q("SELECT * FROM hotel_payouts WHERE hotel_id=$1 ORDER BY created_at", [hotelId]);
async function paidOrder(userId: string, hotelId: string, amount: number) {
  const [o] = await q("INSERT INTO orders (user_id, hotel_id, items, amount, status) VALUES ($1,$2,'[]',$3,'paid') RETURNING id", [userId, hotelId, amount]);
  return o.id as string;
}
async function redeem(hotelId: string, amount: number) {
  const s = await makeUser();
  const staff = await makeUser("hotel_owner");
  const orderId = await paidOrder(s.id, hotelId, amount);
  await m.order.redeemOrderByQr(m.qr.generateOrderQrPayload(orderId), hotelId, staff.id);
  const [o] = await q("SELECT commission_amount, hotel_amount FROM orders WHERE id=$1", [orderId]);
  return { orderId, commission: Number(o.commission_amount), hotelAmount: Number(o.hotel_amount) };
}
function setPayoutProvider(provider: "paystack" | "cyzora") {
  m.env.env.paymentProviderDefault = provider;
}
async function sendCyzoraWebhook(event: Record<string, unknown>) {
  const rawBody = Buffer.from(JSON.stringify(event));
  const signature = crypto.createHmac("sha256", "whsec_local_test_only").update(rawBody).digest("hex");
  const response = await fetch(`${api.base}/api/webhooks/cyzora`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Cyzora-Signature": signature },
    body: rawBody,
  });
  return { status: response.status, data: await response.json() };
}
// ============================================================ configuration
describe("payout-mode configuration", { skip }, () => {
  const base = () => ({
    email: `reg${++seq}-${crypto.randomBytes(3).toString("hex")}@int.test`,
    phoneNumber: `2547${String(seq + 9000).padStart(8, "0")}`,
    password: "Password123!",
    pin: "1234",
    hotelName: `Reg Hotel ${seq}`,
    businessType: "hotel",
    contactFullName: "Owner Name",
    settlement: { method: "send_money", phoneNumber: "0712345678", accountHolderName: "Owner Name" },
  });
  const hotelByEmail = async (email: string) => (await q("SELECT * FROM hotels WHERE contact_email = $1", [email.toLowerCase()]))[0];

  test("a new hotel registers for a daily payout at its configured time", async () => {
    const body = { ...base(), payout: { mode: "daily", payoutTime: "21:00" } };
    const r = await http_(api.base, "/api/auth/register/hotel", { method: "POST", body });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const h = await hotelByEmail(body.email);
    assert.equal(h.payout_mode, "daily");
    assert.equal(String(h.payout_time).slice(0, 5), "21:00");
    assert.equal(h.commission_override_percent, null);
  });

  test("a new hotel can register with Daily Payout and a time", async () => {
    const body = { ...base(), payout: { mode: "daily", payoutTime: "21:00" } };
    const r = await http_(api.base, "/api/auth/register/hotel", { method: "POST", body });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const h = await hotelByEmail(body.email);
    assert.equal(h.payout_mode, "daily");
    assert.equal(String(h.payout_time).slice(0, 5), "21:00");
    assert.equal(h.commission_override_percent, null);
  });

  test("instant mode, invalid times, and a smuggled fee are rejected", async () => {
    for (const payout of [{ mode: "daily" }, { mode: "daily", payoutTime: "25:00" }, { mode: "weekly", payoutTime: "09:00" }, { mode: "instant", payoutTime: "09:00" }]) {
      const body = { ...base(), payout };
      const r = await http_(api.base, "/api/auth/register/hotel", { method: "POST", body });
      assert.equal(r.status, 400, JSON.stringify(payout));
      assert.equal(await hotelByEmail(body.email), undefined);
    }
    const top = { ...base(), commissionPercent: 0, payout: { mode: "daily", payoutTime: "09:00" } };
    const r = await http_(api.base, "/api/auth/register/hotel", { method: "POST", body: top });
    const h = await hotelByEmail(top.email);
    // zod strips unknown top-level keys: whatever happened, no commission was stored
    assert.equal(h?.commission_override_percent ?? null, null);
    assert.ok(r.status === 201 || r.status === 400);
  });

  test("older clients without payout settings receive the daily default", async () => {
    const body = base();
    const r = await http_(api.base, "/api/auth/register/hotel", { method: "POST", body });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal((await hotelByEmail(body.email)).payout_mode, "daily");
    assert.equal(String((await hotelByEmail(body.email)).payout_time).slice(0, 5), "18:00");
  });

  test("existing hotels have a daily time and no fee override", async () => {
    const id = await makeHotel();
    const [h] = await q("SELECT payout_mode, payout_time, commission_override_percent FROM hotels WHERE id=$1", [id]);
    assert.deepEqual({ ...h }, { payout_mode: "daily", payout_time: "21:00:00", commission_override_percent: null });
  });

  test("the database itself rejects instant mode and missing payout times", async () => {
    const id = await makeHotel();
    await assert.rejects(q("UPDATE hotels SET payout_mode='instant' WHERE id=$1", [id]));
    await assert.rejects(q("UPDATE hotels SET payout_time=NULL WHERE id=$1", [id]));
  });
});

// ============================================================ fixed fee
describe("fixed 10% payout fee", { skip }, () => {
  test("redemption applies the fee once and freezes gross, fee, and net", async () => {
    mock.reset();
    const h = await makeHotel();
    const redeemed = await redeem(h, 100);
    assert.deepEqual([redeemed.commission, redeemed.hotelAmount], [10, 90]);
    assert.equal((await payoutsOf(h)).length, 0);
    assert.equal(mock.count("POST", "/transfer"), 0);
  });

  test("instant mode and per-hotel fee overrides are no longer supported", async () => {
    const admin = await makeUser("mealvest_admin");
    const owner = await makeUser("hotel_owner");
    const h = await makeHotel();
    await q("INSERT INTO hotel_staff (user_id, hotel_id, full_name, permission_level) VALUES ($1,$2,'Owner','owner')", [owner.id, h]);
    const instant = await http_(api.base, `/api/admin/hotels/${h}/payout-settings`, { method: "PATCH", token: admin.token, body: { mode: "instant" } });
    assert.equal(instant.status, 400);
    const removed = await http_(api.base, `/api/admin/hotels/${h}/commission`, { method: "PATCH", token: admin.token, body: { commissionPercent: 1 } });
    assert.equal(removed.status, 404);
    const own = await http_(api.base, "/api/hotel/location", { method: "PATCH", token: owner.token, body: { commissionPercent: 0, description: "x" } });
    assert.ok([200, 400].includes(own.status));
    const [row] = await q("SELECT payout_mode, commission_override_percent FROM hotels WHERE id=$1", [h]);
    assert.deepEqual(row, { payout_mode: "daily", commission_override_percent: null });
  });

  test("hotel and admin views report the daily schedule and gross-fee-net breakdown", async () => {
    const admin = await makeUser("mealvest_admin");
    const owner = await makeUser("hotel_owner");
    const h = await makeHotel({ time: "21:00" });
    await q("INSERT INTO hotel_staff (user_id, hotel_id, full_name, permission_level) VALUES ($1,$2,'Owner','owner')", [owner.id, h]);
    await redeem(h, 100);

    const list = await http_(api.base, "/api/admin/hotels", { token: admin.token });
    const row = list.data.hotels.find((x: any) => x.id === h);
    assert.equal(row.payout_mode, "daily");
    assert.equal(row.payout_time, "21:00");
    assert.equal(Number(row.payout_fee_percent), 10);

    const dash = await http_(api.base, "/api/hotel/dashboard", { token: owner.token });
    assert.equal(dash.data.stats.gross_revenue, "100.00");
    assert.equal(dash.data.stats.payout_fee_owed, "10.00");
    assert.equal(dash.data.stats.net_earnings, "90.00");

    const pay = await http_(api.base, "/api/hotel/payouts", { token: owner.token });
    assert.equal(pay.data.summary.pending_gross_amount, "100.00");
    assert.equal(pay.data.summary.pending_payout_fee_amount, "10.00");
    assert.equal(pay.data.summary.pending_amount, "90.00");
    assert.equal(pay.data.summary.payout_mode, "daily");
  });
});

describe("hotel payout balance endpoint", { skip }, () => {
  test("empty unpaid balances return exact zero totals without payout history", async () => {
    const owner = await makeUser("hotel_owner");
    const hotelId = await makeHotel();
    await q("INSERT INTO hotel_staff (user_id, hotel_id, full_name, permission_level) VALUES ($1,$2,'Owner','owner')", [owner.id, hotelId]);

    const response = await http_(api.base, "/api/hotel/payouts", { token: owner.token });
    assert.equal(response.status, 200);
    assert.equal(response.data.summary.pending_amount, "0.00");
    assert.equal(response.data.summary.pending_gross_amount, "0.00");
    assert.equal(response.data.summary.pending_payout_fee_amount, "0.00");
    assert.equal(response.data.summary.pending_fractional_carry_amount, "0.00");
    assert.equal(response.data.summary.pending_order_count, "0");
    assert.equal(response.data.summary.paid_out_total, "0");
    assert.deepEqual(response.data.payouts, []);
  });

  test("unpaid orders with no payout history match the underlying order records", async () => {
    const owner = await makeUser("hotel_owner");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await q("INSERT INTO hotel_staff (user_id, hotel_id, full_name, permission_level) VALUES ($1,$2,'Owner','owner')", [owner.id, hotelId]);
    await earnSplit(student.id, hotelId, 50);
    await earnSplit(student.id, hotelId, 25);

    const [dbBalance] = await q(
      `SELECT COALESCE(SUM(hotel_amount), 0)::numeric(12,2)::text AS total,
              COALESCE(SUM(COALESCE(hotel_amount, 0) + COALESCE(commission_amount, 0)), 0)::numeric(12,2)::text AS gross,
              COALESCE(SUM(commission_amount), 0)::numeric(12,2)::text AS payout_fee,
              COUNT(*)::text AS order_count
         FROM orders
        WHERE hotel_id = $1 AND redeemed = true AND payout_id IS NULL`,
      [hotelId]
    );
    const response = await http_(api.base, "/api/hotel/payouts", { token: owner.token });
    assert.equal(response.status, 200);
    assert.equal(response.data.summary.pending_amount, dbBalance.total);
    assert.equal(response.data.summary.pending_gross_amount, dbBalance.gross);
    assert.equal(response.data.summary.pending_payout_fee_amount, dbBalance.payout_fee);
    assert.equal(response.data.summary.pending_order_count, dbBalance.order_count);
    assert.equal(response.data.summary.pending_amount, "67.50");
    assert.equal(response.data.summary.pending_order_count, "2");
    assert.equal(response.data.summary.pending_fractional_carry_amount, "0.00");
    assert.equal(response.data.payouts.length, 0);
  });

  test("outstanding orders remain separate from multiple historical payouts", async () => {
    const owner = await makeUser("hotel_owner");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await q("INSERT INTO hotel_staff (user_id, hotel_id, full_name, permission_level) VALUES ($1,$2,'Owner','owner')", [owner.id, hotelId]);

    await earnSplit(student.id, hotelId, 100);
    const firstOrder = (await q("SELECT id FROM orders WHERE hotel_id=$1 ORDER BY created_at DESC LIMIT 1", [hotelId]))[0];
    const [firstPayout] = await q(
      `INSERT INTO hotel_payouts (hotel_id, amount, gross_amount, payout_fee_amount, status, transfer_reference)
       VALUES ($1, 90, 100, 10, 'successful', $2) RETURNING id`,
      [hotelId, `PAYOUT-BALANCE-${crypto.randomBytes(6).toString("hex")}-1`]
    );
    await q("UPDATE orders SET payout_id=$1 WHERE id=$2", [firstPayout.id, firstOrder.id]);

    await earnSplit(student.id, hotelId, 66.67);
    const secondOrder = (await q("SELECT id FROM orders WHERE hotel_id=$1 AND payout_id IS NULL ORDER BY created_at DESC LIMIT 1", [hotelId]))[0];
    const [secondPayout] = await q(
      `INSERT INTO hotel_payouts (hotel_id, amount, gross_amount, payout_fee_amount, status, transfer_reference)
       VALUES ($1, 60, 66.67, 6.67, 'successful', $2) RETURNING id`,
      [hotelId, `PAYOUT-BALANCE-${crypto.randomBytes(6).toString("hex")}-2`]
    );
    await q("UPDATE orders SET payout_id=$1 WHERE id=$2", [secondPayout.id, secondOrder.id]);

    const paidOnly = await http_(api.base, "/api/hotel/payouts", { token: owner.token });
    assert.equal(paidOnly.status, 200);
    assert.equal(paidOnly.data.summary.pending_amount, "0.00");
    assert.equal(paidOnly.data.summary.paid_out_total, "150.00");
    assert.equal(paidOnly.data.payouts.length, 2);

    await earnSplit(student.id, hotelId, 50);
    await earnSplit(student.id, hotelId, 25);
    const [dbBalance] = await q(
      `SELECT COALESCE(SUM(hotel_amount), 0)::numeric(12,2)::text AS total,
              COALESCE(SUM(COALESCE(hotel_amount, 0) + COALESCE(commission_amount, 0)), 0)::numeric(12,2)::text AS gross,
              COALESCE(SUM(commission_amount), 0)::numeric(12,2)::text AS payout_fee,
              COUNT(*)::text AS order_count
         FROM orders
        WHERE hotel_id = $1 AND redeemed = true AND payout_id IS NULL`,
      [hotelId]
    );
    const response = await http_(api.base, "/api/hotel/payouts", { token: owner.token });
    assert.equal(response.status, 200);
    assert.equal(response.data.summary.pending_amount, dbBalance.total);
    assert.equal(response.data.summary.pending_gross_amount, dbBalance.gross);
    assert.equal(response.data.summary.pending_payout_fee_amount, dbBalance.payout_fee);
    assert.equal(response.data.summary.pending_order_count, dbBalance.order_count);
    assert.equal(response.data.summary.pending_amount, "67.50");
    assert.equal(response.data.summary.pending_gross_amount, "75.00");
    assert.equal(response.data.summary.pending_payout_fee_amount, "7.50");
    assert.equal(response.data.summary.pending_order_count, "2");
    assert.equal(response.data.summary.paid_out_total, "150.00");
    assert.equal(response.data.summary.paid_out_gross_total, "166.67");
    assert.equal(response.data.summary.paid_out_fee_total, "16.67");
    assert.equal(response.data.payouts.length, 2);
  });

  test("fractional carry from a previous payout remains payable with and without new orders", async () => {
    const owner = await makeUser("hotel_owner");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await q("INSERT INTO hotel_staff (user_id, hotel_id, full_name, permission_level) VALUES ($1,$2,'Owner','owner')", [owner.id, hotelId]);

    await earnSplit(student.id, hotelId, 333.53);
    const [historicalOrder] = await q("SELECT id FROM orders WHERE hotel_id=$1 ORDER BY created_at DESC LIMIT 1", [hotelId]);
    const [payout] = await q(
      `INSERT INTO hotel_payouts
         (hotel_id, amount, gross_amount, payout_fee_amount, fractional_carry_out, provider, status, transfer_reference)
       VALUES ($1, 300, 333.53, 33.35, 0.18, 'cyzora', 'successful', $2)
       RETURNING id`,
      [hotelId, `PAYOUT-CARRY-${crypto.randomBytes(6).toString("hex")}`]
    );
    await q("UPDATE orders SET payout_id=$1 WHERE id=$2", [payout.id, historicalOrder.id]);

    const carriedOnly = await http_(api.base, "/api/hotel/payouts", { token: owner.token });
    assert.equal(carriedOnly.status, 200);
    assert.equal(carriedOnly.data.summary.pending_amount, "0.18");
    assert.equal(carriedOnly.data.summary.pending_fractional_carry_amount, "0.18");
    assert.equal(carriedOnly.data.summary.pending_order_count, "0");

    await earnSplit(student.id, hotelId, 100);
    const carryWithOrder = await http_(api.base, "/api/hotel/payouts", { token: owner.token });
    assert.equal(carryWithOrder.status, 200);
    assert.equal(carryWithOrder.data.summary.pending_amount, "90.18");
    assert.equal(carryWithOrder.data.summary.pending_fractional_carry_amount, "0.18");
    assert.equal(carryWithOrder.data.summary.pending_order_count, "1");

    const [dbBalance] = await q(
      `SELECT (COALESCE(SUM(hotel_amount), 0) + 0.18)::numeric(12,2)::text AS payable_total
         FROM orders
        WHERE hotel_id=$1 AND redeemed=true AND payout_id IS NULL`,
      [hotelId]
    );
    assert.equal(carryWithOrder.data.summary.pending_amount, dbBalance.payable_total);
  });

  test("a missing hotel is an explicit error, not a fabricated zero balance", async () => {
    const missingHotelId = crypto.randomUUID();
    await assert.rejects(m.model.getUnpaidBalance(missingHotelId), /was not found/);
  });

  test("authorization and database failures remain visible", async () => {
    const owner = await makeUser("hotel_owner");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await q("INSERT INTO hotel_staff (user_id, hotel_id, full_name, permission_level) VALUES ($1,$2,'Owner','owner')", [owner.id, hotelId]);

    const unauthorized = await http_(api.base, "/api/hotel/payouts", { token: student.token });
    assert.equal(unauthorized.status, 403);

    const dbPool = m.db.pool as any;
    const originalQuery = dbPool.query;
    const databaseError = new Error("simulated unpaid-balance query failure");
    dbPool.query = function (query: unknown, ...args: unknown[]) {
      if (typeof query === "string" && query.includes("FROM hotels h") && query.includes("LEFT JOIN orders o")) {
        return Promise.reject(databaseError);
      }
      return originalQuery.apply(this, [query, ...args]);
    };
    try {
      const failed = await http_(api.base, "/api/hotel/payouts", { token: owner.token });
      assert.equal(failed.status, 500);
      assert.equal(failed.data.error.code, "INTERNAL_ERROR");
    } finally {
      dbPool.query = originalQuery;
    }
  });
});

// ============================================================ daily
describe("Daily Payout", { skip }, () => {
  // Hotels left over from earlier tests would also come due at 21:00 and
  // consume the mock's one-shot failure behaviours. Park every existing
  // hotel at 23:59 (daily): none of this suite's runs go past 23:30.
  beforeEach(async () => {
    await q("UPDATE hotels SET payout_mode = 'daily', payout_time = '23:59'");
  });

  test("redemption never pays immediately; the configured daily run settles accumulated earnings", async () => {
    mock.reset();
    const s = await makeUser(); const h = await makeHotel({ time: "21:00" });
    await redeem(h, 100); // 90 net, well over 40
    assert.equal((await payoutsOf(h)).length, 0);
    assert.equal(mock.count("POST", "/transfer"), 0);
    await earn(s.id, h, [40]);
    assert.equal((await payoutsOf(h)).length, 0);
    assert.equal(await unpaid(h), 130);
  });

  test("at the configured time ONE payout carries the whole accumulated balance (20+30+40+25 = 115)", async () => {
    mock.reset();
    const s = await makeUser(); const h = await makeHotel({ mode: "daily", time: "21:00" });
    await earn(s.id, h, [20, 30, 40, 25]);
    const early = await m.daily.runDailyPayouts({ now: new Date("2026-10-24T17:59:00Z") }); // 20:59
    assert.equal((await payoutsOf(h)).length, 0);
    assert.ok(early.localTime === "20:59");
    const run = await m.daily.runDailyPayouts({ now: NAIROBI_2100 });
    assert.ok(run.initiated >= 1);
    const ps = await payoutsOf(h);
    assert.equal(ps.length, 1);
    assert.equal(Number(ps[0].amount), 115);
    assert.equal(ps[0].initiated_by_admin_id, null);
    assert.equal((await q("SELECT count(*)::int n FROM orders WHERE payout_id=$1", [ps[0].id]))[0].n, 4);
    assert.equal(await unpaid(h), 0);
    assert.equal(mock.count("POST", "/transfer"), 1);
    const [rr] = await q("SELECT status, payout_id FROM hotel_daily_payout_runs WHERE hotel_id=$1", [h]);
    assert.deepEqual({ status: rr.status, payout_id: rr.payout_id }, { status: "initiated", payout_id: ps[0].id });
  });

  test("running the job again, or two schedulers at once, never creates a second payout", async () => {
    mock.reset();
    const s = await makeUser(); const h = await makeHotel({ mode: "daily", time: "21:00" });
    await earn(s.id, h, [100]);
    await Promise.all([m.daily.runDailyPayouts({ now: NAIROBI_2100 }), m.daily.runDailyPayouts({ now: NAIROBI_2100 }), m.daily.runDailyPayouts({ now: NAIROBI_2100 })]);
    await m.daily.runDailyPayouts({ now: NAIROBI_2100 });
    assert.equal((await payoutsOf(h)).length, 1);
    assert.equal(mock.count("POST", "/transfer"), 1);
    assert.equal((await q("SELECT count(*)::int n FROM hotel_daily_payout_runs WHERE hotel_id=$1", [h]))[0].n, 1);
  });

  test("below KSh 40 at the scheduled time carries forward and the hotel stays Daily; paid at the NEXT evaluation once >= 40", async () => {
    mock.reset();
    const s = await makeUser(); const h = await makeHotel({ mode: "daily", time: "21:00" });
    await earn(s.id, h, [35]);
    await m.daily.runDailyPayouts({ now: NAIROBI_2100 });
    assert.equal((await payoutsOf(h)).length, 0);
    assert.equal(await unpaid(h), 35);
    const [r1] = await q("SELECT status FROM hotel_daily_payout_runs WHERE hotel_id=$1", [h]);
    assert.equal(r1.status, "below_threshold");
    await earn(s.id, h, [10]); // 45 now, later the same evening
    await m.daily.runDailyPayouts({ now: new Date("2026-10-24T19:00:00Z") }); // still same Nairobi day
    assert.equal((await payoutsOf(h)).length, 0);
    assert.equal((await q("SELECT payout_mode FROM hotels WHERE id=$1", [h]))[0].payout_mode, "daily");
    await m.daily.runDailyPayouts({ now: NEXT_DAY_2100 });
    const ps = await payoutsOf(h);
    assert.equal(ps.length, 1);
    assert.equal(Number(ps[0].amount), 45);
  });

  test("hotels with different times are evaluated independently", async () => {
    mock.reset();
    const s = await makeUser();
    const early = await makeHotel({ mode: "daily", time: "09:00" });
    const late = await makeHotel({ mode: "daily", time: "23:30" });
    await earn(s.id, early, [60]); await earn(s.id, late, [70]);
    await m.daily.runDailyPayouts({ now: NAIROBI_2100 });
    assert.equal((await payoutsOf(early)).length, 1);
    assert.equal((await payoutsOf(late)).length, 0);
    await m.daily.runDailyPayouts({ now: new Date("2026-10-24T20:30:00Z") }); // 23:30
    assert.equal((await payoutsOf(late)).length, 1);
    assert.equal((await payoutsOf(early)).length, 1);
  });

  test("an order completed after the reservation is NOT swept into that payout", async () => {
    mock.reset();
    const s = await makeUser(); const h = await makeHotel({ mode: "daily", time: "21:00" });
    await earn(s.id, h, [100]);
    const claimed = await m.model.claimPendingOrdersForPayout(h, "PO-test-reserve-" + crypto.randomBytes(3).toString("hex"), null, "paystack", { perPayoutMaxKes: 5000, dailyMaxKes: 1e6 }, 40);
    assert.equal(Number(claimed.amount), 100);
    await earn(s.id, h, [20]); // arrives while the payout is being processed
    assert.equal(Number(claimed.amount), 100);
    assert.equal((await q("SELECT count(*)::int n FROM orders WHERE payout_id=$1", [claimed.id]))[0].n, 1);
    assert.equal(await unpaid(h), 20);
  });

  test("a failed scheduled payout preserves the entitlement and waits for a safe admin retry", async () => {
    mock.reset();
    const s = await makeUser(); const h = await makeHotel({ time: "21:00" });
    await earn(s.id, h, [80]);
    mock.nextTransfer = "400"; // definite provider rejection
    await m.daily.runDailyPayouts({ now: NAIROBI_2100 });
    const ps = await payoutsOf(h);
    assert.equal(ps.length, 1);
    assert.equal(ps[0].status, "failed");
    assert.equal(await unpaid(h), 80); // released back to unpaid, not lost
    assert.equal(mock.count("POST", "/transfer"), 1);
    // the next scheduled evaluation honours the existing failure cooldown instead of retrying blindly
    await m.daily.runDailyPayouts({ now: NEXT_DAY_2100 });
    assert.equal((await payoutsOf(h)).length, 1);
    assert.equal(mock.count("POST", "/transfer"), 1);
  });

  test("an administrator can retry only a confirmed failed payout", async () => {
    mock.reset();
    const admin = await makeUser("mealvest_admin");
    const s = await makeUser(); const h = await makeHotel({ time: "21:00" });
    await earn(s.id, h, [80]);
    mock.nextTransfer = "400";
    await m.daily.runDailyPayouts({ now: NAIROBI_2100 });
    const [failed] = await payoutsOf(h);

    mock.transferInitialStatus = "success";
    const retry = await http_(api.base, `/api/admin/payouts/${failed.id}/retry`, { method: "POST", token: admin.token });
    assert.equal(retry.status, 201, JSON.stringify(retry.data));
    assert.equal(retry.data.payout.status, "successful");
    assert.equal(Number(retry.data.payout.amount), 80);
    assert.equal((await payoutsOf(h)).length, 2);
    assert.equal(mock.count("POST", "/transfer"), 2);

    const duplicate = await http_(api.base, `/api/admin/payouts/${failed.id}/retry`, { method: "POST", token: admin.token });
    assert.equal(duplicate.status, 404);
    assert.equal(mock.count("POST", "/transfer"), 2);
  });

  test("provider fees are tracked separately from the hotel's 90% and a retry keeps the hotel share untouched", async () => {
    mock.reset();
    const admin = await makeUser("mealvest_admin");
    const s = await makeUser();
    const h = await makeHotel({ time: "21:00" });
    await earnSplit(s.id, h, 300);

    const payout = await m.model.claimPendingOrdersForPayout(h, "PO-fee-shortfall-" + crypto.randomBytes(3).toString("hex"), null, "paystack", { perPayoutMaxKes: 5000, dailyMaxKes: 1000000 }, 40);
    assert.ok(payout);
    assert.equal(Number(payout.amount), 270);

    await m.model.markSubmitting(payout.id);
    const accepted = await m.model.recordSendAccepted(payout.id, { status: "successful", transferCode: "TRF_fee", providerFeeAmount: 40 });
    assert.ok(accepted);
    assert.equal(Number(accepted.amount), 270);
    assert.equal(Number(accepted.payout_fee_amount), 30);
    assert.equal(Number(accepted.provider_fee_amount), 40);
    assert.equal(Number(accepted.provider_fee_shortfall_amount), 10);

    const retry = await http_(api.base, `/api/admin/payouts/${payout.id}/retry`, { method: "POST", token: admin.token });
    assert.equal(retry.status, 409);
    assert.equal(retry.data.error.code, "INVALID_TRANSITION");
    assert.equal(Number((await m.model.getPayoutById(payout.id))?.amount ?? 0), 270);
  });

  test("an uncertain (unknown) outcome is never re-sent by the scheduler — it waits for reconciliation", async () => {
    mock.reset();
    const s = await makeUser(); const h = await makeHotel({ mode: "daily", time: "21:00" });
    await earn(s.id, h, [80]);
    mock.nextTransfer = "drop"; // provider created it, response lost
    await m.daily.runDailyPayouts({ now: NAIROBI_2100 });
    let ps = await payoutsOf(h);
    assert.equal(ps.length, 1);
    assert.equal(ps[0].status, "unknown");
    await earn(s.id, h, [60]);
    await m.daily.runDailyPayouts({ now: NEXT_DAY_2100 });
    ps = await payoutsOf(h);
    assert.equal(ps.length, 1); // no second payout while the first is unresolved
    assert.equal(mock.count("POST", "/transfer"), 1);
    assert.equal(await unpaid(h), 60); // the later earnings are untouched
  });

  test("one hotel's problem does not stop other hotels", async () => {
    mock.reset();
    const s = await makeUser();
    const broken = await makeHotel({ mode: "daily", time: "08:00", noSettlement: true });
    const good = await makeHotel({ mode: "daily", time: "09:00" });
    await earn(s.id, broken, [90]); await earn(s.id, good, [90]);
    const run = await m.daily.runDailyPayouts({ now: NAIROBI_2100 });
    assert.equal((await payoutsOf(good)).length, 1);
    assert.equal((await payoutsOf(broken)).length, 0);
    assert.equal(await unpaid(broken), 90);
    assert.ok(run.skipped + run.errors >= 1);
  });

  test("instant mode cannot be re-enabled and unpaid earnings remain scheduled", async () => {
    mock.reset();
    const admin = await makeUser("mealvest_admin");
    const s = await makeUser(); const h = await makeHotel({ time: "21:00" });
    await earn(s.id, h, [100]);
    const r = await http_(api.base, `/api/admin/hotels/${h}/payout-settings`, { method: "PATCH", token: admin.token, body: { mode: "instant" } });
    assert.equal(r.status, 400, JSON.stringify(r.data));
    assert.equal((await payoutsOf(h)).length, 0);
    assert.equal(await unpaid(h), 100);
    await m.daily.runDailyPayouts({ now: NAIROBI_2100 });
    assert.equal(Number((await payoutsOf(h))[0].amount), 100);
  });

  test("the cron endpoint is secret-protected and returns the run summary", async () => {
    const none = await http_(api.base, "/api/cron/daily-payouts");
    assert.equal(none.status, 401);
    const wrong = await http_(api.base, "/api/cron/daily-payouts", { headers: { authorization: "Bearer nope" } });
    assert.equal(wrong.status, 401);
    const ok = await http_(api.base, "/api/cron/daily-payouts", { headers: { authorization: "Bearer integration-cron-secret" } });
    assert.equal(ok.status, 200);
    assert.equal(typeof ok.data.localDate, "string");
    assert.equal(ok.data.enabled, true);
  });
});

describe("Cyzora payout accounting and recovery", { skip }, () => {
  test("fractional entitlements accumulate across whole-KES payouts without changing the order split", async () => {
    cyzora.reset();
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await earnSplit(student.id, hotelId, 193.84); // 174.46 hotel entitlement
    await earnSplit(student.id, hotelId, 139.69); // 125.72 hotel entitlement

    const first = await m.payout.triggerPayout(hotelId, admin.id);
    assert.equal(first.status, "processing");
    assert.equal(Number(first.amount), 300);
    assert.equal(Number(first.gross_amount), 333.53);
    assert.equal(Number(first.payout_fee_amount), 33.35);
    assert.equal(Number(first.fractional_carry_in), 0);
    assert.equal(Number(first.fractional_carry_out), 0.18);
    assert.equal(cyzora.requests.find((r: any) => r.method === "POST" && r.path === "/api/v1/payouts")?.body.amount, 30000);

    const firstReference = [...cyzora.payouts.keys()][0];
    cyzora.payouts.get(firstReference)!.status = "paid";
    assert.equal((await m.payout.verifyPayout(first.id)).status, "successful");
    assert.equal((await m.model.getUnpaidBalance(hotelId)).total, "0.18");

    await earnSplit(student.id, hotelId, 139.69);
    const second = await m.payout.triggerPayout(hotelId, admin.id);
    assert.equal(Number(second.amount), 125);
    assert.equal(Number(second.fractional_carry_in), 0.18);
    assert.equal(Number(second.fractional_carry_out), 0.9);
    assert.equal(cyzora.requests.filter((r: any) => r.method === "POST" && r.path === "/api/v1/payouts")[1].body.amount, 12500);
  });

  test("KES 30 minimum is respected and sub-minimum fractional earnings stay payable", async () => {
    cyzora.reset();
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    const originalThreshold = m.env.env.autoPayoutThresholdKes;
    m.env.env.autoPayoutThresholdKes = 30;
    try {
      await earnSplit(student.id, hotelId, 33.32); // 29.99 net
      await assert.rejects(m.payout.triggerPayout(hotelId, admin.id), (error: any) => error.code === "BELOW_PAYOUT_THRESHOLD");
      assert.equal((await m.model.getUnpaidBalance(hotelId)).total, "29.99");
      assert.equal(cyzora.count("POST", "/api/v1/payouts"), 0);

      await earnSplit(student.id, hotelId, 0.02); // brings entitlement to 30.01
      const payout = await m.payout.triggerPayout(hotelId, admin.id);
      assert.equal(Number(payout.amount), 30);
      assert.equal(Number(payout.fractional_carry_out), 0.01);
      assert.equal(cyzora.count("POST", "/api/v1/payouts"), 1);
    } finally {
      m.env.env.autoPayoutThresholdKes = originalThreshold;
    }
  });

  test("unsupported configured destinations stay payable and are not submitted", async () => {
    cyzora.reset();
    setPayoutProvider("cyzora");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await q("UPDATE hotels SET payment_method='bank', payment_details=$2 WHERE id=$1", [
      hotelId,
      JSON.stringify({ method: "bank", bankName: "Unmapped bank", accountNumber: "123456" }),
    ]);
    await earnSplit(student.id, hotelId, 100);

    await assert.rejects(m.payout.triggerPayout(hotelId, student.id), (error: any) => error.code === "PAYOUT_METHOD_NOT_SUPPORTED");
    assert.equal((await m.model.getUnpaidBalance(hotelId)).total, "90.00");
    assert.equal((await payoutsOf(hotelId)).length, 0);
    assert.equal(cyzora.count("POST", "/api/v1/payouts"), 0);
  });

  test("failed fractional payout restores the exact entitlement and an explicit retry does not duplicate it", async () => {
    cyzora.reset();
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    const originalThreshold = m.env.env.autoPayoutThresholdKes;
    m.env.env.autoPayoutThresholdKes = 30;
    try {
      await earnSplit(student.id, hotelId, 33.89); // 30.50 hotel entitlement
      cyzora.nextPayoutError = { status: 400, error: "Insufficient wallet funds" };

      const failed = await m.payout.triggerPayout(hotelId, admin.id);
      assert.equal(failed.status, "failed");
      assert.equal((await m.model.getUnpaidBalance(hotelId)).total, "30.50");

      const retry = await m.payout.retryFailedPayout(failed.id, admin.id);
      assert.equal(retry.status, "processing");
      assert.equal(Number(retry.amount), 30);
      assert.equal(Number(retry.fractional_carry_out), 0.5);
      assert.equal(cyzora.count("POST", "/api/v1/payouts"), 2);
      await assert.rejects(
        m.payout.retryFailedPayout(failed.id, admin.id),
        (error: any) => error.code === "PAYOUT_ALREADY_PENDING"
      );
      assert.equal(cyzora.count("POST", "/api/v1/payouts"), 2);
    } finally {
      m.env.env.autoPayoutThresholdKes = originalThreshold;
    }
  });

  test("submits and records the full hotel amount while an over-commission actual fee becomes negative Mealvest net", async () => {
    cyzora.reset();
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await earnSplit(student.id, hotelId, 100);

    const response = await http_(api.base, "/api/admin/payouts/trigger", {
      method: "POST",
      token: admin.token,
      body: { hotelId },
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    const payout = response.data.payout;
    assert.equal(payout.status, "processing");
    assert.notEqual(payout.status, "failed");
    assert.equal(Number(payout.amount), 90);

    const request = cyzora.requests.find((item) => item.method === "POST" && item.path === "/api/v1/payouts");
    assert.equal(request?.body.amount, 9000);
    assert.equal(cyzora.payouts.size, 1);
    const [stored] = await q(
      "SELECT amount, payout_fee_amount, provider_fee_amount, provider_fee_status, provider_fee_shortfall_amount, provider_payout_amount, provider_payout_amount_status, status FROM hotel_payouts WHERE id=$1",
      [payout.id]
    );
    assert.deepEqual(
      {
        hotelAmount: Number(stored.amount),
        commission: Number(stored.payout_fee_amount),
        providerFee: Number(stored.provider_fee_amount),
        feeStatus: stored.provider_fee_status,
        shortfall: Number(stored.provider_fee_shortfall_amount),
        providerAmount: Number(stored.provider_payout_amount),
        providerAmountStatus: stored.provider_payout_amount_status,
        status: stored.status,
      },
      {
        hotelAmount: 90,
        commission: 10,
        providerFee: 21.37,
        feeStatus: "confirmed",
        shortfall: 11.37,
        providerAmount: 90,
        providerAmountStatus: "confirmed",
        status: "processing",
      }
    );
  });

  test("a missing fee stays unknown until a signed paid webhook confirms it; duplicate webhooks are idempotent", async () => {
    cyzora.reset();
    cyzora.nextPayoutMode = "omit_fee";
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await earnSplit(student.id, hotelId, 100);

    const started = await http_(api.base, "/api/admin/payouts/trigger", {
      method: "POST",
      token: admin.token,
      body: { hotelId },
    });
    const payout = started.data.payout;
    let [stored] = await q("SELECT provider_fee_amount, provider_fee_status FROM hotel_payouts WHERE id=$1", [payout.id]);
    assert.equal(stored.provider_fee_amount, null);
    assert.equal(stored.provider_fee_status, "unknown");

    const providerPayoutId = [...cyzora.payouts.values()][0].id;
    const event = { event: "payout.paid", payout_id: providerPayoutId, amount: 9000, fee: 0, status: "paid", livemode: false };
    assert.equal((await sendCyzoraWebhook(event)).status, 200);
    assert.equal((await sendCyzoraWebhook(event)).status, 200);

    [stored] = await q(
      "SELECT amount, payout_fee_amount, provider_fee_amount, provider_fee_status, provider_fee_shortfall_amount, status FROM hotel_payouts WHERE id=$1",
      [payout.id]
    );
    assert.equal(Number(stored.amount), 90);
    assert.equal(Number(stored.payout_fee_amount), 10);
    assert.equal(Number(stored.provider_fee_amount), 0);
    assert.equal(stored.provider_fee_status, "confirmed");
    assert.equal(Number(stored.provider_fee_shortfall_amount), 0);
    assert.equal(stored.status, "successful");
    assert.equal((await payoutsOf(hotelId)).length, 1);
    assert.equal(cyzora.payouts.size, 1);
  });

  test("a signed payout.failed webhook preserves Cyzora's failure detail for the admin screen", async () => {
    cyzora.reset();
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await earnSplit(student.id, hotelId, 100);

    const started = await http_(api.base, "/api/admin/payouts/trigger", {
      method: "POST",
      token: admin.token,
      body: { hotelId },
    });
    const payout = started.data.payout;
    const providerPayoutId = [...cyzora.payouts.values()][0].id;
    const failureReason = "Paybill account is invalid";
    const webhook = await sendCyzoraWebhook({
      event: "payout.failed",
      payout_id: providerPayoutId,
      status: "failed",
      error: { message: failureReason },
      livemode: false,
    });

    assert.equal(webhook.status, 200);
    const [stored] = await q("SELECT status, failure_reason FROM hotel_payouts WHERE id=$1", [payout.id]);
    assert.equal(stored.status, "failed");
    assert.equal(stored.failure_reason, failureReason);
  });

  test("a provider amount mismatch stays unresolved instead of being marked successful", async () => {
    cyzora.reset();
    cyzora.nextPayoutMode = "mismatch_amount";
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await earnSplit(student.id, hotelId, 100);

    const started = await http_(api.base, "/api/admin/payouts/trigger", {
      method: "POST",
      token: admin.token,
      body: { hotelId },
    });
    const payout = started.data.payout;
    assert.equal(payout.status, "unknown");
    const providerPayoutId = [...cyzora.payouts.values()][0].id;
    await sendCyzoraWebhook({
      event: "payout.paid",
      payout_id: providerPayoutId,
      amount: 8900,
      fee: 2137,
      status: "paid",
      livemode: false,
    });
    const [stored] = await q("SELECT status, amount, provider_payout_amount, failure_reason FROM hotel_payouts WHERE id=$1", [payout.id]);
    assert.equal(stored.status, "unknown");
    assert.equal(Number(stored.amount), 90);
    assert.equal(Number(stored.provider_payout_amount), 89);
    assert.match(stored.failure_reason, /remains unresolved/i);
  });

  test("insufficient wallet funds are a confirmed failure, and only then can an admin retry", async () => {
    cyzora.reset();
    cyzora.nextPayoutError = { status: 400, error: "Insufficient wallet funds" };
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await earnSplit(student.id, hotelId, 100);

    const failed = await http_(api.base, "/api/admin/payouts/trigger", {
      method: "POST",
      token: admin.token,
      body: { hotelId },
    });
    assert.equal(failed.data.payout.status, "failed");
    assert.equal(await unpaid(hotelId), 90);

    const retry = await http_(api.base, `/api/admin/payouts/${failed.data.payout.id}/retry`, {
      method: "POST",
      token: admin.token,
    });
    assert.equal(retry.status, 201, JSON.stringify(retry.data));
    assert.equal(retry.data.payout.status, "processing");
    assert.equal(Number(retry.data.payout.amount), 90);
    assert.equal(cyzora.payouts.size, 1);
    assert.equal(cyzora.count("POST", "/api/v1/payouts"), 2);
  });

  test("a 5xx outcome without a stored provider ID stays unknown and is never automatically re-submitted", async () => {
    cyzora.reset();
    cyzora.nextPayoutMode = "error_after_create";
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await earnSplit(student.id, hotelId, 100);

    const started = await http_(api.base, "/api/admin/payouts/trigger", {
      method: "POST",
      token: admin.token,
      body: { hotelId },
    });
    const payout = started.data.payout;
    assert.equal(payout.status, "unknown");
    assert.equal(cyzora.payouts.size, 1);
    await q("UPDATE hotel_payouts SET submitted_at = now() - interval '6 minutes' WHERE id=$1", [payout.id]);

    const reconciled = await m.payout.verifyPayout(payout.id);
    assert.equal(reconciled.status, "unknown");
    assert.equal(cyzora.payouts.size, 1);
    assert.equal(cyzora.count("POST", "/api/v1/payouts"), 1);
    assert.equal(cyzora.payoutReferences.length, 1);
    assert.ok(cyzora.payoutReferences[0]);
    assert.match(reconciled.failure_reason, /lookup by mealvest's idempotency-key\/reference/i);
  });

  test("read-only reconciliation resolves paid by provider ID, is repeat-safe, and does not resubmit", async () => {
    cyzora.reset();
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await earnSplit(student.id, hotelId, 100);
    const payout = await m.payout.triggerPayout(hotelId, admin.id);
    const reference = [...cyzora.payouts.keys()][0];
    cyzora.payouts.get(reference)!.status = "paid";

    const [first, second] = await Promise.all([m.payout.verifyPayout(payout.id), m.payout.verifyPayout(payout.id)]);
    assert.equal(first.status, "successful");
    assert.equal(second.status, "successful");
    assert.equal(cyzora.count("GET", `/api/v1/payouts/${cyzora.payouts.get(reference)!.id}`), 2);
    assert.equal(cyzora.count("POST", "/api/v1/payouts"), 1);
  });

  test("provider lookup failure preserves the in-flight payout for a later safe lookup", async () => {
    cyzora.reset();
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await earnSplit(student.id, hotelId, 100);
    const payout = await m.payout.triggerPayout(hotelId, admin.id);
    cyzora.nextPayoutLookupError = { status: 503, error: "lookup temporarily unavailable" };

    await assert.rejects(m.payout.verifyPayout(payout.id));
    const afterFailure = await m.model.getPayoutById(payout.id);
    assert.equal(afterFailure.status, "processing");
    assert.match(afterFailure.failure_reason, /lookup failed/i);
    assert.equal(cyzora.count("POST", "/api/v1/payouts"), 1);
  });

  test("an unknown provider status with a stored ID resolves through GET without a new transfer", async () => {
    cyzora.reset();
    cyzora.nextPayoutMode = "unknown_status";
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await earnSplit(student.id, hotelId, 100);
    const payout = await m.payout.triggerPayout(hotelId, admin.id);
    assert.equal(payout.status, "unknown");
    assert.ok(payout.transfer_code);
    cyzora.payouts.get([...cyzora.payouts.keys()][0])!.status = "paid";

    assert.equal((await m.payout.verifyPayout(payout.id)).status, "successful");
    assert.equal(cyzora.count("POST", "/api/v1/payouts"), 1);
    assert.equal(cyzora.count("GET", `/api/v1/payouts/${payout.transfer_code}`), 1);
  });

  test("a Cyzora destination 503 is surfaced, preserves entitlement, and blocks automatic resubmission", async () => {
    cyzora.reset();
    setPayoutProvider("cyzora");
    const admin = await makeUser("mealvest_admin");
    const student = await makeUser();
    const hotelId = await makeHotel();
    await earnSplit(student.id, hotelId, 100);
    cyzora.nextPayoutError = {
      status: 503,
      error: "Payouts to till, paybill and bank destinations are paused for now. Kindly use B2C.",
    };

    const failed = await m.payout.triggerPayout(hotelId, admin.id);
    assert.equal(failed.status, "failed");
    assert.equal(failed.failure_code, "CYZORA_DESTINATION_TEMPORARILY_UNAVAILABLE");
    assert.equal((await m.model.getUnpaidBalance(hotelId)).total, "90.00");
    assert.equal(await m.model.autoPayoutBlockReason(hotelId, 3, 60), "destination_unavailable");
    assert.equal((await m.payout.evaluateScheduledPayout(hotelId)).action, "skipped");
    assert.equal(cyzora.count("POST", "/api/v1/payouts"), 1);
    await assert.rejects(m.payout.triggerPayout(hotelId, admin.id), (error: any) => error.code === "PAYOUT_DESTINATION_TEMPORARILY_UNAVAILABLE");

    const retried = await m.payout.retryFailedPayout(failed.id, admin.id);
    assert.equal(retried.status, "processing");
    assert.equal(cyzora.count("POST", "/api/v1/payouts"), 2);
  });
});
