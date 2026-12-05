# MEALVEST — codebase read-through (summary + loops + risks)

_Read-only review of the repository as it stands (git: `first commit`). No code changed._
_Scope read: `README.md`, `TESTING.md`, `DEPLOYMENT.md`, `server/AUTOMATED_PAYOUTS.md`, `vercel.json`,
all 65 migrations, every service in `server/src/services`, key controllers/routes, and the web route map._

---

## 1. What MealVest is

A **campus meal-subscription / digital food wallet** for Kenyan universities, delivered as a
single Vercel project: a **React (CRA) PWA** in `web/` plus an **Express + TypeScript API** in `server/`
wrapped as one serverless function (`api/index.ts`), backed by **Supabase Postgres** over plain `pg`.

Students **fund a plan once** (M-Pesa via **Cyzora**, card via **Paystack**), then draw **one meal at a
time** from a **fixed daily allowance**, carrying unused money forward automatically. The hotel
only gets paid when it **scans the student's QR meal pass**. Unspent money at the end of the plan is
**withdrawable as "savings"** (10% platform fee). MealVest keeps a **fixed 10% commission** per
redeemed meal.

Four roles: `student`, `hotel_staff`, `hotel_owner`, `mealvest_admin` — plus a newer, separate
**university ambassador / team_member** operations layer (migration 058).

---

## 2. Stack and layout

