import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  PAYOUT_FEE_PERCENT,
  payoutFeeSql,
  splitOrderAmount,
  splitOrderAmountAtRate,
  isPayoutMode,
  allocateProviderFee,
} from "../src/lib/hotelCommission";
import { payoutConfigSchema, formatPayoutTime } from "../src/schemas/payoutModeSchema";
import { registerHotelSchema } from "../src/schemas/authSchemas";
import { businessDate, businessTimeOfDay } from "../src/lib/businessTime";
import { runDailyPayouts, DailyPayoutDeps } from "../src/services/dailyPayoutService";
import { env } from "../src/config/env";
import { calculatePayoutAmounts } from "../src/lib/payoutAmounts";

/**
 * Pure-logic tests: no database, no network, no provider. The scheduler is
 * exercised through its injected dependencies (an in-memory fake of
 * hotel_daily_payout_runs + the evaluator), so these prove the
 * scheduler's decisions, not Postgres locking — that part needs the
 * database-backed tests in tests/integration/payoutModes.int.test.ts.
 */

describe("fixed hotel payout fee", () => {
  test("the fee is fixed at 10% and has one SQL representation", () => {
    assert.equal(PAYOUT_FEE_PERCENT, 10);
    assert.equal(payoutFeeSql(), "10");
  });

  describe("Cyzora fractional payout carry", () => {
    test("combines fractional entitlements, sends whole shillings, and carries the exact remainder", () => {
      const first = calculatePayoutAmounts("300.18", "0.00", "cyzora");
      assert.deepEqual(first, { amountKes: "300.00", carryInKes: "0.00", carryOutKes: "0.18" });

      const next = calculatePayoutAmounts("125.72", first.carryOutKes, "cyzora");
      assert.deepEqual(next, { amountKes: "125.00", carryInKes: "0.18", carryOutKes: "0.90" });
    });

    test("enforces the KES 30 provider floor after whole-shilling conversion", () => {
      const belowMinimum = calculatePayoutAmounts("29.99", "0.00", "cyzora");
      assert.equal(belowMinimum.amountKes, "29.00");
      assert.ok(Number(belowMinimum.amountKes) < 30);

      const reachesMinimum = calculatePayoutAmounts("30.01", "0.00", "cyzora");
      assert.equal(reachesMinimum.amountKes, "30.00");
      assert.equal(reachesMinimum.carryOutKes, "0.01");
    });

    test("Paystack keeps cent-precise amounts and consumes any prior carry", () => {
      assert.deepEqual(calculatePayoutAmounts("125.72", "0.18", "paystack"), {
        amountKes: "125.90",
        carryInKes: "0.18",
        carryOutKes: "0.00",
      });
    });
  });

  test("the admin-configured fee is applied to new orders with integer-cent rounding", () => {
    assert.deepEqual(splitOrderAmountAtRate(100, 12.5), { payoutFeeAmount: 12.5, hotelAmount: 87.5 });
    assert.deepEqual(splitOrderAmountAtRate(33.33, 7.5), { payoutFeeAmount: 2.5, hotelAmount: 30.83 });
  });

  test("the default fee is applied once with integer-cent rounding", () => {
    assert.deepEqual(splitOrderAmount(100), { payoutFeeAmount: 10, hotelAmount: 90 });
    const r = splitOrderAmount(33.33);
    assert.deepEqual(r, { payoutFeeAmount: 3.33, hotelAmount: 30 });
    assert.equal(Math.round((r.payoutFeeAmount + r.hotelAmount) * 100) / 100, 33.33);
  });

  test("provider fees are charged against Mealvest's 10% only and never against the hotel's 90%", () => {
    assert.deepEqual(allocateProviderFee(300, 5, 30), {
      grossAmount: 300,
      payoutFeeAmount: 30,
      hotelAmount: 270,
      providerFeeAmount: 5,
      mealvestNetAmount: 25,
      providerFeeShortfallAmount: 0,
      hotelReceives: 270,
    });
  });

  test("negative Mealvest net and shortfall are recorded without reducing the hotel share", () => {
    assert.deepEqual(allocateProviderFee(100, 0, 10), {
      grossAmount: 100,
      payoutFeeAmount: 10,
      hotelAmount: 90,
      providerFeeAmount: 0,
      mealvestNetAmount: 10,
      providerFeeShortfallAmount: 0,
      hotelReceives: 90,
    });
    assert.deepEqual(allocateProviderFee(100, 10, 10), {
      grossAmount: 100,
      payoutFeeAmount: 10,
      hotelAmount: 90,
      providerFeeAmount: 10,
      mealvestNetAmount: 0,
      providerFeeShortfallAmount: 0,
      hotelReceives: 90,
    });
    assert.deepEqual(allocateProviderFee(100, 21.37, 10), {
      grossAmount: 100,
      payoutFeeAmount: 10,
      hotelAmount: 90,
      providerFeeAmount: 21.37,
      mealvestNetAmount: -11.37,
      providerFeeShortfallAmount: 11.37,
      hotelReceives: 90,
    });
  });

  test("unknown actual fees stay unknown instead of being treated as zero", () => {
    const allocation = allocateProviderFee(100, null, 10);
    assert.equal(allocation.hotelReceives, 90);
    assert.equal(allocation.providerFeeAmount, null);
    assert.equal(allocation.mealvestNetAmount, null);
    assert.equal(allocation.providerFeeShortfallAmount, null);
  });

  test("only daily payout mode is supported", () => {
    assert.equal(isPayoutMode("instant"), false);
    assert.equal(isPayoutMode("daily"), true);
    assert.equal(isPayoutMode("weekly"), false);
  });
});

