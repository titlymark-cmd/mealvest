# MEALVEST

A campus meal wallet for Kenyan universities. A student funds a meal plan once,
spends a fixed daily allowance, and redeems meals with a signed QR pass. Hotels
are paid only when they scan. Unspent money becomes withdrawable savings.

The repository is one product in two halves:

- web/ — React 19 PWA built with Create React App, deployed with the API as a
single Vercel project.
- server/ — Express 4 + TypeScript API, plain pg, SQL migrations, JWT sessions,
Paystack and Cyzora payments, and hotel payouts.

## Contents

1. Status
2. Stack
3. Project structure
4. Roles and access
5. Support
6. Database and migrations
7. Running it locally
8. Tests
9. Documentation
10. Working conventions

---

## Status

Current main includes the December 2026 release:

- 19 security fixes across sessions, money flows and access control
- Student Help & support, with a central ticket queue
- A public help page at /help
- A least-privilege support_agent role and an Admin → Support team screen to
create and disable those logins

The full release note is in docs/releases/2026-12-security-and-support.md.

## Stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | React 19, react-router 7, CRA | Existing app; a Vite migration is planned because react-scripts is deprecated |
| API | Express 4, zod, TypeScript | Small surface, explicit middleware, easy to audit |
| Database | PostgreSQL on Supabase, plain pg | Hand-written SQL keeps money queries reviewable; the migrator is idempotent |
| Money in | Paystack checkout, Cyzora STK and hosted | Provider-verified webhooks, amounts compared to the cent |
| Money out | Paystack transfers, Cyzora payouts | Daily scheduler, admin trigger, reconciliation |
| Notifications | In-app rows, FCM web push, Resend email, Africa's Talking SMS | Support replies never use paid SMS |
| Rate limiting | Redis-backed limiters with per-route buckets | Shared campus Wi-Fi does not lock everyone out |

## Project structure

```
mealvest/
  api/index.ts             serverless wrapper around the Express app
  server/
    migrations/            ordered, idempotent SQL (059 to 061 are this release)
    scripts/               migrate, seed admin, seed ambassador, seed support agent, RLS check
    src/
      config/              env validation, database pool
      controllers/         HTTP handlers
      lib/                 jwt, password, phone, role paths
      middleware/          auth, error handling, rate limits
      models/              user and refresh-token data access
      routes/              one router per surface (admin, support, supportDesk, ...)
      schemas/             zod validation
      services/            business logic for money, support, agents and audit
    tests/                 unit, integration and end-to-end tests
  web/src/
    components/            shared UI, admin, support and student shells
    context/               AuthContext, session held in memory
    pages/                 public, student, hotel, admin and ambassador screens
    routes/                RootGate plus one route table per role
    services/              API clients
  docs/                    team documentation, start at docs/README.md
  DEPLOYMENT.md
  TESTING.md
```

## Roles and access

There is one login at /login. The role on the account decides the landing
screen and the API routes. Staff roles cannot self-register.

| Role | Lands on | Scope |
|---|---|---|
| student | /student/home | Own plan, orders, savings, QR passes, own tickets |
| hotel_owner | /hotel-owner/home | Own hotel only |
| hotel_staff | /hotel-staff/home | Own hotel's operational screens |
| university_ambassador | /ambassador/overview | Own university's command centre |
| team_member | /ambassador/overview | Their department only |
| support_agent | /support/queue | The support queue only |
| mealvest_admin | /admin/home | Everything |

The full matrix, account provisioning and the change-access procedure are in
docs/roles-and-access.md.

## Support

Students reach support through Profile → Help & support, or /student/support.
Every ticket gets an MV- number, and each reply sends an in-app and push
notification.

Someone who cannot sign in yet can open /help, linked from the site footer. It
explains the in-app route and warns that support never asks for a PIN or a
password.

Support agents and admins work from /support/queue, and admins also see the
queue at /admin/support. New agent logins are created in Admin → Support team
at /admin/support-agents, or from the command line:

