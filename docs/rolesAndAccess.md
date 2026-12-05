# Roles, logins and what each role can see

**Updated:** December 2026
**Applies to:** `main` after the support merge (migration `061_supportAgents.sql`)

MealVest has one login screen (`/login`) and one account table (`users`). The
role on the account decides which route table and which API routes the person
gets after signing in. There is no role picker on the login form — a role is a
property of the account, so nobody can promote themselves by changing a URL.

## Roles

| Role | Signs in to | Sees | Cannot see |
|---|---|---|---|
| `student` | `/student/home` | Own meal plan, orders, savings, QR passes, own support tickets | Any other student, hotel admin data, the support queue |
| `hotel_owner` | `/hotel-owner/home` | Own hotel: menu, staff, orders, earnings, payouts | Other hotels, students, platform admin |
| `hotel_staff` | `/hotel-staff/home` | Own hotel's order/QR screens, per their hotel permissions | Hotel earnings/payouts unless the owner grants it |
| `university_ambassador` | `/ambassador/overview` | Own university's command centre: team, leads, campaigns, customer-care tickets | Other universities, platform money, the central support queue |
| `team_member` | `/ambassador/overview` | Only their own department inside their university (leadership, marketing, hotels, customer care) | Team management, other departments' write actions, central support |
| `support_agent` | `/support/queue` | **The central support queue only** — every ticket, replies, internal notes, status/priority | Hotels, students, orders, payments, payouts, settings, announcements, admin audit screens |
| `mealvest_admin` | `/admin/home` | Everything: platform overview, hotels, students, orders, payments, payouts, announcements, support, audit | — |

`support_agent` was added with the support merge so the support team does not
need a full admin login to answer tickets. It is enforced on the API, not just
hidden in the UI:

- `server/src/routes/supportDesk.routes.ts` → `/api/support-desk/*`, allowed
  for `mealvest_admin` and `support_agent`.
- Every `/api/admin/*` route still requires `mealvest_admin`, so a support
  login is refused (403) if it tries one directly.
- A disabled agent (`support_agents.is_active = false`) is signed out on the
  next request through the same account-status check used for hotel staff.
- Support actions are written to the audit log with a `support:` action
  prefix.

## Creating the accounts

Accounts are created directly against the database on purpose (no
self-registration for staff):

```bash
cd server
npm run migrate                     # first: adds the support_agent role + table

npm run seed:admin -- "Admin Name" admin@mealvest.app 0712345678 "strong-password"
npm run seed:support-agent -- "Agent Name" agent@mealvest.app 0712345679 "strong-password"
npm run seed:ambassador -- ...      # existing ambassador script
```

The first login uses the password, then the app asks the person to set a PIN
(the normal second factor). There is no separate staff login page.

To remove an agent's access, either set `support_agents.is_active = false`
(immediate, next request) or suspend the user (`account_status = 'suspended'`).

## Student support, end to end

1. Student: **Profile → Help & support** (`/student/support`) → **Report a
   problem** (`/student/support/new`) → ticket `MV-…`.
2. The ticket appears in `/support/queue` (support agents and admins) and in
   the student's university ambassador customer-care desk when the student has
   a university.
3. An agent replies; the student gets an in-app + push notification and
   answers on the same ticket.
4. The student marks it fixed and rates the help, or the agent resolves/closes
   it.

If the student cannot sign in, the public page `/help` (linked in the site
footer under **Help & support**) explains the in-app route and warns that
support never asks for a PIN or password.

## Related code

| Concern | File |
|---|---|
| Role list | `server/src/types/roles.ts` |
| Access token role check | `server/src/lib/jwt.ts` |
| Role + account-status check on every request | `server/src/middleware/auth.ts` |
| Role landing paths | `server/src/lib/rolePaths.ts`, `web/src/routes/RootGate.tsx` |
| Support desk API | `server/src/routes/supportDesk.routes.ts` |
| Support desk UI | `web/src/routes/SupportRoutes.tsx`, `web/src/components/support/SupportSidebar.tsx` |
| Public help page | `web/src/pages/public/HelpSupportScreen.tsx` |
| Agent provisioning | `server/scripts/seedSupportAgent.js` |
