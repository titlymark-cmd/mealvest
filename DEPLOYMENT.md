# MEALVEST deployment: Vercel, Supabase, Paystack and Cyzora

This is what is actually deployed, and what each moving part needs. Netlify has
been removed; `netlify.toml` and `netlify/` no longer exist.

## Contents

1. What is deployed
2. Architecture as built
3. What changed from the earlier Netlify setup
4. Supabase
5. Paystack
6. Google authentication (optional)
7. Environment variables
8. Daily hotel payout scheduler
9. Accessing each dashboard
10. First real-money test
11. Access still required

---

## 1. What is deployed

| Piece | Where it runs | How it gets there |
|---|---|---|
| Web app | Same Vercel domain, static files | CRA build of `web/` into `web/build` |
| API | Same Vercel domain, one serverless function | `api/index.ts` wraps the Express app from `server/src/app.ts` |
| Database | Supabase Postgres | Plain `pg` over `DATABASE_URL` |
| Money in | Paystack and Cyzora | Signed webhooks to `/api/webhooks/paystack` and `/api/webhooks/cyzora` |
| Money out | Paystack transfers and Cyzora payouts | Daily scheduler, admin trigger, reconciliation |
| Images | Supabase Storage | Its own HTTP API, Hotel image upload only |

Supabase's own Auth and REST products are **not** used. The app has its own JWT
sessions, and reaches Postgres over a plain `pg` connection like any other
managed Postgres. Frontend and backend share one origin, so the deployed app has
no CORS complexity.

## 2. Architecture as built

```
Phone / desktop browser
  → https://<your-project>.vercel.app              web/build (static files)
  → https://<your-project>.vercel.app/api/...      rewritten to one serverless
                                                   function wrapping Express
  → Supabase Postgres                              DATABASE_URL, plain pg client
Paystack ← webhook → https://<your-project>.vercel.app/api/webhooks/paystack
Cyzora   ← webhook → https://<your-project>.vercel.app/api/webhooks/cyzora
```

## 3. What changed from the earlier Netlify setup

| File | Change | Why |
|---|---|---|
| `api/index.ts` | New, replaces `netlify/functions/api.ts` | Exports `createApp()` directly. Vercel's Node runtime calls a plain `(req, res)` handler, and an Express app already is one, so no `serverless-http` adapter or path rewriting is needed |
| `vercel.json` | New, replaces `netlify.toml` | Build command, output directory, `/api/*` rewrite to the function, SPA fallback, crons, headers |
| Root `package.json` | `serverless-http` dropped | It was Netlify-specific |
| `netlify.toml`, `netlify/` | Deleted | Superseded |

The Express app in `server/` was not modified to suit either platform.

## 4. Supabase

The project is region `us-east-1` on Postgres 17 with all 70 migrations applied.
The schema is live and the tables start empty.

| Step | What to do |
|---|---|
| 1 | Supabase dashboard → project → Project Settings → Database → Connection string |
| 2 | Use **Transaction pooler mode, port 6543**, not the direct connection on 5432 |
| 3 | Set that string as `DATABASE_URL` in Vercel → Project Settings → Environment Variables |
| 4 | Never commit it, and never paste it into a chat or a ticket |

Why the pooler: Vercel spins up concurrent instances under load, each opening its
own pool, and the direct connection has a hard limit a burst can exhaust. The
pooler exists for exactly that pattern.

Migrations are already applied. A new migration file is applied against the same
project with:

```bash
cd server
DATABASE_URL="<the same pooler connection string>" npm run migrate
```

`schema_migrations` records what has run, so this stays idempotent. The runner
also refuses to start if two migrations share a number prefix.

## 5. Paystack

