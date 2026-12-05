# MealVest: Security Review and Support Page Update

**Date:** 5 December 2026
**Scope:** the whole `server/` API and `web/` app
**Status:** code changes complete; type checks and the server test suite pass (see [Verification](#7-verification))

---

## Contents

1. [Summary](#1-summary)
2. [Security review: how good is it?](#2-security-review-how-good-is-it)
3. [Security fixes made](#3-security-fixes-made)
4. [New feature: Help & support page](#4-new-feature-help--support-page)
5. [Deployment steps (read before pushing)](#5-deployment-steps-read-before-pushing)
6. [Not changed: decisions for the team](#6-not-changed-decisions-for-the-team)
7. [Verification](#7-verification)
8. [File index](#8-file-index)

---

## 1. Summary

MealVest's security is **real and mostly well built**. The login system and the money paths (payments, QR meal passes, hotel payouts) show deliberate, careful work. The weak spot was the **University Ambassador command centre** and the **public voting page**, where authorization was missing or incomplete.

This update fixes **19 issues** found in the review and adds a **Help & support page** so students can report problems from inside the app.

| Area | Grade before | Grade after | Main change |
|---|---|---|---|
| Login and sessions | B+ | A- | PIN guessing now hits a hard stop; per-action rate limits; strong-secret check |
| Money (payments, QR, payouts, withdrawals) | B+ | A- | Withdrawals bound to the student's own number; no withdrawing held money; payout webhooks re-verified |
| Access control (who can see and change what) | C+ | B+ | Ambassador team roles enforced; cross-university writes blocked; voting abuse limited |

Grades are our own judgement, not a certification.

---

## 2. Security review: how good is it?

Three independent reviews covered login and sessions, money flows, and access control. Every finding below was checked against the code before being fixed.

### What was already done well

- **Login tokens** are signed with a pinned algorithm, expire in 15 minutes, and every request re-checks the account in the database. A suspended user loses access straight away.
- **Session (refresh) tokens** are random, stored only as hashes, rotated on every use, and reuse of a stolen token is detected and kills the whole session family.
- **Passwords** use bcrypt (cost 12). Login gives the same answer for "no such account" and "wrong password", including the timing.
- **The PIN** can never be used on its own; it always needs a password first or a live session.
- **Password reset links** are long, single-use, expire in 30 minutes, and never reveal whether an account exists.
- **Google sign-in** checks the audience and that the email is verified, and it never silently links to an existing account.
- **Payments** are never trusted from the webhook body: every payment is re-checked with the provider, and the amount is compared to the cent. Webhook signatures are checked over the raw bytes in constant time.
- **Prices** are always recalculated on the server; the app cannot set what a meal costs.
- **Double spending** of a budget, double scanning of a QR code and double payouts are all prevented with database row locks and unique indexes.
- **QR meal passes** are cryptographically signed and only the hotel they belong to can redeem them.
- **SQL** is fully parameterised, with no injection found. **File uploads** are type-checked by their real content and size-limited.
- **The web app** keeps the access token in memory only, renders no raw HTML, and has a strict Content Security Policy.

### What was weak (now fixed unless listed in section 6)

| Severity | Issue |
|---|---|
| High | Ambassador team members could do anything an ambassador can, including un-suspending themselves and granting themselves permissions |
| High | An ambassador could overwrite **another university's** team permissions |
| High | Any ambassador or team member could post a fake "Central Administration" announcement to every university |
| High | Public voting: unlimited SMS codes (cost abuse), unlimited code guesses, no rate limit |
| Medium | A student could withdraw money that was still held for an unscanned meal pass, then still eat the meal |
| Medium | Savings could be withdrawn to **any** phone number |
| Medium | PIN lockout never escalated: all 10,000 PINs could be tried in about 26 days |
| Medium | Login rate limit was one shared bucket per IP, so on campus Wi-Fi a few failed logins locked everyone out |
| Medium | 14 newer database tables had no Row Level Security |
| Medium | Ambassadors could write fake metrics into another university's campaigns |
| Medium | The production signing secret's strength was never checked |
| Low | Cyzora payout webhooks were trusted without re-checking with Cyzora |
| Low | Assignees on leads, tickets and tasks weren't checked to be in the same university |
| Low | Order idempotency keys were global, so one student could block another's order |
| Low | The payment-verify endpoint had no rate limit (could burn the provider quota) |
| Low | Login revealed "account suspended" before checking the password |
| Low | Forgot-password requests could lock a victim out of logging in |
| Low | A webhook error message revealed server configuration |
| Low | Voting admin actions were not in the admin audit log; the JSON body limit was 10 MB |

---

## 3. Security fixes made

### 3.1 Ambassador command centre (access control)

| Fix | What changed | Where |
|---|---|---|
| Department roles enforced | Team members can only change data in **their own department** (marketing, hotels, customer care). Team management is ambassador or admin only. Tasks, reports and announcements need the ambassador or the leadership team. | `server/src/controllers/ambassador.controller.ts` (`assertManager`, `assertAmbassadorOrAdmin`) |
| Own tasks only | Non-leadership team members can only update tasks assigned to them, and cannot reassign or reprioritise. | `ambassador.controller.ts` (`updateTask`), `ambassadorService.ts` (`assertTaskAssignedToUser`) |
| Cross-university permission rewrite blocked | The team member is checked to belong to the caller's university **before** permissions are touched. | `ambassadorService.ts` (`updateTeamMember`) |
| Central announcements | Only central admins can post `central` announcements. | `ambassador.controller.ts` (`createAnnouncement`) |
| Campaign metrics scoped | Performance can only be recorded for your own university's campaigns. | `ambassadorService.ts` (`recordCampaignPerformance`) |
| Assignees validated | Leads, tickets and tasks can only be assigned to team members of the same university. | `ambassadorService.ts` (`assertAssigneeInUniversity`) |

### 3.2 Public voting

| Fix | What changed | Where |
|---|---|---|
| SMS cost abuse | Code requests are limited to **5 per hour per IP** and **3 per hour per phone**, with a 60-second cooldown. The limiter fails closed. | `server/src/routes/voting.routes.ts`, `voting.controller.ts`, `rateLimit.ts` (`voteOtpRateLimiter`) |
| Code guessing | Each code burns after **5 wrong guesses** and is compared in constant time. | `voting.controller.ts`, migration `060securityHardening.sql` (`vote_otps.attempts`) |
| Vote spam | Votes are limited to **10 per 15 minutes per IP**. | `rateLimit.ts` (`voteCastRateLimiter`) |
| Oversized input | Profile photos must be a JPEG, PNG or WebP image under 200 KB; name, email and phone lengths are capped. | `voting.controller.ts` |
| Audit | Voting admin actions are now recorded in the admin audit log. | `voting.routes.ts` |

### 3.3 Money

| Fix | What changed | Where |
|---|---|---|
| No withdrawing held money | Withdrawal is refused while a meal pass is still waiting to be scanned. Stale (expired) holds are released first, so an abandoned pass doesn't block anyone. | `server/src/services/budgetService.ts` (`withdrawSavings`, `releaseExpiredReservations`) |
| Withdrawals go to the student only | M-Pesa withdrawals can only go to the phone or alternate number **on the student's profile**, and pause for **48 hours** after either number changes. | `server/src/controllers/student.controller.ts`, migration `060` (`users.phone_numbers_changed_at`) |
| Payout webhooks re-verified | A Cyzora `payout.*` event is now only a hint. The outcome is read back from Cyzora's API before anything is marked paid or failed. | `server/src/controllers/payments.controller.ts` |
| Per-student idempotency | Order idempotency keys are unique per student, not globally. | `server/src/services/orderService.ts`, migration `060` |
| Verify rate limit | Payment verification is limited to 60 checks per 5 minutes per user (the app uses at most 15 per payment). | `server/src/routes/payments.routes.ts`, `rateLimit.ts` |
| No config leaks | The webhook no longer tells unauthenticated callers why it rejected a request. | `payments.controller.ts` |

### 3.4 Login and sessions

| Fix | What changed | Where |
|---|---|---|
| Escalating PIN lockout | Each lockout doubles the wait: 15 minutes, then 30, then 60, and so on up to **24 hours**. A correct PIN resets it. | `server/src/models/userModel.ts`, `authService.ts`, migration `060` (`users.pin_lockouts`) |
| Separate rate limits | Login, PIN, registration, Google and password reset each have **their own** per-IP limit, sized for shared campus networks. Forgot-password no longer uses the login account bucket. | `server/src/middleware/rateLimit.ts`, `server/src/routes/auth.routes.ts` |
| Strong secrets | In production the server **refuses to start** if `JWT_ACCESS_SECRET` or `QR_SIGNING_SECRET` is shorter than 32 characters. | `server/src/config/env.ts` |
| No suspended-account oracle | "Account suspended" is only shown after the correct password. | `server/src/services/authService.ts` |

### 3.5 Platform

| Fix | What changed | Where |
|---|---|---|
| Row Level Security | Enabled on the 16 ambassador and default-menu tables plus the voting and support tables, with access revoked from the public `anon` and `authenticated` roles. Future tables no longer get those grants by default. | migration `060securityHardening.sql` |
| Smaller request bodies | The JSON body limit is now 1 MB (was 10 MB). | `server/src/app.ts` |

---

## 4. New feature: Help & support page

Students can now report a problem from inside the app and follow the conversation with support.

### How it works

```
Student                                   MealVest
-------                                   --------
Profile > Help & support
  or Orders > "Report a problem"  ---->   Ticket created (MV-100001)
                                          Admins notified
                                          University ambassador desk sees it
                                            (if the student has a university)
Notification "Reply on ticket"    <----   Admin or ambassador replies
Student replies / "It's fixed"    ---->   Status updates
Rates the help (1-5 stars)        ---->   Satisfaction recorded
```

### Screens

| Screen | Route | Who |
|---|---|---|
| Help & support (my requests) | `/student/support` | Students |
| Report a problem | `/student/support/new` | Students |
| Conversation | `/student/support/:ticketId` | Students |
| Support queue | `/admin/support` | Admins |

The student screens use the existing student design (espresso canvas, raised groups, tomato accent, the same fields, buttons and badges). The admin screen follows the existing admin layout (dark canvas, cream cards).

### Risks this feature was designed around

These are the problems that would have happened if they had been missed:

| Risk if ignored | What we did |
|---|---|
| **Tickets reach nobody.** Students are never linked to a university, so tickets in the ambassador queue alone would never be seen. | Every ticket appears in a new **admin Support queue**; ambassadors also see their university's tickets. |
| **Students reading each other's tickets** by changing the ID in the URL | Every student query is filtered by the logged-in student's ID. |
| **Internal staff notes leaking to students** | Notes are never returned to students; staff names show as "MEALVEST Support". |
| **Ticket spam / flooding** | At most 5 open tickets per student, plus a rate limit on new tickets and replies. |
| **Duplicate tickets** from double-taps | Only one open ticket per order (database-enforced). |
| **Phishing for PINs** through support | The form warns that support will never ask for a PIN or password. |
| **Students never seeing replies** | Replies send an in-app and push notification (never paid SMS). |
| **Script injection** through message text | Text is stored and shown as plain text only; control characters are stripped. |
| **Lost text** when a student leaves the form | The draft is kept for the browser session. |
| **Ticket number collisions** | Numbers come from a database sequence. This also fixed the ambassador desk's random numbers. |
| **Privacy policy out of date** | The Terms screen now says what support stores and who can read it. |

---

## 5. Deployment steps (read before pushing)

1. **Run the migrations before deploying the server code.**
   ```
   cd server
   npm run migrate
   ```
   This runs `059selfServiceSupport.sql` and `060securityHardening.sql`. The new order code needs the per-student index from `060`, so new orders would fail if the code went live first.
2. **Check your production secrets.** `JWT_ACCESS_SECRET` and `QR_SIGNING_SECRET` must be at least 32 characters, or the server will not start. To generate one:
   ```
   node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
   ```
   Changing `JWT_ACCESS_SECRET` signs everyone out once. Changing `QR_SIGNING_SECRET` invalidates passes that are currently open, so do it at a quiet time.
3. **Check Row Level Security:**
   ```
   cd server
   npm run check:rls
   ```
4. **Tell students and ambassadors about these changes:**
   - Withdrawals now only go to numbers on the student's profile.
   - Team members now only have access to their own department.

---

## 6. Not changed: decisions for the team

These were found but left alone, because fixing them changes how the product works.

| Issue | Why it wasn't changed | Recommendation |
|---|---|---|
| **M-Pesa payment prompts can be sent to any phone.** Someone could push a payment request to a stranger's phone; it only works if the stranger approves it. | Parents and guardians often pay for students from their own phones, and blocking that would break a key use case. | Keep it, but show the payer's name or the student's name in the prompt description, and consider limiting prompts to non-account numbers per day. |
| **Votes don't require an SMS code.** | The current voting page has no code step at all, so requiring one would break voting until the page is updated. Votes stay "pending" until an admin activates them, which limits the damage. | Add the code step to the voting page, then make the code required. |
| **The PIN lock on reopening the app is enforced only in the app.** Someone holding an unlocked device could copy the session token. | Fixing it needs a server-side "idle lock" design. | Require the PIN to refresh a session that has been idle for more than N minutes. |
| **Sessions have no absolute lifetime.** Each refresh grants another 30 days. | Needs a schema change to session families. | Cap a session family at 90 days from first login. |
| **No step-up check on destructive admin actions** (for example, deleting a hotel). | Needs admin UI changes. | Ask for the admin's password before deleting a hotel or approving a payout. |
| **Hotel payouts don't require "payment details verified".** | It would block payouts to hotels that are already live and paid. | Verify every existing hotel, then turn the gate on. |
| **Cyzora currency defaults to KES when missing.** | Cyzora's webhook format isn't confirmed; being strict could reject every real payment. | Confirm with Cyzora, then treat a missing currency as a mismatch. |
| **Team members can still read other departments' data.** | Read access across the university may be intended. | Decide per department, then add read checks. |
| **`react-scripts` 5.0.1 is deprecated.** | Its known vulnerabilities affect only the build. | Plan a move to Vite. |

---

## 7. Verification

| Check | Result |
|---|---|
| Server type check (`tsc --noEmit`) | Pass |
| Web type check (`tsc --noEmit`) | Pass |
| Server unit tests (`npm test`) | **154 passed, 0 failed**, including the new tests in `tests/supportAndHardening.test.ts` |
| Web tests for the touched screens | **Not run to completion.** The run was stopped because the development machine ran low on memory. Run `cd web && npm test -- --watchAll=false` before release. |

**Not tested here:**
- The database integration tests and the migrations: they need a live database and were not run.
- Rate limits against Redis.
- Payout re-verification against the real Cyzora API.

Before release, run `npm run test:integration` against a staging database and do one full withdrawal and one full support conversation by hand.

---

## 8. File index

All new files use camelCase names.

### New files

| File | Purpose |
|---|---|
| `server/migrations/059selfServiceSupport.sql` | Support tables: optional university, ticket sequence, context fields, RLS |
| `server/migrations/060securityHardening.sql` | RLS on 20 tables, per-student idempotency, OTP attempts, PIN lockout count, phone-change time |
| `server/src/schemas/supportSchemas.ts` | Validation for support requests |
| `server/src/services/supportService.ts` | Support logic: student and admin sides |
| `server/src/controllers/support.controller.ts` | Support HTTP handlers |
| `server/src/routes/support.routes.ts` | `/api/support` routes |
| `server/tests/supportAndHardening.test.ts` | Tests for support validation, route protection and voting limits |
| `web/src/services/supportApi.ts` | Support API client |
| `web/src/components/student/supportUi.tsx` | Support status badge |
| `web/src/pages/student/StudentSupportScreen.tsx` | My requests |
| `web/src/pages/student/StudentNewTicketScreen.tsx` | Report a problem |
| `web/src/pages/student/StudentSupportTicketScreen.tsx` | Conversation |
| `web/src/pages/admin/AdminSupportScreen.tsx` | Admin support queue |
| `docs/securityAndSupportUpdate.md` | This document |

### Changed files

| File | Change |
|---|---|
| `server/src/app.ts` | Support routes; 1 MB body limit |
| `server/src/config/env.ts` | Strong-secret check in production |
| `server/src/controllers/ambassador.controller.ts` | Role and department guards |
| `server/src/controllers/payments.controller.ts` | Payout webhook re-verification; generic webhook errors |
| `server/src/controllers/student.controller.ts` | Withdrawal number rules; phone-change timestamp |
| `server/src/controllers/voting.controller.ts` | OTP limits, attempt cap, input validation |
| `server/src/middleware/rateLimit.ts` | Per-action auth limits; support, voting and verify limiters |
| `server/src/models/userModel.ts` | Escalating PIN lockout |
| `server/src/routes/admin.routes.ts` | Admin support endpoints |
| `server/src/routes/auth.routes.ts` | New per-action limiters |
| `server/src/routes/payments.routes.ts` | Verify rate limit |
| `server/src/routes/voting.routes.ts` | Limiters and admin audit |
| `server/src/schemas/ambassadorSchemas.ts` | `bug_report` category |
| `server/src/services/ambassadorService.ts` | Scoping fixes; sequence ticket numbers; reply notifications |
| `server/src/services/authService.ts` | Suspended check order; lockout message |
| `server/src/services/budgetService.ts` | No withdrawal while a pass is held |
| `server/src/services/notificationEvents.ts` | Support notifications |
| `server/src/services/orderService.ts` | Per-student idempotency |
| `web/src/components/admin/AdminSidebar.tsx` | Support nav item |
| `web/src/components/notifications/notificationMeta.tsx` | Support notification icon |
| `web/src/pages/TermsScreen.tsx` | Support data and withdrawal rules |
| `web/src/pages/ambassador/AmbassadorCustomerCareScreen.tsx` | `bug_report` label |
| `web/src/pages/student/OrderHistoryScreen.tsx` | "Report a problem" links |
| `web/src/pages/student/StudentProfileScreen.tsx` | Help & support entry |
| `web/src/pages/student/WithdrawSavingsScreen.tsx` | Withdrawal number hint |
| `web/src/routes/AdminRoutes.tsx`, `web/src/routes/StudentRoutes.tsx` | New routes |
| `web/src/styles/student.css` | Support page styles (existing tokens only) |
