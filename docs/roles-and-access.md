# Roles and access

Updated December 2026, against main with migrations 058 to 061 applied.

MealVest has one login screen at /login and one account table, users. There is
no role picker on the login form, so a role belongs to the account and changing
a URL cannot promote anyone.

| Thing | Where it lives |
|---|---|
| Login screen | /login, one form for every role |
| Account record | users, with one `role` column |
| What the role decides | Which route table the person lands on, and which API routes they can call |
| What it cannot do | Promote anyone by editing a URL or the login form |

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

The support_agent role is separate rather than a flag on an admin account, so a
mistake in the support screens cannot reach admin data.

| Decision | Reason |
|---|---|
| Its own role, not an admin flag | An error in a support screen cannot reach admin data |
| Its own route table | Agents land on /support/queue and nothing else |
| Only the queue in scope | No hotels, students, orders, payments, payouts, settings or announcements |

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

| Guarantee | How it is enforced |
|---|---|
| A suspended account or disabled agent is refused on their next request | Every protected request re-checks the account in the database, not just the token |
| A support desk action is attributable | Written to the audit log with a `support:` action prefix, recording actor, target and outcome |
| An admin action is attributable | Written to the audit log with an `admin:` action prefix, same fields |

## 3. How staff accounts are created

Staff roles cannot self-register. Accounts are created by an admin or by the
deployment operator.

### Support agents, from the admin console

| Step | What you do |
|---|---|
| 1 | Sign in as `mealvest_admin` |
| 2 | Open Admin → Support team, at /admin/support-agents |
| 3 | Choose **Add agent** and enter a full name, email, phone and a temporary password of at least eight characters |
| 4 | Share the password privately. On the first login the agent sets a PIN and lands on the support queue |
| To remove access | Switch the agent off on the same screen; access ends on their next request. Reactivating works the same way |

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

| # | What happens |
|---|---|
| 1 | The student opens Profile → Help & support at /student/support, chooses **Report a problem** at /student/support/new, and gets a ticket numbered `MV-` |
| 2 | The ticket appears in /support/queue for agents and admins, and in the student's university ambassador customer care desk when a university is set |
| 3 | An agent replies. The student receives an in-app and a push notification, and answers on the same ticket |
| 4 | The student marks it fixed and rates the help, or the agent resolves or closes it |

A student who cannot sign in can open /help, linked from the site footer as
Help & support. That page warns that support never asks for a PIN, a password or
a one-time code.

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

| Never | Because |
|---|---|
| Share a login to cover a role | Every audit entry is attributed to that account |
| Re-enable an agent for someone new | The history of the old account would follow the new person |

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
