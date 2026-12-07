/**
 * Pure tests for the rules added after the codebase review: the plan-period
 * predicate (#3), the two hold lifetimes (#5) and the migration-number guard
 * (#10). No database needed — the SQL paths are covered by
 * tests/integration/planLifecycle.int.test.ts.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { planPeriodEnded, reservationSweepTtls } from "../src/services/budgetService";
import { findUnlistedCollisions, KNOWN_PREFIX_COLLISIONS } from "../scripts/migrate.js";
import { businessDate, addDays } from "../src/lib/businessTime";

const today = () => businessDate();

describe("planPeriodEnded (#3)", () => {
  test("yesterday is over, today and tomorrow are not", () => {
    assert.equal(planPeriodEnded({ end_date: addDays(today(), -1) }), true);
    assert.equal(planPeriodEnded({ end_date: today() }), false, "the end date is a full day of meals");
    assert.equal(planPeriodEnded({ end_date: addDays(today(), 1) }), false);
  });

  test("a long-finished plan is still over", () => {
    assert.equal(planPeriodEnded({ end_date: "2020-01-31" }), true);
  });

  test("accepts a Date and a timestamped string the way pg returns them", () => {
    assert.equal(planPeriodEnded({ end_date: new Date(`${addDays(today(), -2)}T00:00:00.000Z`) }), true);
    assert.equal(planPeriodEnded({ end_date: `${today()}T00:00:00.000Z` }), false);
  });

  test("a missing date never blocks a spend on its own", () => {
    assert.equal(planPeriodEnded({ end_date: null as unknown as string }), false);
  });
});

describe("reservationSweepTtls (#5)", () => {
  const clear = () => {
    delete process.env.ORDER_HOLD_TTL_MINUTES;
    delete process.env.ORDER_READY_TTL_MINUTES;
  };

  test("a prepared meal waits much longer than an unscanned one", () => {
    clear();
    const { paidTtlMinutes, readyTtlMinutes } = reservationSweepTtls();
    assert.equal(paidTtlMinutes, 30);
    assert.equal(readyTtlMinutes, 180);
    assert.ok(readyTtlMinutes > paidTtlMinutes, "a hotel that already cooked gets the longer window");
  });

  test("both windows are configurable", () => {
    clear();
    process.env.ORDER_HOLD_TTL_MINUTES = "15";
    process.env.ORDER_READY_TTL_MINUTES = "1440";
    const ttls = reservationSweepTtls();
    assert.equal(ttls.paidTtlMinutes, 15);
    assert.equal(ttls.readyTtlMinutes, 1440);
    clear();
  });

  test("garbage or non-positive values fall back to the defaults", () => {
    clear();
    process.env.ORDER_HOLD_TTL_MINUTES = "soon";
    process.env.ORDER_READY_TTL_MINUTES = "-5";
    const ttls = reservationSweepTtls();
    assert.equal(ttls.paidTtlMinutes, 30);
    assert.equal(ttls.readyTtlMinutes, 180);
    clear();
  });
});

describe("migration number guard (#10)", () => {
  const shipped = Object.entries(KNOWN_PREFIX_COLLISIONS).flatMap(([, files]) => files as string[]);

  test("the sets that already shipped are accepted everywhere, including a fresh database", () => {
    const files = [...shipped, "001_init.sql", "062_payout_time_default.sql"].sort();
    assert.deepEqual(findUnlistedCollisions(files), []);
  });

  test("a third file joined to a shipped prefix is refused", () => {
    const files = [...shipped, "052_hotel_voting_two.sql"].sort();
    const bad = findUnlistedCollisions(files);
    assert.equal(bad.length, 1);
    assert.equal(bad[0].prefix, "052");
  });

  test("a brand-new prefix used twice is refused", () => {
    const files = [...shipped, "070_new_thing.sql", "070_other_thing.sql"].sort();
    const bad = findUnlistedCollisions(files);
    assert.equal(bad.length, 1);
    assert.equal(bad[0].prefix, "070");
  });

  test("unique numbers are never reported", () => {
    assert.deepEqual(findUnlistedCollisions(["001_a.sql", "002_b.sql", "003_c.sql"]), []);
  });

  test("files without a number are ignored rather than crashing the runner", () => {
    assert.deepEqual(findUnlistedCollisions(["README.md", "seed.sql", "001_a.sql"]), []);
  });
});