describe("payout configuration validation", () => {
  test("daily requires a valid HH:MM time", () => {
    assert.deepEqual(payoutConfigSchema.parse({ mode: "daily", payoutTime: "21:00" }), { mode: "daily", payoutTime: "21:00" });
    for (const bad of [undefined, null, "", "9pm", "24:00", "21:60", "21:00:00", "7:5"]) {
      assert.equal(payoutConfigSchema.safeParse({ mode: "daily", payoutTime: bad }).success, false, String(bad));
    }
  });
  test("invalid modes are rejected", () => {
    assert.equal(payoutConfigSchema.safeParse({ mode: "instant", payoutTime: "09:00" }).success, false);
    assert.equal(payoutConfigSchema.safeParse({ mode: "weekly", payoutTime: "09:00" }).success, false);
    assert.equal(payoutConfigSchema.safeParse({ mode: "" }).success, false);
    assert.equal(payoutConfigSchema.safeParse({}).success, false);
  });
  test("a commission value can never be supplied through the payout config", () => {
    assert.equal(payoutConfigSchema.safeParse({ mode: "daily", payoutTime: "09:00", commissionPercent: 0 }).success, false);
  });
  test("formatPayoutTime trims pg's HH:MM:SS", () => {
    assert.equal(formatPayoutTime("21:00:00"), "21:00");
    assert.equal(formatPayoutTime(null), null);
  });

  const base = {
    email: "owner@example.com",
    phoneNumber: "0712345678",
    password: "Password123!",
    pin: "1234",
    hotelName: "Test Hotel",
    businessType: "hotel",
    contactFullName: "Owner Name",
    settlement: { method: "send_money", phoneNumber: "0712345678", accountHolderName: "Owner Name" },
  };
  test("registration: payout is optional (older clients) and validated when present", () => {
    const old = registerHotelSchema.safeParse(base);
    assert.equal(old.success, true, JSON.stringify((old as any).error?.errors));
    assert.equal((old as any).data.payout, undefined);
    assert.equal(registerHotelSchema.safeParse({ ...base, payout: { mode: "daily", payoutTime: "21:00" } }).success, true);
    assert.equal(registerHotelSchema.safeParse({ ...base, payout: { mode: "daily" } }).success, false);
    assert.equal(registerHotelSchema.safeParse({ ...base, payout: { mode: "instant", payoutTime: "09:00" } }).success, false);
  });
});

describe("business time", () => {
  test("Africa/Nairobi is UTC+3: 18:00Z is 21:00 the same day, 21:30Z is 00:30 next day", () => {
    assert.equal(businessTimeOfDay(new Date("2026-10-24T18:00:00Z"), "Africa/Nairobi"), "21:00");
    assert.equal(businessDate(new Date("2026-10-24T18:00:00Z"), "Africa/Nairobi"), "2026-10-24");
    assert.equal(businessTimeOfDay(new Date("2026-10-24T21:30:00Z"), "Africa/Nairobi"), "00:30");
    assert.equal(businessDate(new Date("2026-10-24T21:30:00Z"), "Africa/Nairobi"), "2026-10-25");
  });
});

// ---------------------------------------------------------------------------
// Scheduler decisions with in-memory fakes
// ---------------------------------------------------------------------------
type Hotel = { id: string; time: string; mode: "daily"; balance: number };
type Run = { id: string; status: string; attempts: number; updatedAt: number; claimedUntil: number | null };

