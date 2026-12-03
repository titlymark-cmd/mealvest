import assert from "node:assert/strict";
import test from "node:test";
import { computeStudentWithdrawalSplit } from "../src/lib/studentWithdrawal";

test("student withdrawal applies the fixed 5% fee exactly once", () => {
  assert.deepEqual(computeStudentWithdrawalSplit(300_000), {
    grossCents: 300_000,
    feeCents: 15_000,
    netCents: 285_000,
  });
});

test("student withdrawal rounds the fee to cents and preserves the exact gross split", () => {
  const split = computeStudentWithdrawalSplit(1_001);
  assert.equal(split.feeCents, 50);
  assert.equal(split.netCents, 951);
  assert.equal(split.feeCents + split.netCents, split.grossCents);
});

test("student withdrawal rejects a zero or unsafe-cent amount", () => {
  assert.throws(() => computeStudentWithdrawalSplit(0));
  assert.throws(() => computeStudentWithdrawalSplit(Number.MAX_SAFE_INTEGER + 1));
});