| Step | What to do |
|---|---|
| 1 | Dashboard (Test Mode) → Settings → API Keys & Webhooks → copy the test secret and public keys |
| 2 | Set `PAYSTACK_SECRET_KEY` and `PAYSTACK_PUBLIC_KEY` in Vercel's environment variables |
| 3 | After the first deploy, set the webhook URL to `https://<your-project>.vercel.app/api/webhooks/paystack` |
| 4 | Before any live key, confirm `NODE_ENV=production` in Vercel |

A `sk_live_...` key is refused unless `NODE_ENV=production`, so a live key can
never be used by accident on a preview deployment.

## 6. Google authentication (optional)

Email and password registration works standalone, so this can wait.

| Step | What to do |
|---|---|
| 1 | Google Cloud Console → APIs & Services → Credentials → create a Web application OAuth client |
| 2 | Add `https://<your-project>.vercel.app` to Authorized JavaScript origins and redirect URIs |
| 3 | Set `GOOGLE_CLIENT_IDS` (server, comma-separated) and `REACT_APP_GOOGLE_WEB_CLIENT_ID` (web build) |
| 4 | Until they are set, `/api/auth/google` returns `GOOGLE_AUTH_NOT_CONFIGURED` and everything else keeps working |

## 7. Environment variables

### Server only (Vercel environment variables; never in `server/.env` on a server, never committed)

| Variable | Purpose | Where it comes from |
|---|---|---|
| `DATABASE_URL` | Postgres connection | Supabase, section 4 |
| `JWT_ACCESS_SECRET` | Signs access tokens, at least 32 characters | Generated, app-internal |
| `QR_SIGNING_SECRET` | Signs QR meal passes, at least 32 characters | Generated, app-internal |
| `APP_BASE_URL` | Hosted-checkout callback and cancel URLs, must be https | Your domain |
| `ALLOWED_ORIGINS` | Web origins allowed to call the API | Your domain |
| `NODE_ENV` | `production` on Vercel | You |
| `CRON_SECRET` | Long random secret shared with the scheduler | Generated |
| `PAYSTACK_SECRET_KEY` | Paystack API and webhook verification | Paystack dashboard |
| `PAYSTACK_CALLBACK_URL` | Optional override for the payment callback URL | Derived from the request when unset |
| `PAYMENT_PROVIDER_DEFAULT` | `paystack` or `cyzora`, for **new** payments and payouts | You |
| `CYZORA_SECRET_KEY` | Cyzora API key, sent as `X-API-Key` | Cyzora dashboard → API Keys |
| `CYZORA_WEBHOOK_SECRET` | `whsec_` for `/api/webhooks/cyzora` | Cyzora dashboard → Webhooks |
| `CYZORA_BASE_URL` | `https://api.cyzora.co.ke/api/v1` | Fixed |
| `SUPABASE_URL` | Hosts hotel and meal images | Supabase, public information |
| `SUPABASE_SERVICE_ROLE_KEY` | Writes to Supabase Storage | Supabase → Project Settings → API → `service_role` |
| `GOOGLE_CLIENT_IDS` | Optional Google sign-in audience | Google Cloud Console |
| `AUTO_PAYOUTS_ENABLED` | Master switch for scheduled payouts | You, see section 8 |

### Public and client-safe (baked into the web bundle, not secrets)

| Variable | Notes |
|---|---|
| `REACT_APP_API_BASE_URL` | Leave **empty** in production: calls go to same-origin `/api/...` |
| `REACT_APP_GOOGLE_WEB_CLIENT_ID` | Same client ID as the server audience |
| `REACT_APP_FIREBASE_*` | Web push configuration |
| `PAYSTACK_PUBLIC_KEY` | Public by design |

### Never in the client or the repo

`PAYSTACK_SECRET_KEY`, `CYZORA_SECRET_KEY`, `CYZORA_WEBHOOK_SECRET`,
`DATABASE_URL`, `JWT_ACCESS_SECRET`, `QR_SIGNING_SECRET`,
`SUPABASE_SERVICE_ROLE_KEY`. An unconfigured optional provider degrades to a
clear "not configured" error rather than a crash, so a missing key never takes
the app down.

