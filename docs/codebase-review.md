# MEALVEST codebase review: architecture, money model and risks



## Contents

1. What MealVest is
2. Stack and layout
3. The money model as coded
4. The main journeys
5. Gaps that can bite, ranked
6. What this review did not cover

---

## 1. What MealVest is

A campus meal subscription and digital food wallet for Kenyan universities,
delivered as a single Vercel project: a React PWA in web/ and an Express plus
TypeScript API in server/, wrapped in one serverless function at api/index.ts
and backed by Supabase Postgres through plain pg.

A student funds a plan once, paying by M-Pesa through Cyzora or by card through
Paystack, then draws one meal at a time from a fixed daily allowance, carrying
unused money forward automatically. The hotel is paid only when it scans the
student's QR meal pass. Money left at the end of the plan is withdrawable as
savings, less a 10 percent platform fee, and MealVest keeps a fixed 10 percent
commission on each redeemed meal.

There are seven roles. Student, hotel_staff, hotel_owner and mealvest_admin are
the product roles. The university ambassador and team_member operations layer
came in migration 058, and the support_agent support desk role in migration
061. docs/roles-and-access.md is the current reference.

## 2. Stack and layout

| Layer | What is actually there |
|---|---|
| Frontend | web/, React 19 with react-router 7, built by CRA into web/build. There is no Expo or native app any more |
| API | server/src, Express 4 with zod schemas, JWT access tokens plus hashed refresh tokens in the database, Redis-backed rate limiters, helmet and CORS, and deny-all Row Level Security in Postgres |
| Database | 65 SQL migrations, plain pg, no ORM. The schema_migrations runner is idempotent |
| Money in | Paystack hosted checkout and Cyzora STK push and hosted checkout, with signed webhooks and provider-verified activation |
| Money out | Hotel payouts through Paystack transfers or Cyzora payouts, with a daily scheduler, an admin trigger and reconciliation |
| Notifications | In-app notification rows and deliveries, FCM web push, Africa's Talking SMS and Resend email |

### Web surfaces

The student area in web/src/pages/student holds 14 screens: hotel list, menu,
budget onboarding, meal pass with the QR code, orders, boost, payments, savings
withdrawal, statements and notifications.

The hotel side, in web/src/pages/hotelOwner and web/src/pages/hotelStaff, covers
menu management, staff, orders, the QR scanner, earnings and payouts, and
security.

The admin area in web/src/pages/admin covers overview, analytics, hotels,
default menu, students, orders, payments, payouts, notifications and security.

The ambassador area in web/src/pages/ambassador holds 13 screens: overview,
analytics, acquisition, marketing, hotels and leads, hotel performance, customer
care, team, campaigns, tasks, reports, announcements and settings.

Public screens live in web/src/pages/public, alongside terms, reset-password,
verify-email, install and demo.

## 3. The money model as coded

The definitions live in server/src/services/budgetService.ts and
server/src/lib/hotelCommission.ts. All arithmetic is in integer cents.

A plan sets a daily allowance once, by dividing the funded total by the number
of days and rounding down; that figure is fixed for the life of the plan. Money
banked from earlier days is carried forward and only changes at a day boundary.
Reserved money is what paid but unscanned passes are holding. What a student can
spend today is the daily allowance plus carried money, minus what is already
spent today and minus reservations, and it never exceeds the remaining balance
less reservations. The free plan balance is the remaining amount less
reservations.

On a scan, the remaining amount drops by the meal price, the spent total rises
and the reservation is released. When a pass is cancelled, left behind or times
out, the reservation is released and nothing is spent. A boost adds to the
total and to the remaining amount, and raises the daily allowance by the boost
divided by the days left. On redemption the split is 10 percent to MealVest and
90 percent to the hotel, frozen onto the order row. A savings withdrawal, which
is only allowed after the end date, charges the 10 percent fee and pays the
student the rest.