function makeWorld(hotels: Hotel[], opts: { evaluate?: (h: Hotel) => Promise<any> } = {}) {
  const runs = new Map<string, Run>();
  const payouts: { hotelId: string; amount: number }[] = [];
  const evaluated: string[] = [];
  let clock = Date.parse("2026-10-24T18:00:00Z"); // 21:00 Nairobi
  const key = (h: string, d: string) => `${h}|${d}`;

  const deps: DailyPayoutDeps = {
    listDue: async (date, time) =>
      hotels
        .filter((h) => h.mode === "daily" && h.time <= time)
        .filter((h) => {
          const r = runs.get(key(h.id, date));
          return !r || ["claimed", "skipped", "error"].includes(r.status);
        })
        .map((h) => ({ hotel_id: h.id, payout_time: h.time + ":00" })),
    claimRun: async (hotelId, date, _t, o) => {
      const k = key(hotelId, date);
      const r = runs.get(k);
      if (!r) {
        runs.set(k, { id: k, status: "claimed", attempts: 1, updatedAt: clock, claimedUntil: clock + o.leaseMinutes * 60000 });
        return { id: k, hotel_id: hotelId, run_date: date, attempts: 1 };
      }
      const ok =
        r.attempts < o.maxAttempts &&
        ((r.status === "claimed" && r.claimedUntil! < clock) || (["skipped", "error"].includes(r.status) && r.updatedAt < clock - o.retryAfterMinutes * 60000));
      if (!ok) return null;
      r.status = "claimed";
      r.attempts++;
      r.claimedUntil = clock + o.leaseMinutes * 60000;
      return { id: k, hotel_id: hotelId, run_date: date, attempts: r.attempts };
    },
    finishRun: async (id, status) => {
      const r = [...runs.values()].find((x) => x.id === id)!;
      r.status = status;
      r.updatedAt = clock;
      r.claimedUntil = null;
    },
    evaluate:
      opts.evaluate
        ? async (hotelId) => opts.evaluate!(hotels.find((h) => h.id === hotelId)!)
        : async (hotelId) => {
            const h = hotels.find((x) => x.id === hotelId)!;
            evaluated.push(hotelId);
            if (h.balance < 40) return { action: "below_threshold", balance: h.balance.toFixed(2), threshold: 40 };
            payouts.push({ hotelId, amount: h.balance });
            const amount = h.balance;
            h.balance = 0; // reserved
            return { action: "initiated", payout: { id: "p-" + hotelId, status: "processing", amount: String(amount) } };
          },
  };
  return { deps, runs, payouts, evaluated, advance: (ms: number) => (clock += ms), now: () => new Date(clock) };
}

