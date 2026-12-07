# Security hardening and support: December 2026 release

## Contents

1. Summary
2. What to demo
3. The support journey
4. Roles and access
5. Security review and fixes
6. Deployment checklist
7. Verification evidence
8. Open decisions and known gaps
9. File index

---

## 1. Summary

This release does three things.

| What | Detail |
|---|---|
| Fixes 19 security issues | Found in a review of login, money flows and access control. The most serious sat in the University Ambassador command centre, where team members could grant themselves permissions, and in the public voting page, which allowed unlimited SMS sends and unlimited code guessing |
| Adds student Help & support | A ticket system inside the app, a central queue for staff, and a customer care desk per university |
| Adds a least-privilege support team | A new `support_agent` role that reaches the ticket queue and nothing else, plus an Admin → Support team screen for creating and disabling those logins |

| Area | Before | After | Main change |
|---|---|---|---|
| Login and sessions | B+ | A- | PIN lockout escalates, per-action rate limits, strong-secret check |
| Money, covering payments, QR passes, payouts and withdrawals | B+ | A- | Withdrawals bound to the student's own number, held money cannot be withdrawn, webhooks re-verified |
| Access control | C+ | B+ | Ambassador department roles enforced, cross-university writes blocked, support agents isolated |
| Support | Nothing | New | Self-service tickets, a central queue and a public help page |

The grades are the team's own judgement, not a certification.

## 2. What to demo

A five minute walkthrough for the team meeting.

| # | What you do | What it proves |
|---|---|---|
| 1 | Open /help from the footer link, without signing in | The page explains the in-app route for support and warns that support never asks for a PIN |
| 2 | Sign in as a student, open Profile → Help & support, choose **Report a problem**, create a ticket | The ticket gets an `MV-` number |
| 3 | Sign in as a support agent or an admin, open /support/queue, reply, add an internal note, change the priority | The queue is shared and the tools work |
| 4 | Back as the student: read the notification, reply, mark it fixed, rate the help | Replies reach the student in-app |
| 5 | With the agent session open, go to /admin/home directly | The API refuses it with a 403, so the screen is blocked rather than merely hidden |
| 6 | Sign in as admin, open /admin/support-agents, create an agent, then switch it off, then use that agent's session | A disabled agent is refused on their next request |

The demo accounts come from the seed commands in docs/roles-and-access.md. Do
not put real staff details into a demo.

## 3. The support journey

A student reaches support either from Profile → Help & support or from a Report
a problem link on an order. The app creates a ticket numbered MV-100001, notifies
the admins, and puts the ticket in the support queue. The university ambassador
desk also sees it when the student belongs to a university. When support
replies, the student gets a Reply on ticket notification, answers on the same
ticket, marks it fixed when it is resolved, and rates the help on a scale of one
to five.

### Screens

| Screen | Route | Who |
|---|---|---|
| Public Help & support | /help | Anyone, through the footer link |
| My requests | /student/support | Students |
| Report a problem | /student/support/new | Students |
| Conversation | /student/support/:ticketId | Students |
| Support queue | /support/queue | Support agents |
| Support queue in the admin console | /admin/support | Admins |
| Support team accounts | /admin/support-agents | Admins |

### The risks this design handles

| Risk if it were ignored | What was done |
|---|---|
| Tickets reach nobody | Every ticket lands in the central queue, and ambassadors also see their own university's |
| Students read each other's tickets | Every student query is filtered by the signed-in student's ID |
| Internal notes leak to students | Notes are never returned to students, and staff appear as MEALVEST Support |
| Ticket spam | Five open tickets per student, plus rate limits, and one open ticket per order |
| Duplicate tickets from a double tap | The database enforces a unique open ticket per order |
| Someone phishing for PINs through support | The form and the help page both warn that support never asks for a PIN or password |
| Students miss replies | Every reply sends an in-app and a push notification, and never a paid SMS |
| Script injection through message text | Text is stored and rendered as plain text, and control characters are stripped |

## 4. Roles and access

