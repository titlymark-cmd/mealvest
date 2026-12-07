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
delivered as a single Vercel project and backed by Supabase Postgres.

| Piece | What it is |
|---|---|
| Frontend | React PWA in web/ |
| API | Express plus TypeScript in server/ |
| Entry point | One serverless function at api/index.ts |
| Database access | Supabase Postgres through plain pg |

What the product does, in one pass:

| Stage | What happens |
|---|---|
| Fund | A student pays once by M-Pesa (Cyzora) or card (Paystack) |
| Spend | They draw one meal at a time from a fixed daily allowance |
| Carry | Unused money carries forward automatically |
| Earn | The hotel is paid only when it scans the student's QR meal pass |
| Keep | Money left at the end of the plan is withdrawable as savings, less a 10 percent fee |

MealVest keeps a fixed 10 percent commission on each redeemed meal.

### The seven roles

| Role | Origin |
|---|---|
| student | Product role |
| hotel_staff | Product role |
| hotel_owner | Product role |
| mealvest_admin | Product role |
| university_ambassador | Operations layer, migration 058 |
| team_member | Operations layer, migration 058 |
| support_agent | Support desk, migration 061 |

`docs/roles-and-access.md` is the current reference.

## 2. Stack and layout

| Layer | What is actually there |
|---|---|
| Frontend | web/, React 19 with react-router 7, built by CRA into web/build. There is no Expo or native app any more |
| API | server/src, Express 4 with zod schemas, JWT access tokens plus hashed refresh tokens in the database, Redis-backed rate limiters, helmet and CORS, and deny-all Row Level Security in Postgres |
| Database | 70 SQL migrations, plain pg, no ORM. The schema_migrations runner is idempotent and refuses a duplicated number prefix |
| Money in | Paystack hosted checkout and Cyzora STK push and hosted checkout, with signed webhooks and provider-verified activation |
| Money out | Hotel payouts through Paystack transfers or Cyzora payouts, with a daily scheduler, an admin trigger and reconciliation. Student savings pay out through the same providers |
| Notifications | In-app notification rows and deliveries, FCM web push, Africa's Talking SMS and Resend email |

### Web surfaces

| Area | Location | Screens |
|---|---|---|
| Student | web/src/pages/student | 14: hotel list, menu, budget onboarding, meal pass with the QR code, orders, boost, payments, savings withdrawal, statements, notifications |
| Hotel | web/src/pages/hotelOwner and web/src/pages/hotelStaff | Menu management, staff, orders, the QR scanner, earnings and payouts, security |
| Admin | web/src/pages/admin | Overview, analytics, hotels, default menu, students, orders, payments, payouts, notifications, security, support team |
| Ambassador | web/src/pages/ambassador | 13: overview, analytics, acquisition, marketing, hotels and leads, hotel performance, customer care, team, campaigns, tasks, reports, announcements, settings |
| Public | web/src/pages/public | Terms, reset-password, verify-email, install, demo, help |

## 3. The money model as coded

The definitions live in `server/src/services/budgetService.ts` and
`server/src/lib/hotelCommission.ts`. All arithmetic is in integer cents.

### The terms

| Term | Meaning |
|---|---|
| daily_allowance | Funded total divided by the number of days, rounded down, fixed for the life of the plan |
| banked_amount | Money banked from earlier days, carried forward, changing only at a day boundary |
| reserved_amount | Money held by paid but unscanned meal passes |
| available today | Daily allowance plus carried money, minus spent today, minus reservations |
| free plan balance | Remaining amount less reservations |
| remaining_amount | Everything still unspent, including money awaiting a rollover decision |

Available today never exceeds the free plan balance, and a hold can never exceed
either cap — the SQL re-asserts the condition against the row's current
`reserved_amount`.

### What each event moves

| Event | remaining | amount_spent | reserved | daily_allowance | banked |
|---|---|---|---|---|---|
| Hold a meal pass | — | — | up | — | — |
| Scan the pass | down | up | down | — | — |
| Cancel, leave or time out a pass | — | — | down | — | — |
| Meal Boost | up | — | — | up by boost ÷ days left | — |
| Day boundary with money left | — | — | — | — | up |
| Savings withdrawal | to zero | — | — | — | to zero |
| Redemption split | — | — | — | — | — |

The redemption split is 10 percent to MealVest and 90 percent to the hotel,
frozen onto the order row. A savings withdrawal is only allowed after the end
date, charges the 10 percent fee, and pays the student the rest.