describe("daily payout scheduler", () => {
  const enable = () => {
    (env as any).autoPayoutsEnabled = true;
  };

  test("does nothing and records nothing when automated payouts are disabled", async () => {
    (env as any).autoPayoutsEnabled = false;
    const w = makeWorld([{ id: "A", time: "21:00", mode: "daily", balance: 115 }]);
    const s = await runDailyPayouts({ now: w.now(), deps: w.deps });
    assert.equal(s.enabled, false);
    assert.equal(w.payouts.length, 0);
    assert.equal(w.runs.size, 0);
  });

  test("before the configured time nothing is due; at the time ONE payout carries the whole balance", async () => {
    enable();
    const w = makeWorld([{ id: "A", time: "21:00", mode: "daily", balance: 115 }]);
    const early = await runDailyPayouts({ now: new Date("2026-10-24T17:59:00Z"), deps: w.deps }); // 20:59
    assert.equal(early.due, 0);
    assert.equal(w.payouts.length, 0);
    const at = await runDailyPayouts({ now: w.now(), deps: w.deps }); // 21:00
    assert.equal(at.initiated, 1);
    assert.deepEqual(w.payouts, [{ hotelId: "A", amount: 115 }]);
  });

  test("running the job twice (or concurrently) does not pay twice", async () => {
    enable();
    const w = makeWorld([{ id: "A", time: "21:00", mode: "daily", balance: 115 }]);
    await runDailyPayouts({ now: w.now(), deps: w.deps });
    const again = await runDailyPayouts({ now: w.now(), deps: w.deps });
    assert.equal(again.due, 0);
    assert.equal(w.payouts.length, 1);

    const w2 = makeWorld([{ id: "B", time: "21:00", mode: "daily", balance: 90 }]);
    const [r1, r2] = await Promise.all([runDailyPayouts({ now: w2.now(), deps: w2.deps }), runDailyPayouts({ now: w2.now(), deps: w2.deps })]);
    assert.equal(r1.claimed + r2.claimed, 1);
    assert.equal(w2.payouts.length, 1);
  });

  test("below KSh 40 carries forward, stays daily, and is re-evaluated the NEXT day only", async () => {
    enable();
    const hotel: Hotel = { id: "A", time: "21:00", mode: "daily", balance: 35 };
    const w = makeWorld([hotel]);
    const day1 = await runDailyPayouts({ now: w.now(), deps: w.deps });
    assert.equal(day1.belowThreshold, 1);
    assert.equal(w.payouts.length, 0);
    assert.equal(hotel.mode, "daily");
    hotel.balance += 10; // reaches 45 later the same evening — must NOT pay instantly
    const sameDay = await runDailyPayouts({ now: w.now(), deps: w.deps });
    assert.equal(sameDay.due, 0);
    assert.equal(w.payouts.length, 0);
    const day2 = await runDailyPayouts({ now: new Date("2026-10-25T18:00:00Z"), deps: w.deps });
    assert.equal(day2.initiated, 1);
    assert.deepEqual(w.payouts, [{ hotelId: "A", amount: 45 }]);
  });

  test("hotels with different times are evaluated independently", async () => {
    enable();
    const w = makeWorld([
      { id: "early", time: "09:00", mode: "daily", balance: 60 },
      { id: "late", time: "23:30", mode: "daily", balance: 70 },
    ]);
    const s = await runDailyPayouts({ now: w.now(), deps: w.deps }); // 21:00
    assert.deepEqual(w.payouts, [{ hotelId: "early", amount: 60 }]);
    assert.equal(s.due, 1);
    const later = await runDailyPayouts({ now: new Date("2026-10-24T20:30:00Z"), deps: w.deps }); // 23:30
    assert.equal(later.initiated, 1);
    assert.deepEqual(w.payouts.map((p) => p.hotelId), ["early", "late"]);
  });

  test("one hotel throwing does not stop the others, and is retried (bounded) later", async () => {
    enable();
    let boom = true;
    const hotels: Hotel[] = [
      { id: "bad", time: "08:00", mode: "daily", balance: 80 },
      { id: "good", time: "09:00", mode: "daily", balance: 80 },
    ];
    const w = makeWorld(hotels, {
      evaluate: async (h) => {
        if (h.id === "bad" && boom) throw new Error("provider exploded");
        return { action: "initiated", payout: { id: "p-" + h.id, status: "processing", amount: "80" } };
      },
    });
    const s = await runDailyPayouts({ now: w.now(), deps: w.deps });
    assert.equal(s.errors, 1);
    assert.equal(s.initiated, 1);
    // immediately re-running does not hammer the failing hotel (retry spacing)
    const tooSoon = await runDailyPayouts({ now: w.now(), deps: w.deps });
    assert.equal(tooSoon.claimed, 0);
    boom = false;
    w.advance(16 * 60000);
    const retry = await runDailyPayouts({ now: w.now(), deps: w.deps });
    assert.equal(retry.initiated, 1);
  });

  test("a skipped hotel (e.g. unresolved payout) is retried, but never beyond the attempt cap", async () => {
    enable();
    const w = makeWorld([{ id: "A", time: "21:00", mode: "daily", balance: 80 }], {
      evaluate: async () => ({ action: "skipped", reason: "payout_unknown" }),
    });
    let attempts = 0;
    for (let i = 0; i < 10; i++) {
      const s = await runDailyPayouts({ now: w.now(), deps: w.deps });
      attempts += s.claimed;
      w.advance(16 * 60000);
    }
    assert.equal(attempts, 4);
    assert.equal(w.payouts.length, 0);
  });

  test("a crashed run's lease expires and the hotel is picked up again", async () => {
    enable();
    const w = makeWorld([{ id: "A", time: "21:00", mode: "daily", balance: 80 }]);
    // simulate a claim by a process that died before finishing
    await w.deps.claimRun("A", "2026-10-24", "21:00:00", { maxAttempts: 4, retryAfterMinutes: 15, leaseMinutes: 10 });
    const during = await runDailyPayouts({ now: w.now(), deps: w.deps });
    assert.equal(during.claimed, 0);
    w.advance(11 * 60000);
    const after = await runDailyPayouts({ now: w.now(), deps: w.deps });
    assert.equal(after.initiated, 1);
  });

  test("a mode change between listing and evaluation is settled without paying", async () => {
    enable();
    const w = makeWorld([{ id: "A", time: "21:00", mode: "daily", balance: 80 }], {
      evaluate: async () => ({ action: "skipped", reason: "not_daily_mode" }),
    });
    const s = await runDailyPayouts({ now: w.now(), deps: w.deps });
    assert.equal(s.nothing, 1);
    assert.equal(w.payouts.length, 0);
    const again = await runDailyPayouts({ now: w.now(), deps: w.deps });
    assert.equal(again.due, 0);
  });
});