Two database rules back this up. budgets has a partial unique index that allows
one active budget per user, and a trigger that only lets a budget be created
from a successful budget_topup transaction. Wallet money is never set by the
client.

## 4. The main journeys

### Funding a plan

Registration by email and password or by Google leads to email and phone
verification and a four-digit PIN. The student then browses hotels, picks a plan
from the catalogue and accepts the terms. Creating the payment initialises
Paystack or Cyzora, the client polls /verify and the provider webhook arrives
signed, and activation flips the status, inserts the budget and links the
payment inside one database transaction. The dashboard then shows the available
amount for today. The guard rails are a provider re-check of amount and
currency, an activated_at idempotency marker, one budget per user, and no
self-registration for admins.

### The daily meal order

Opening the app calls getActiveBudget, which applies the lazy daily rollover, so
there is no midnight job. The student picks a hotel and a menu item; the server
re-prices from menu_items, so the client never sets a price. Paying from the
budget reserves the money and mints a signed QR pass with the order marked paid.
The hotel scans the pass, and redeemOrderByQr checks ownership, that the hotel is
active and that the order is paid, unexpired and not already redeemed. It then
marks the order redeemed, freezes the 10 percent commission and settles the
hold. Leaving a pass without scanning releases the hold, and a crashed session
is swept by releaseExpiredReservations after the 30 minute time to live.

The lock order is documented and consistent: order row first, then budget row,
which avoids deadlocks.

### Savings withdrawal

Once the end date has passed, the student requests a withdrawal and confirms it
with a step-up PIN or Google. The 10 percent fee and any hotel loyalty incentive
are computed and frozen, the budget closes as completed with nothing remaining,
and a withdrawal row is created as pending. An admin sends the money out over
M-Pesa or a bank transfer and marks it completed with a reference, or rejects it
and the amount is restored to the original plan, or the current active one,
exactly once.

### The hotel side

Signup runs a wizard that collects documents and payment details and puts the
hotel in pending_verification. An admin verifies, suspends or reactivates the
hotel and sets payout settings. The hotel then manages its menu, using the
default catalogue when it has none, manages staff, watches orders, marks them
ready and redeems passes with the QR scanner. Earnings flow into a daily payout
cron with a KES 40 threshold, per-day limits and a review queue, and uncertain
transfers are reconciled.

### Ambassador and university operations

Every request resolves a university scope, whether the caller is central admin,
an ambassador or a team member. On top of that sit marketing campaigns and their
performance, hotel leads and partnerships, customer-care tickets and messages,
team members with roles and permissions, tasks, reports that are generated and
then submitted to admin, announcements, and an admin comparison view.

### Public voting and notifications

A public visitor votes with a phone number and an optional one-time code, and
votes are upserted per phone as pending. Hotels become partners, admins activate
voters, and a 6pm cron sends SMS reminders. Notifications are written as a row
plus per-channel deliveries, with a dedupe key per user and day, then sent by
push, SMS or email.

## 5. Gaps that can bite, ranked

### Critical, money affecting

1. An expired plan with an outstanding hold, followed by a withdrawal, buys a
   free meal. withdrawSavings zeroes the remaining and reserved amounts and
   closes the plan, but redeemOrderByQr still completes the redemption when
   settleReservationInTx returns null because the budget is no longer active.
   Nothing checks the end date at order creation either. The sequence is an
   order on a lapsed plan, a hold, a full withdrawal, then a scan, and the hotel
   is owed 90 percent of money that was never collected. The relevant code is in
   withdrawSavings and settleReservationInTx in budgetService, and in
   redeemOrderByQr in orderService.

2. A second plan paid while a first is still active becomes a top-up rather than
   a new plan. activatePaymentIfNeeded credits the active budget and raises the
   daily allowance, so the new dates and plan never exist. Together with the
   one-active-budget index, renewal is only possible after withdrawing, which
   costs 10 percent. This needs an explicit renew or upgrade path, or a clear
   block at initialisation.