### Two database rules back this up

| Rule | Effect |
|---|---|
| Partial unique index on budgets | One active budget per user |
| Trigger on budget creation | A budget can only come from a successful `budget_topup` transaction |
| Wallet money is never set by the client | Every figure above is server-computed |

## 4. The main journeys

### Funding a plan

| Step | What happens |
|---|---|
| 1 | Register by email and password or by Google |
| 2 | Verify email and phone, then set a four-digit PIN |
| 3 | Browse hotels, pick a plan from the catalogue, accept the terms |
| 4 | Creating the payment initialises Paystack or Cyzora; the client polls /verify and the provider webhook arrives signed |
| 5 | Activation flips the status, inserts the budget and links the payment in one database transaction |
| 6 | The dashboard shows the available amount for today |

Guard rails: a provider re-check of amount and currency, an `activated_at`
idempotency marker, one budget per user, and no self-registration for admins.

### The daily meal order

| Step | What happens |
|---|---|
| 1 | Opening the app calls getActiveBudget, which applies the lazy daily rollover, so there is no midnight job |
| 2 | The student picks a hotel and a menu item; the server re-prices from `menu_items`, so the client never sets a price |
| 3 | A finished plan period is refused here, before a payment screen |
| 4 | Paying from the budget reserves the money and mints a signed QR pass with the order marked paid |
| 5 | The hotel scans the pass; redeemOrderByQr checks ownership, that the hotel is active, and that the order is paid, unexpired and not already redeemed |
| 6 | It then marks the order redeemed, freezes the 10 percent commission and settles the hold |
| 7 | Leaving a pass without scanning releases the hold; a crashed session is swept by releaseExpiredReservations after its time to live |

Two windows, not one: a `paid` pass has not been verified by the hotel, so it is
released after 30 minutes, while a `ready` pass means the meal was already
prepared and gets 180 minutes plus a notification to the hotel when it expires.

The lock order is documented and consistent: order row first, then budget row,
which avoids deadlocks.

### Savings withdrawal

| Step | What happens |
|---|---|
| 1 | Once the end date has passed, the student requests a withdrawal and confirms it with a step-up PIN or Google |
| 2 | A live meal-pass hold blocks the withdrawal, because that money is owed to a hotel |
| 3 | The 10 percent fee and any hotel loyalty incentive are computed and frozen |
| 4 | The budget closes as completed with nothing remaining, and a withdrawal row is created as pending |
| 5 | The money goes out over M-Pesa or a bank transfer through Paystack or Cyzora |
| 6 | A failure is rejected, and the amount is restored to the original plan, or the current active one, exactly once |

### The hotel side

| Step | What happens |
|---|---|
| 1 | Signup runs a wizard that collects documents and payment details, and the hotel lands in `pending_verification` |
| 2 | An admin verifies, suspends or reactivates the hotel and sets payout settings |
| 3 | The hotel manages its menu, using the default catalogue when it has none |
| 4 | It manages staff, watches orders, marks them ready and redeems passes with the QR scanner |
| 5 | Earnings flow into a daily payout cron with a KES 40 threshold, per-day limits and a review queue |
| 6 | Uncertain transfers are reconciled under the same reference |

### Ambassador and university operations

| Piece | What it does |
|---|---|
| Scope resolution | Every request resolves a university scope, whether the caller is central admin, an ambassador or a team member |
| Marketing | Campaigns and their performance |
| Growth | Hotel leads and partnerships |
| Customer care | Tickets and messages per university |
| Team | Members with roles and permissions |
| Work | Tasks and reports, generated then submitted to admin |
| Comms | Announcements |
| Oversight | An admin comparison view |

### Public voting and notifications

| Piece | What it does |
|---|---|
| Voting | A public visitor votes with a phone number and an optional one-time code; votes are upserted per phone as pending |
| Partnering | Hotels become partners and admins activate voters |
| Reminders | A 6pm cron sends SMS reminders |
| Notifications | A row plus per-channel deliveries, with a dedupe key per user and day, then sent by push, SMS or email |

## 5. Gaps that can bite, ranked

Status column: **fixed** means the change is in the tree with a test named in
the release note; **open** means it still stands; **partial** means the worst
half is closed.

### Critical, money affecting