The detail is in docs/roles-and-access.md. In short:

| Role | Lands on | Scope |
|---|---|---|
| student | /student/home | Own plan, orders, savings, QR passes and tickets |
| hotel_owner | /hotel-owner/home | Own hotel only |
| hotel_staff | /hotel-staff/home | Own hotel's operational screens, within hotel permissions |
| university_ambassador | /ambassador/overview | Own university's command centre |
| team_member | /ambassador/overview | Only their department inside their university |
| support_agent | /support/queue | The central support queue only |
| mealvest_admin | /admin/home | Everything, including support and the audit log |

The rules are enforced in the API rather than only in the UI. The support desk
routes under /api/support-desk are open to mealvest_admin and support_agent; the
admin routes under /api/admin stay admin only, so a support agent receives a real
403. An agent switched off in support_agents is refused on their next request,
through the same account-status check hotel staff use. Support mutations are
written to the audit log with a support: prefix.

## 5. Security review and fixes

### What was already strong

Access tokens are signed with a pinned algorithm, expire in fifteen minutes, and
every request re-checks the account, so a suspension takes effect immediately.
Refresh tokens are random, stored only as hashes, rotated on use, and reuse is
detected and revokes the whole session family. Passwords use bcrypt at cost 12,
and login does not reveal whether an account exists, including by timing. The PIN
is never usable on its own; it always follows a password or a live session.
Payments are re-checked with the provider and amounts compared to the cent, and
webhook signatures are verified over the raw bytes. Prices are recalculated on
the server, SQL is fully parameterised, uploads are content-checked and size
limited. The web app keeps the access token in memory only and ships a strict
content security policy.

### Fixed in this release

| Severity | Issue | Fix |
|---|---|---|
| High | Ambassador team members could grant themselves permissions and lift their own suspension | Department roles enforced; team management is ambassador and admin only |
| High | An ambassador could overwrite another university's permissions | Membership checked before every write |
| High | Any ambassador or team member could post a fake Central Administration announcement | Central announcements are admin only |
| High | Public voting allowed unlimited SMS codes, unlimited guesses and had no rate limit | Per-IP and per-phone limits, five guesses per code, and limits on casting votes |
| Medium | Held money could be withdrawn and the meal still eaten | Withdrawal refused while a pass is unscanned, and stale holds released |
| Medium | Savings could be withdrawn to any phone number | Only numbers on the student's profile, with a 48 hour pause after a change |
| Medium | PIN lockout never escalated | Lockout doubles up to 24 hours, and a correct PIN resets it |
| Medium | One shared login bucket per IP locked out campus Wi-Fi | Separate per-IP and per-account buckets |
| Medium | Fourteen newer tables had no Row Level Security | RLS enabled and public grants revoked |
| Medium | Ambassadors could write fake metrics into another university's campaigns | Campaign writes scoped to the caller's university |
| Medium | Production signing secrets were never strength checked | The server refuses to start with secrets under 32 characters |
| Low | Cyzora payout webhooks were trusted without a re-check | The outcome is read back from the API before a payout is marked paid or failed |
| Low | Assignees on leads, tickets and tasks were not checked to belong to the same university | Assignee university check added |
| Low | Order idempotency keys were global | Keys are unique per student |
| Low | Payment verification had no rate limit | 60 checks per five minutes per user |
| Low | Login revealed account suspended before checking the password | Revealed only after a correct password |
| Low | Forgot password could lock a victim out | A separate reset bucket |
| Low | A webhook error revealed server configuration | A generic rejection message |
| Low | Voting admin actions were not audited, and JSON bodies could reach 10 MB | Audit added, and the body limit is 1 MB |

## 6. Deployment checklist

### Order matters