| Layer | What's actually there |
|---|---|
| Frontend | `web/` — React 19 + react-router 7, CRA build to `web/build`. No Expo/native app any more. |
| API | `server/src` — Express 4, zod schemas, JWT access tokens + hashed DB refresh tokens, Redis-backed rate limiters, helmet/CORS, RLS deny-all in Postgres |
| DB | 65 SQL migrations, plain `pg`, no ORM. `schema_migrations` runner is idempotent. |
| Payments in | Paystack (hosted checkout) and Cyzora (STK push + hosted checkout), signed webhooks, provider-verified activation |
| Payments out | Hotel payouts: Paystack transfers / Cyzora payouts, daily scheduler + admin trigger + reconciliation |
| Notify | In-app notification rows + deliveries, web push (FCM v1), SMS (Africa's Talking), email (Resend) |

### Web surfaces (route files)
- `pages/student/*` — 14 screens: hotel list → menu → budget onboarding → meal pass (QR) → orders, boost, payments, savings withdrawal, statements, notifications.
- `pages/hotelOwner/*`, `pages/hotelStaff/*`, `pages/hotel/*` — menu management, staff, orders, QR scanner, earnings/payouts, security.
- `pages/admin/*` — overview, analytics, hotels, default menu, students, orders, payments, payouts, notifications, security.
- `pages/ambassador/*` — 13 screens: overview, analytics, acquisition, marketing, hotels/leads, hotel performance, customer care, team, campaigns, tasks, reports, announcements, settings.
- `pages/public/*`, `terms`, `reset-password`, `verify-email`, `install`, `demo`.

---

## 3. The money model (as coded, not as documented)

Definitions in `server/src/services/budgetService.ts` and `lib/hotelCommission.ts`; all arithmetic in integer cents.

```
daily_allowance  = floor(funded_total / number_of_days)        // FIXED for the plan life
carried_forward  = banked_amount                               // additive, only changes at a day boundary
reserved_amount  = money held by paid-but-unscanned meal passes

available today  = min( daily_allowance + carried - spent_today - reserved,
                        remaining_amount - reserved )
free plan balance = remaining_amount - reserved

On scan:  remaining_amount -= amount ; amount_spent += amount ; reserved -= amount
On leave/cancel/TTL: reserved -= amount (money returns, nothing spent)
On boost: total += amount ; remaining += amount ; daily_allowance += floor(boost / days_left)
Hotel split on redemption: mealvest 10%, hotel 90% (frozen on the order row)
Savings withdrawal (only after end_date): 10% platform fee, student gets 90%
```

`budgets` has a partial unique index — **one `active` budget per user** — and a trigger that only lets a
budget be created from a `success` `budget_topup` transaction. Wallet money is never client-set.

---

## 4. The main loops (journeys)

### Loop A — Onboarding / funding a plan
```
register (email+password or Google) → email/phone verification → 4-digit PIN set
  → browse hotels → pick plan (plans catalog) → accept terms
  → POST /payments/initialize (Paystack or Cyzora) → provider checkout/STK
  → /verify poll or signed webhook → activatePaymentIfNeeded()
      = status flip + budget insert + linkage, ONE DB transaction
  → dashboard shows available today
```
Guard rails: amount/currency re-checked against the provider, `activated_at` idempotency marker,
one-budget-per-user, no self-registration for admins.

### Loop B — Daily meal order (the core loop)
```
open app → getActiveBudget() applies lazy daily rollover (no midnight job)
  → hotel menu → create order (server re-prices from menu_items; client never sets price)
  → pay from budget = RESERVE (hold) + mint signed QR, order status 'paid'
  → student shows QR → hotel scans (verify then redeem)
  → redeemOrderByQr(): ownership + hotel active + paid + not expired + not redeemed
      → status 'redeemed' + 10% commission frozen + SETTLE the hold
  → notifications to student and hotel
leave the pass without scanning → cancelHeldOrder releases the hold
closed tab/crash → releaseExpiredReservations() sweeps holds past TTL (30 min)
```
Lock order is documented and consistent: **order row → budget row** (deadlock avoidance).

### Loop C — Savings withdrawal (end of plan)
```
end_date <= today → student requests withdrawal (step-up PIN/Google)
  → 10% fee + optional hotel loyalty incentive computed and frozen
  → budget closed ('completed', remaining 0) → withdrawal row 'pending'
  → ADMIN manually sends M-Pesa/bank out-of-band and marks it completed with a reference
  → or admin rejects → amount restored to the original (or current active) plan, exactly once
```

### Loop D — Hotel side
```
hotel signup wizard (documents, payment details) → 'pending_verification'
  → admin verifies/suspends/reactivates, sets payout settings
  → menu management (default catalogue available), staff management
  → orders list, mark 'ready', QR scanner redeem
  → earnings → daily payout cron (threshold KES 40, per-day limits, review queue)
  → reconciliation of unknown/processing transfers
```

### Loop E — Ambassador / university operations (separate subsystem)
```
university scope resolved per request (central admin vs ambassador vs team member)
  → marketing campaigns + performance → hotel leads → partnerships
  → customer-care tickets + messages → team members + roles/permissions
  → tasks → reports (generate → submit to admin) → announcements → admin comparison view
```

### Loop F — Public voting + notifications
```
public vote (phone OTP optional) → vote upsert per phone, pending
  → hotel partners → admin activates voters → 6pm SMS reminder cron
notifications: row + per-channel deliveries, dedupe key per user/day, push/SMS/email
```

---

## 5. Mishaps, gaps and loops-that-can-bite (ranked)

### Critical / money-affecting

1. **Expired plan + outstanding hold + withdrawal = free meal.**
   `withdrawSavings` zeroes `remaining_amount`/`reserved_amount` and closes the plan, but
   `redeemOrderByQr` still completes redemption when `settleReservationInTx` returns `null`
   (budget no longer active). Nothing checks `end_date` at order creation either.
   Sequence: order on a lapsed plan → hold → withdraw everything → hotel scans → hotel is owed 90%
   that was never collected. Files: `budgetService.ts` (`withdrawSavings`, `settleReservationInTx`),
   `orderService.ts` (`redeemOrderByQr`).

2. **A new plan paid while an old plan is still `active` becomes a BOOST, not a new plan.**
   `activatePaymentIfNeeded` credits the current active budget (raising `daily_allowance`), so the
   student's new dates/plan never exist. Combined with the one-active-budget index, **renewal is only
   possible after withdrawing** (which costs 10%). Needs an explicit "renew/upgrade" path or a hard
   block with a clear message at initialize time.

3. **Plans never expire.** No code transitions a budget out of `active` when `end_date` passes —
   spending, rollover and holds all keep working. The only exit is withdrawal. So "30-day plan" is
   not enforced anywhere in the money path.

4. **Student savings payouts are manual.** `PATCH /admin/withdrawals/:id` just records a reference an
   admin typed; there is no Paystack/Cyzora transfer for students (hotels have automated payouts).
   Every withdrawal is an operations task, and a forgotten one leaves money in limbo
   (plan already closed, student not paid).

5. **A `ready` meal pass is cancelled after 30 minutes like an unscanned one.**
   `releaseExpiredReservations` selects `status IN ('paid','ready')`, so a meal the hotel has already
   prepared is cancelled and the money returned, with **no notification to the hotel**. Food cost is
   eaten by the hotel. Consider excluding `ready`, or a longer TTL for ready passes.

### High

6. **Cron coverage doesn't match the code.** `vercel.json` schedules only `/api/cron/meal-reminders`
   and `/api/cron/reconcile`. `/api/cron/daily-payouts` and `/api/cron/voting-reminders` are
   **never scheduled**, so automated hotel payouts and 6pm voter SMS do not run unless GitHub Actions
   (per `AUTOMATED_PAYOUTS.md`) is actually configured. Holds only get swept by the daily reconcile,
   not on the 15-minute cadence the TTL assumes.

7. **Public voting endpoints are unauthenticated and unthrottled.**
   `POST /api/voting/otp` inserts a row and sends a billable SMS for any phone, with no rate limiter
   and no per-phone cap; `POST /api/voting/cast` accepts a vote **without an OTP** by design
   (`code` is optional). That is vote stuffing plus SMS-cost abuse — every other sensitive route in
   this codebase is fail-closed rate limited.

8. **`057_fix_daily_allowance.sql` contradicts the approved rounding rule.**
   Code uses `Math.floor` (so allowance × days ≤ funded amount); 057 uses `ROUND(..., 2)`, which can
   set an allowance slightly *above* the funded total (e.g. 1000/7 → 142.86 vs 142.85). It also rewrites
   boosted plans to `total_amount / number_of_days`, which is not what `applyBoostInTx` computes
   (`boost / days_left`). `scripts/auditBudgetAllowances.js` exists precisely to detect this drift.

### Medium / hygiene

9. **README is stale and misleads onboarding.** It describes "Day 1–2", an `app/` Expo workspace,
   `app/.env.example`, and migrations 001–009; in reality `app/` doesn't exist, the frontend is
   `web/` (React), and there are 65 migrations. `DEPLOYMENT.md` also says "27 migrations applied".

10. **Duplicate migration numbers**: `052` ×3, `053` ×2, `054` ×2, `055` ×2, `056` ×2. Lexical sort
    happens to work today, but the next `052_*` or `055_*` file can silently run in the wrong order,
    and the runner has no guard against collisions.

11. **Ambassador tenancy is app-level only.** `resolveUniversityScope` is careful, but RLS is deny-all
    for `anon`/`authenticated` while the backend connects as the owning `postgres` role (BYPASSRLS), so
    a missed scope check in the 1,975-line `ambassadorService.ts` is a cross-university data leak with
    no database backstop.

12. **Order creation is not idempotent unless the client sends a key.** `MealPassScreen` always does,
    but any other caller can create duplicate `pending_payment` rows that are never cleaned up. Also,
    the unique idempotency index is global, so a guessed key from another user surfaces as a 403
    rather than a validation error.

13. **Two payment providers + two payout providers are all live code paths** (`paystackProvider`,
    `cyzoraProvider`, `paystackTransferService`, `cyzoraPayoutService`) selected by env. Reconciliation
    handles uncertain outcomes, but any change here touches real money — the `.env` fail-fast guard
    (refuses `sk_live_` outside production) is the main safety net.

14. **Ambassador/notification breadth vs. test coverage.** Tests are concentrated on budget math,
    payments, security hardening, payouts, RLS and routing; the ambassador subsystem and the web
    screens are largely untested.

---

## 6. What I did not do

- Did not run `npm test` / integration suites (they need a live `DATABASE_URL`) or a production build.
- Did not exercise any flow against a provider (Paystack/Cyzora/Resend/AT/FCM sandboxes).
- Did not audit every one of the 1,975 lines of `ambassadorService.ts` line-by-line; the scope helper
  and endpoint wiring were reviewed, not each query.

_Next sensible step: pick one Critical item (1–3) and write a failing integration test for it before
touching the code._