| # | Gap | Why it bites | Status |
|---|---|---|---|
| 1 | An expired plan with an outstanding hold, followed by a withdrawal, bought a free meal | `withdrawSavings` zeroed the remaining and reserved amounts and closed the plan, while a later scan still completed. The hotel was owed 90 percent of money never collected | **fixed** — `MEAL_PASS_OPEN` blocks the withdrawal, the period is checked at the cart and the hold, and `tests/integration/planLifecycle.int.test.ts` walks the whole sequence |
| 2 | A second plan paid while a first is still active becomes a top-up | `activatePaymentIfNeeded` credits the active budget and raises the allowance, so the new dates never exist. Together with the one-active-budget index, renewal is only possible after withdrawing, which costs 10 percent | **open** — needs a product rule on renew versus upgrade |
| 3 | Plans never expire | No code moved a budget out of active when the end date passed, so spending, rollover and holds kept working and the only exit was withdrawal | **fixed** — `planPeriodEnded` is enforced in `deductFromBudgetInTx`, `reserveFromBudgetInTx` and `createOrder`; the row stays active so the balance stays withdrawable |
| 4 | Student savings payouts were manual | The admin endpoint recorded a reference someone typed, with no provider transfer, so every withdrawal was an operations task | **fixed** — `studentPayoutService` submits Paystack and Cyzora payouts, with webhook confirmation |
| 5 | A ready pass was cancelled after 30 minutes like an unscanned one | `releaseExpiredReservations` selected both paid and ready orders, so a meal the hotel had prepared was cancelled and refunded, with no notification. The hotel ate the food cost | **fixed** — ready passes have their own window and both the student and the hotel are notified |

### High

| # | Gap | Why it bites | Status |
|---|---|---|---|
| 6 | Cron coverage does not match the code | vercel.json schedules only `/api/cron/meal-reminders` and `/api/cron/reconcile`, so daily payouts, voting reminders and the hold sweep never run unless the GitHub Actions setup in AUTOMATED_PAYOUTS.md is configured | **open** — adding more crons may exceed the current Vercel plan's allowance |
| 7 | The public voting endpoints were unauthenticated and unthrottled | The OTP endpoint inserts a row and sends a billable SMS for any number, and the cast endpoint accepts a vote without a code | **partial** — a per-IP limiter (5 OTPs and 10 casts) plus a per-phone hourly cap are in place; the code itself is still optional by product design |
| 8 | The daily allowance migration contradicts the approved rounding rule | The code rounds down, while migration 057 rounds to two places, so an allowance can sit slightly above the funded total | **open** — `server/scripts/auditBudgetAllowances.js` exists to detect the drift |

### Medium and hygiene

| # | Gap | Why it bites | Status |
|---|---|---|---|
| 9 | The README was stale and misleading for onboarding | It described an Expo workspace in app/ and migrations 001 to 009 when there is no app directory and there are 70 migrations | **fixed** — README and DEPLOYMENT describe the current tree |
| 10 | Migration numbers collide | 052 to 056 and 059 each appear twice or more, and the runner had no guard, so the next file under one of those prefixes could run in the wrong order | **fixed** — `findUnlistedCollisions` pins the shipped sets and refuses a new collision |
| 11 | Ambassador tenancy is enforced only in application code | `resolveUniversityScope` is careful, but RLS is bypassed by the owning postgres role, so a missed scope check is a cross-university leak with no database backstop | **open** |
| 12 | Order creation is not idempotent unless the client sends a key | A caller without a key can create duplicate `pending_payment` rows that are never cleaned up | **open** |
| 13 | Two payment providers and two payout providers are live code paths | Reconciliation handles uncertain outcomes, but any change touches real money; the environment guard that refuses live keys outside production is the main safety net | **by design** |
| 14 | Ambassador and notification breadth outruns test coverage | Tests concentrate on budget arithmetic, payments, security hardening, payouts, RLS and routing | **partial** — the plan lifecycle now has 7 database tests and 12 pure tests |

## 6. What this review did not cover

| Not covered | Why |
|---|---|
| The integration suites, in the original pass | They need a live database; they were later found red for an unrelated schema bug and are now green |
| A production build | Not attempted |
| A provider sandbox flow | No flow was exercised against Paystack or Cyzora |
| The 1,975 lines of ambassadorService, line by line | The scope helper and the endpoint wiring were reviewed, not every query |

The next sensible step is the highest still-open item above: decide the renewal
rule for finding 2, or add the missing cron schedules for finding 6.