3. Plans never expire. No code moves a budget out of active when the end date
   passes, so spending, rollover and holds keep working, and the only exit is
   withdrawal. A 30 day plan is not enforced anywhere in the money path.

4. Student savings payouts are manual. The admin withdrawal endpoint records a
   reference that an admin typed, and there is no Paystack or Cyzora transfer
   for students, unlike hotels. Every withdrawal is an operations task, and a
   forgotten one leaves the money in limbo with the plan closed and the student
   unpaid.

5. A ready pass is cancelled after 30 minutes like an unscanned one.
   releaseExpiredReservations selects both paid and ready orders, so a meal the
   hotel has already prepared is cancelled and the money returned, with no
   notification to the hotel. The hotel eats the food cost. Excluding ready
   orders, or giving them a longer time to live, would fix it.

### High

6. Cron coverage does not match the code. vercel.json schedules only
   /api/cron/meal-reminders and /api/cron/reconcile. The daily payouts and the
   voting reminders are never scheduled, so automated hotel payouts and the 6pm
   voter SMS only run if the GitHub Actions setup in AUTOMATED_PAYOUTS.md is
   actually configured. Holds are swept by the daily reconcile rather than on
   the 15 minute cadence their time to live assumes.

7. The public voting endpoints are unauthenticated and unthrottled. The OTP
   endpoint inserts a row and sends a billable SMS for any phone number, with no
   rate limiter and no per-phone cap, and the cast endpoint accepts a vote
   without a code by design, because the code is optional. That is vote stuffing
   plus SMS cost abuse, while every other sensitive route in this codebase is
   rate limited and fails closed.

8. The daily allowance migration contradicts the approved rounding rule. The
   code rounds down, so allowance times days never exceeds the funded amount,
   while migration 057 uses rounding to two places, which can set an allowance
   slightly above the funded total. It also rewrites boosted plans as total over
   days, which is not what applyBoostInTx computes. The audit script in
   server/scripts exists precisely to detect that drift.

### Medium and hygiene

9. The README was stale and misleading for onboarding. It described a first
   phase, an Expo workspace in app/, an app/.env.example and migrations 001 to
   009, when there is no app directory, the frontend is web/, and there are 65
   migrations. DEPLOYMENT.md also claimed 27 applied migrations.

10. Migration numbers collide: 052 appears three times, and 053, 054, 055 and
    056 twice each. Lexical sorting happens to work today, but the next file
    with one of those prefixes can silently run in the wrong order, and the
    runner has no guard against collisions.

11. Ambassador tenancy is enforced only in application code. resolveUniversityScope
    is careful, but Row Level Security denies anon and authenticated while the
    backend connects as the owning postgres role, which bypasses it. A missed
    scope check in the large ambassadorService is therefore a cross-university
    data leak with no database backstop.

12. Order creation is not idempotent unless the client sends a key. The meal
    pass screen always does, but any other caller can create duplicate
    pending_payment rows that are never cleaned up. The unique idempotency index
    was global, so a guessed key from another user surfaced as a 403 rather than
    a validation error.

13. Two payment providers and two payout providers are live code paths, chosen
    by environment. Reconciliation handles uncertain outcomes, but any change
    here touches real money, and the environment guard that refuses live keys
    outside production is the main safety net.

14. Ambassador and notification breadth outruns test coverage. Tests concentrate
    on budget arithmetic, payments, security hardening, payouts, Row Level
    Security and routing, while the ambassador subsystem and the web screens are
    largely untested.

## 6. What this review did not cover

The test suites and integration tests were not run, since they need a live
database, and no production build was made. No flow was exercised against a
provider sandbox. The 1,975 lines of ambassadorService were not read line by
line; the scope helper and the endpoint wiring were reviewed, not every query.

The next sensible step is to pick one critical item above and write a failing
integration test for it before touching the code.