| # | Step | Command | Why the order matters |
|---|---|---|---|
| 1 | Run the migrations first | `cd server && npm run migrate` | Applies 059selfServiceSupport.sql, 060securityHardening.sql and 061_supportAgents.sql. The order code depends on the per-student idempotency index from 060, and the support desk and agent accounts need 061 |
| 2 | Check the production secrets | `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"` | `JWT_ACCESS_SECRET` and `QR_SIGNING_SECRET` must be at least 32 characters or the server will not start. Changing the JWT secret signs everyone out once; changing the QR secret invalidates open meal passes, so do it at a quiet time |
| 3 | Check Row Level Security | `cd server && npm run check:rls` | Confirms the grants the release relies on |
| 4 | Create the first support account | `npm run seed:support-agent -- "Agent Name" agent@mealvest.app 0712345679 "strong-password"` | Admin → Support team does this in the UI; the command line exists for the very first login |
| 5 | Tell students and ambassadors what changed | — | Withdrawals now only go to numbers on the student profile, team members act only within their own department, and Help & support lives under Profile and at /help before signing in |

### Demo data never reaches the shared database

The team develops against a shared Supabase database, so the demo seeder in
`server/scripts/seedDemoData.js` is guarded at runtime.

| Situation | Result |
|---|---|
| NODE_ENV is production | Exits 1 before connecting |
| DATABASE_URL points anywhere other than localhost, 127.0.0.1 or ::1 | Exits 1 and prints the host |
| DATABASE_URL is missing or cannot be parsed | Exits 1 |
| A throwaway remote database | Allowed, but only with an explicit `--allow-remote` flag |

Ignoring the file in `.gitignore` would not have solved this. The script is
already tracked, so the rule has no effect and every clone still receives it. The
failure mode is running the seeder against the shared database, so the guard
belongs in the script.

## 7. Verification evidence

| Check | Result |
|---|---|
| Server type check | Pass |
| Web type check | Pass |
| Server tests | 166 passed, 0 failed (includes server/tests/supportAgents.test.ts) |
| Web: full suite | 35 suites, 292 tests passed, 0 failed, in about 3.5 minutes |
| Web: support agent routing | 5 passed (web/src/routes/supportRouting.test.tsx) |
| Web: Admin → Support team screen | 6 passed (web/src/pages/admin/AdminSupportAgentsScreen.test.tsx) |
| Migration 061 applied locally | Yes, role constraint and support_agents table verified |
| Support agent calling /api/support-desk/tickets | 200 |
| Support agent calling /api/admin/overview | 403, blocked |
| Support agent calling /api/admin/support/tickets | 403, blocked |
| Disabled support agent calling the support desk | 403 |
| Demo seeder with NODE_ENV set to production | Exit 1, no connection attempted |
| Demo seeder with a remote DATABASE_URL | Exit 1, host named, --allow-remote required |
| Demo seeder with no DATABASE_URL | Exit 1 |

### Not tested here

The full web suite now runs to completion on this machine (35 suites, 292
tests). Database integration tests and migrations against staging were not run.
Rate limits were not exercised against Redis, and payout re-verification was not
exercised against the live Cyzora API. The Admin → Support team screen is covered
by tests but has not been clicked through in a browser.

## 8. Open decisions and known gaps

| Item | Why it was not changed | Recommendation |
|---|---|---|
| M-Pesa prompts can go to any phone | Parents often pay from their own phone | Keep it, but show the student's name in the prompt and cap prompts per day |
| Votes do not require an SMS code | The page has no code step yet | Add the step, then require the code |
| The PIN lock on reopening lives in the app | A server-side idle lock needs a design | Require the PIN to refresh a session idle for more than a set number of minutes |
| Sessions have no absolute lifetime | It needs a schema change | Cap a session family at 90 days |
| No step-up check on destructive admin actions | It needs admin UI changes | Ask for the password before deleting a hotel or approving a payout |
| Hotel payouts do not require verified payment details | It would block live hotels already being paid | Verify every hotel, then turn the gate on |
| Cyzora currency defaults to KES | The webhook format is unconfirmed | Confirm with Cyzora, then reject a missing currency |
| Team members can read other departments' data | Cross-university reads may be intended | Decide per department |
| react-scripts 5.0.1 is deprecated | It is a build-time concern only | Plan the move to Vite |
| Support agents cannot be assigned tickets | It was not needed for a first release | Add assignment once ticket volume calls for it |