### Cyzora checklist

| Item | Detail |
|---|---|
| API key | Test key first |
| Webhook endpoint | `https://<your-project>.vercel.app/api/webhooks/cyzora`, with its `whsec_` secret |
| Allowed redirect domain | Add the frontend domain if the account restricts them |
| Live payouts | The business must be verified on Cyzora's side |
| Public key | Not needed anywhere: the server creates hosted-checkout sessions itself |

The full walkthrough is in TESTING.md, "Cyzora integration test checklist".

## 8. Daily hotel payout scheduler

The daily payout scheduler runs through GitHub Actions, not Vercel crons, because
the current Vercel plan does not cover five schedules. Vercel crons cover only
`/api/cron/meal-reminders` and `/api/cron/reconcile`.

| Link in the chain | Detail |
|---|---|
| Trigger | GitHub Actions |
| Call | `https://<production-domain>/api/cron/daily-payouts` |
| Auth | `Authorization: Bearer <CRON_SECRET>` |
| Handler | `runDailyPayouts()` → shared payout execution service → provider |
| Window | Hotels are checked after their configured Africa/Nairobi `payout_time` |
| Minimum | A KES 40 balance carries forward when unmet |
| Fee | New redemptions use the fixed 10 percent payout fee; provider transfer fees are separate |

`AUTO_PAYOUTS_ENABLED=true` only after the payout provider, its webhook and
reconciliation have been verified outside production. See
`server/AUTOMATED_PAYOUTS.md` for the lifecycle and retry safeguards.

## 9. Accessing each dashboard

Every route is gated server-side by `requireAuth` + `requireRole(...)` (see
`server/src/middleware/auth.ts` and each `*.routes.ts`), so this section is about
reaching each role, not about building checks.

| Role | How it is created | Starting status |
|---|---|---|
| Student | `/api/auth/register/student`, or the sign-up screen | `active` |
| Hotel owner, self-service | `/api/auth/register/hotel` | `pending_verification` until an admin verifies |
| Hotel owner, admin-created | `POST /api/admin/hotels` | `active` immediately |
| Support agent | Admin → Support team, or `npm run seed:support-agent` | `active` |
| University ambassador | `npm run seed:ambassador` | `active` |
| Admin (`mealvest_admin`) | No API route exists, by design: database only (below) | `active` |

There is deliberately no self-registration route for an admin. The only way to
create one is directly against the database:

```bash
cd server
DATABASE_URL="<your real pooler connection string>" \
  npm run seed:admin -- "Your Name" you@example.com 0712345678 "a-strong-password"
```

That is the actual security boundary for the admin role, not just a permission
check. Once a role has credentials, `POST /api/auth/login` with
`{"identifier": "<email or phone>", "password": "..."}` returns an access token,
and `AuthContext` routes the session to the right role stack from the token's
role claim.

## 10. First real-money test

| Stage | Needs | What it proves |
|---|---|---|
| 1 | Nothing | Registration and login per role, hotel and menu browsing, the terms flow, RBAC (a student hitting hotel or admin routes gets 403) |
| 2 | Paystack test keys | The full payment → webhook → budget funding loop, using test cards and mobile money numbers |
| 3 | Your decision | Switching to live keys. Only after stage 2 has succeeded and the webhook has fired on the deployed URL |
| 4 | A live deployment | The Supabase pooler stays stable under concurrent requests, and QR redemption idempotency blocks a double scan on the deployed function, not only locally |

## 11. Access still required

| Task | Blocker |
|---|---|
| Push to GitHub | The Claude GitHub App needs access to the repository |
| Create the Vercel project and deploy | Needs the push above, plus Vercel's own GitHub App grant |
| `DATABASE_URL`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY` | They come from accounts with their own credentials. Supabase never exposes the database password over its API by design |
| `SUPABASE_SERVICE_ROLE_KEY` | Same reasoning; image uploads stay disabled until it is set |