```bash
cd server
npm run seed:support-agent -- "Agent Name" agent@mealvest.app 0712345679 "strong-password"
```

The design notes and the risks the feature was built around are in
docs/releases/2026-12-security-and-support.md, sections 3 and 5.

## Database and migrations

SQL files live in server/migrations and are applied in filename order.
schema_migrations records what has run, so re-running is safe. Apply migrations
before deploying server code; this release needs three of them:

```bash
cd server
npm run migrate          # 059 support, 060 hardening, 061 support agents
npm run check:rls        # verify Row Level Security grants
```

## Running it locally

### 1. Database

Use a local PostgreSQL instance or a Supabase project, then fill in server/.env:

| Variable | Notes |
|---|---|
| DATABASE_URL | Full Postgres connection string |
| JWT_ACCESS_SECRET | At least 32 characters in production |
| QR_SIGNING_SECRET | At least 32 characters in production |
| APP_BASE_URL | Required in production, as a full https URL |
| ALLOWED_ORIGINS | Web origins allowed to call the API |

Copy server/.env.example and fill in what you need. Optional providers for
email, SMS, push and payments warn at startup and stay disabled when unset.

### 2. Backend

```bash
cd server
npm install
npm run migrate
npm run dev              # http://localhost:4000
curl http://localhost:4000/api/health
```

### 3. Web

```bash
cd web
npm install
npm start                # http://localhost:3000
```

The API base defaults to http://localhost:4000. Override it with
REACT_APP_API_BASE_URL; an empty value means same-origin /api/... calls.

### Staff and demo accounts

```bash
cd server
npm run seed:admin -- "Admin Name" admin@mealvest.app 0712345678 "strong-password"
npm run seed:support-agent -- "Agent Name" agent@mealvest.app 0712345679 "strong-password"
npm run seed:demo        # local development only: demo hotels and menus
```

The first login uses the password, and the app then asks for a PIN as the
second factor.

Demo data stays in the repository on purpose. server/scripts/seedDemoData.js is
reviewable code containing invented hotels and menus, and the risk is the
shared database the team develops against, not the file itself. Adding it to
.gitignore would not help either: the script is already tracked, so the ignore
rule has no effect and every clone still receives it. The protection belongs at
runtime, so the script refuses to run in these cases:

| Situation | Result |
|---|---|
| NODE_ENV is production | Exits with status 1 before connecting |
| DATABASE_URL points anywhere other than localhost, 127.0.0.1 or ::1 | Exits with status 1 and prints the host |
| DATABASE_URL is missing or unparseable | Exits with status 1 |
| A genuinely throwaway remote database | Allowed only with the explicit --allow-remote flag |

Nobody can point the demo seeder at the shared Supabase project by accident,
and the demo rows stay in a scratch local database where they belong.

## Tests

```bash
cd server
npm test                 # unit tests, no database needed
npm run test:integration # needs a live database
npm run test:e2e

cd web
npm test -- --watchAll=false
npx tsc --noEmit
```

DEPLOYMENT.md covers environments and the deploy order, and TESTING.md holds
the manual test script with expected results.

## Documentation

| Document | Use it for |
|---|---|
| docs/README.md | Documentation index and reading order |
| docs/releases/2026-12-security-and-support.md | This release: demo script, fixes, deployment, verification |
| docs/roles-and-access.md | Role matrix, API enforcement, creating and disabling staff |
| docs/codebase-review.md | Architecture, money model, user journeys, open risks |
| DEPLOYMENT.md | Environment variables, Vercel, webhooks, migrations |
| TESTING.md | Test script and expected results |

## Working conventions

Every major change updates the documentation: normally the current release
note, plus docs/roles-and-access.md when access changes, plus this README when
setup or features change. The release note is the source of truth for what
shipped; the README is the source of truth for how to run it.

Migrations come before code. New behaviour must not depend on a table or index
that ships after it.

Access is enforced in the API, not only by hiding UI.

Money paths stay in integer cents, and every provider event is re-checked with
the provider before it is trusted.

No secrets, keys or real staff details in documentation, tests or screenshots.