## 9. File index

### New in this release

| File | Purpose |
|---|---|
| server/migrations/059selfServiceSupport.sql | Support tables, ticket sequence, context fields and RLS |
| server/migrations/060securityHardening.sql | RLS on 20 tables, per-student idempotency, OTP attempts, PIN lockout count |
| server/migrations/061_supportAgents.sql | The support_agent role and the support_agents table |
| server/src/schemas/supportSchemas.ts | Validation for student and admin support |
| server/src/services/supportService.ts | Support logic for students, admins and escalation |
| server/src/controllers/support.controller.ts | Support HTTP handlers |
| server/src/routes/support.routes.ts | /api/support, for students |
| server/src/routes/supportDesk.routes.ts | /api/support-desk, for agents and admins |
| server/src/schemas/supportAgentSchemas.ts | Validation for support agent accounts |
| server/src/services/supportAgentService.ts | Creating, listing, enabling and disabling agents |
| server/src/controllers/supportAgent.controller.ts | Handlers for the admin support agent routes |
| server/scripts/seedSupportAgent.js | Command line creation of the first agent |
| server/tests/supportAndHardening.test.ts | Support validation, route protection and voting limits |
| server/tests/supportAgents.test.ts | Support agent validation, landing path and route guards |
| web/src/services/supportApi.ts | Support API client |
| web/src/services/supportAgentsApi.ts | Support agent admin API client |
| web/src/components/student/supportUi.tsx | Shared student support badges |
| web/src/pages/student/StudentSupportScreen.tsx | My requests |
| web/src/pages/student/StudentNewTicketScreen.tsx | Report a problem |
| web/src/pages/student/StudentSupportTicketScreen.tsx | The conversation |
| web/src/pages/admin/AdminSupportScreen.tsx | The support queue |
| web/src/pages/admin/AdminSupportAgentsScreen.tsx | Support team management |
| web/src/pages/admin/AdminSupportAgentsScreen.test.tsx | Create, disable, refusal and load-failure behaviour |
| web/src/routes/supportRouting.test.tsx | The agent lands on the queue after signing in at /login |
| web/src/pages/public/HelpSupportScreen.tsx | The public /help page |
| web/src/routes/SupportRoutes.tsx | The support agent route table |
| web/src/components/support/SupportSidebar.tsx | Support agent navigation |
| docs/README.md | Documentation index |
| docs/roles-and-access.md | Role matrix and account provisioning |
| docs/releases/2026-12-security-and-support.md | This document |

### Modified in this release

| File | Change |
|---|---|
| server/src/types/roles.ts, server/src/lib/jwt.ts, server/src/lib/rolePaths.ts | The support_agent role and its landing path |
| server/src/middleware/auth.ts | Agent active check and status cache |
| server/src/services/authService.ts | Agent full name lookup |
| server/src/routes/admin.routes.ts, server/src/app.ts | Support agent endpoints and the /api/support-desk mount |
| server/src/services/auditLog.ts | The support: audit prefix |
| web/src/routes/RootGate.tsx, web/src/routes/UnauthenticatedRoutes.tsx | /help and support agent routing |
| web/src/components/public/PublicFooter.tsx, web/src/styles/public.css | The footer link and help page styles |
| web/src/components/admin/AdminSidebar.tsx, web/src/routes/AdminRoutes.tsx | The Support team screen |
| server/scripts/seedDemoData.js | Refuses to run in production or against a non-local database, as described in section 6 |
| web/src/setupTests.ts | 30 s per-test budget and 10 s async timeout, so a slow machine stops reporting false timeouts |
| web/package.json | @testing-library/user-event 13 -> 14, which removed one React commit per typed character |
| web/src/pages/hotelOwner/HotelStaffManageScreen.test.tsx | Fills fields with fireEvent.change instead of one React commit per typed character |
| README.md | Current project overview, conventions and the demo data rule |
