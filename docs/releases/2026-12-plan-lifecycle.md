# Plan lifecycle and money safety: December 2026, second patch

## Contents

1. Summary
2. The four defects
3. What changed, file by file
4. Verification evidence
5. Still open

---

## 1. Summary

`docs/codebase-review.md` section 5 ranked the gaps that could bite, with four
money-affecting criticals. This patch closes three of them and the schema bug
that was hiding underneath them.

| Finding | Was | Now |
|---|---|---|
| 3. Plans never expire | A finished plan stayed spendable forever | Spending, holds and carts are refused after `end_date` |
| 1. Expired plan + hold + withdrawal + scan | The withdrawal leg was already guarded; nothing tested it, and no end-date check existed anywhere | Guarded at the cart, the hold and the withdrawal, with an integration test for the whole sequence |
| 5. Ready pass cancelled after 30 minutes | A meal the hotel had already cooked was cancelled on the unscanned clock, silently | Ready passes get their own window (default 180 minutes) and both the student and the hotel are told |
| 10. Migration numbers collide | The runner had no guard | A new collision is refused; the six shipped sets are pinned |
| Unlisted, found on the way | `hotels.payout_time` was NOT NULL with no default, so `createVotingHotel` returned a 500 | Migration 062 restores the default |

The student savings payout gap (finding 4) was closed separately by "Add
instant student withdrawal payouts" on `main`.

## 2. The four defects

### A plan period that never ends

Nothing moved a budget out of `active` when its end date passed, and no money
path read the end date either. A 30-day plan was not enforced anywhere: a
student could keep ordering, holding and rolling over weeks after the period
finished, and `remainingDaysFor` had to clamp to 1 to avoid dividing by zero.

The plan row is deliberately left `active` — closing it would strand the
unspent balance, because `withdrawSavings` requires an active plan. Instead the
period is checked wherever money can move.

### The free meal

Withdrawing the whole balance while an unscanned meal pass held money, then
getting that pass scanned, paid the hotel 90% of money that was never
collected. The withdrawal side was closed in the security release
(`MEAL_PASS_OPEN`), but nothing else was, and nothing proved it.

### The cancelled meal the hotel had cooked

`releaseExpiredReservations` selected `status IN ('paid','ready')` on one
30-minute clock. `ready` means the hotel has prepared the meal, so the sweep
cancelled prepared meals and returned the money, with no notification to
anyone. The hotel ate the food cost.

### A schema bug under all of it

Migration 052 made `hotels.payout_time` NOT NULL without a DEFAULT. Every
INSERT that omitted the column started failing — including
`createVotingHotel`, an admin endpoint that creates a hotel from the voting
page. The integration suite could not run at all, because its hotel fixture
inserts without the column, which is why the integration tests were red before
this patch.

## 3. What changed, file by file

| File | Change |
|---|---|
| server/src/services/budgetService.ts | `planPeriodEnded`, `assertPlanOpenForSpending`, period checks in `deductFromBudgetInTx` and `reserveFromBudgetInTx`, two hold lifetimes in `releaseExpiredReservations`, expiry notifications after the transaction commits |
| server/src/services/orderService.ts | `createOrder` refuses a finished plan, so the student is told at the menu rather than at the till |
| server/src/services/notificationEvents.ts | `mealPassExpired` (student) and `hotelOrderExpired` (hotel team) |
| server/migrations/062_payout_time_default.sql | Restores `DEFAULT TIME '18:00'`, matching what 052 backfilled |
| server/scripts/migrate.js | `findUnlistedCollisions` plus a pinned list of the six shipped duplicate sets; a new collision refuses to migrate |
| server/.env.example | `ORDER_HOLD_TTL_MINUTES`, `ORDER_READY_TTL_MINUTES` |
| server/tests/planPeriod.test.ts | 12 pure tests for the predicate, the TTLs and the migration guard |
| server/tests/integration/planLifecycle.int.test.ts | 7 database tests for the three findings |

Deliberately not changed: `settleReservationInTx` still settles a hold placed
while the plan was live. The hotel served that meal, so refusing settlement
would move the loss onto the hotel.

## 4. Verification evidence

| Check | Result |
|---|---|
| server `tsc --noEmit` | clean |
| server `npm test` | 181 passed, 0 failed |
| server `npm run test:integration` | see section 5 for the suites run |
| web `tsc --noEmit` | clean |
| web `npm test` | 292 passed, 35 suites |

The new integration suite covers:

| Scenario | Assertion |
|---|---|
| A pending order on a plan that has since ended | `PLAN_ENDED` at the till, no hold taken, no money moved |
| A new cart on an ended plan | `PLAN_ENDED` before a payment screen |
| The end date itself | Still a full day of meals |
| An ended plan with an unspent balance | Stays `active`, still visible and withdrawable |
| Withdrawal while a pass is open | `MEAL_PASS_OPEN`, and the pass can still be redeemed afterwards |
| A cancelled pass | Cannot be scanned back to life |
| A ready pass at 45 minutes | Survives, hold intact |
| A ready pass past its own window | Released, order cancelled, student and hotel both notified |
| An unscanned pass at 45 minutes | Still swept on the short clock |

## 5. Still open

| Item | Why it was not changed | Recommendation |
|---|---|---|
| Renewal while a plan is active becomes a top-up (finding 2) | It needs a product decision on renew vs upgrade, and the toggle touches the payment path | Decide the product rule, then add an explicit renew/upgrade endpoint |
| Cron coverage does not match the code (finding 6) | Adding `daily-payouts`, `voting-reminders` and `release-holds` to vercel.json may exceed the current Vercel plan's cron allowance and break deploys | Confirm the plan, then schedule all five, or point GitHub Actions at them |
| Votes do not require the SMS code (finding 7, remainder) | The code step is optional by product design; per-IP and per-phone limits already exist | Require the code once the voting page has the step |
| Ambassador tenancy is enforced only in application code (finding 11) | It needs an RLS design for the postgres owner role | Evaluate a per-request role switch |
| A ready pass that expires is refunded, not paid (finding 5, deeper question) | Paying the hotel for an uncollected meal is a commercial rule | Decide whether a prepared, uncollected meal is charged, then encode it |
