# Roles and access

Updated December 2026, against main with migrations 058 to 061 applied.

MealVest has one login screen at /login and one account table, users. The role
stored on the account decides which route table the person lands on and which
API routes they can call. There is no role picker on the login form, so a role
belongs to the account and changing a URL cannot promote anyone.

## 1. Role matrix

| Role | Lands on | Can reach | Cannot reach |
|---|---|---|---|
| student | /student/home | Own plan, orders, savings, QR passes, own support tickets | Other students, hotel data, the support queue |
| hotel_owner | /hotel-owner/home | Own hotel: menu, staff, orders, earnings, payouts | Other hotels, students, platform admin |
| hotel_staff | /hotel-staff/home | Own hotel's operational screens, within hotel permissions | Earnings and payouts unless the owner grants them |
| university_ambassador | /ambassador/overview | Own university's command centre | Other universities, platform money, the central queue |
| team_member | /ambassador/overview | Only their department inside their university | Team management, other departments' writes, central support |
| support_agent | /support/queue | The central support queue only | Hotels, students, orders, payments, payouts, settings, announcements |
| mealvest_admin | /admin/home | Everything, including support and the audit log | Nothing |

The support_agent role exists so the support team does not need a full admin
login to answer tickets. It is a separate role rather than a flag on an admin
account, so a mistake in the support screens cannot reach admin data.

## 2. Enforcement in the API

| Route group | Allowed roles | Notes |
|---|---|---|
| /api/auth/* | public | Login, refresh, PIN, password reset |
| /api/support/* | student | A student only ever sees their own tickets |
| /api/support-desk/* | mealvest_admin, support_agent | The shared ticket queue |
| /api/admin/* | mealvest_admin | Includes /api/admin/support and /api/admin/support-agents |
| /api/ambassador/* | university_ambassador, team_member, mealvest_admin | Department and university checks run inside the service |
| /api/student/* | student | Owner check on every record |
| /api/hotel/* | hotel_owner, hotel_staff | Hotel scope plus staff permissions |
| /api/notifications/* | any signed-in role | Only the caller's own notifications |

Every protected request also re-checks the account in the database, so a
suspended account or a disabled agent is refused on their next request instead
of when the access token expires.

Support desk actions are written to the audit log with a support: action
prefix, while admin actions keep the admin: prefix. Both record the actor, the
target and the outcome.

## 3. How staff accounts are created

Staff roles cannot self-register. Accounts are created by an admin or by the
deployment operator.

### Support agents, from the admin console

1. Sign in as mealvest_admin.
2. Open Admin → Support team, at /admin/support-agents.
3. Choose Add agent and enter a full name, email, phone and a temporary
   password of at least eight characters.
4. Share the password privately. On the first login the agent sets a PIN and
   lands on the support queue.

An agent is disabled with the switch on the same screen, and access ends on
their next request. Reactivating works the same way.

### Support agents, from the command line

This is for the very first agent, before any admin exists, or for scripted
setups.

```bash
cd server
npm run migrate
npm run seed:support-agent -- "Agent Name" agent@mealvest.app 0712345679 "strong-password"
```

### Admin and ambassador accounts

```bash
cd server
npm run seed:admin -- "Admin Name" admin@mealvest.app 0712345678 "strong-password"
npm run seed:ambassador
```

## 4. Student support, end to end

1. The student opens Profile → Help & support at /student/support, chooses
   Report a problem at /student/support/new, and gets a ticket numbered MV-.
2. The ticket appears in /support/queue for agents and admins, and in the
   student's university ambassador customer care desk when a university is set.
3. An agent replies. The student receives an in-app and a push notification and
   answers on the same ticket.
4. The student marks it fixed and rates the help, or the agent resolves or
   closes it.

A student who cannot sign in can open /help, linked from the site footer as
Help & support. That page explains the in-app route and warns that support
never asks for a PIN, a password or a one-time code.

## 5. Changing access

| Situation | What to do |
|---|---|
| A support agent leaves | Admin → Support team, switch the agent off; suspending the user is optional |
| An agent changes team | Keep the account; disable it and create a new one if the identity changes |
| An admin leaves | Suspend the user account; logins are never shared |
| Ambassador team changes | Ambassador command centre → Team, where departments and permissions live |
| A student reports a compromised account | Suspend the user, then use the password reset flow |

Never reuse another person's login to cover a role. Every action is recorded
against the account that performed it.

## 6. Where the rules live in the code

| Concern | File |
|---|---|
| Role list | server/src/types/roles.ts |
| Access token role check | server/src/lib/jwt.ts |
| Account status and role check on every request | server/src/middleware/auth.ts |
| Role landing paths | server/src/lib/rolePaths.ts and web/src/routes/RootGate.tsx |
| Support desk API | server/src/routes/supportDesk.routes.ts |
| Support team API | server/src/services/supportAgentService.ts and server/src/routes/admin.routes.ts |
| Support desk UI | web/src/routes/SupportRoutes.tsx and web/src/components/support/SupportSidebar.tsx |
| Support team UI | web/src/pages/admin/AdminSupportAgentsScreen.tsx |
| Public help page | web/src/pages/public/HelpSupportScreen.tsx |
