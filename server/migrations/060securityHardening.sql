-- 060: Security hardening from the December 2026 review (see docs/securityAndSupportUpdate.md).
--
-- Run this BEFORE deploying the matching server code: orderService.ts now
-- uses ON CONFLICT (user_id, idempotency_key), which needs the index below.

-- 1. Row Level Security on every table created after 044 that missed it.
--    The backend connects as the table owner (BYPASSRLS), so this changes
--    nothing for the app. It closes direct PostgREST access with the public
--    anon key, exactly like 044/048/056. support_tickets/support_messages
--    were already handled in 059.
DO $$
DECLARE
  t TEXT;
  tables TEXT[] := ARRAY[
    'universities', 'university_ambassadors', 'ambassador_assignments', 'departments',
    'team_members', 'role_permissions', 'marketing_campaigns', 'campaign_performance',
    'hotel_leads', 'hotel_partnerships', 'team_tasks', 'university_announcements',
    'activity_logs', 'university_reports', 'default_menu_categories', 'default_menu_items',
    'support_tickets', 'support_messages', 'hotel_votes', 'vote_otps'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE format('REVOKE ALL ON %I FROM anon', t);
      END IF;
      -- 044 only revoked anon's defaults; Supabase also grants "authenticated".
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE format('REVOKE ALL ON %I FROM authenticated', t);
      END IF;
    END IF;
  END LOOP;
END $$;

-- Stop future tables inheriting PostgREST grants by default.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon';
  END IF;
END $$;

-- 2. Order idempotency keys are per student, not global. A global key let one
--    student "squat" a key and make another student's order fail.
DROP INDEX IF EXISTS idx_orders_idempotency_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_user_idempotency_key
  ON orders (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

-- 3. Vote OTPs burn after 5 wrong guesses (was unlimited: a 6-digit code
--    could be brute-forced inside its 5-minute window).
ALTER TABLE vote_otps ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;

-- 4. PIN lockouts escalate. users.pin_lockouts counts lockouts since the last
--    correct PIN; each one doubles the lock (15 min, 30, 60, ... capped at
--    24 h). Before this, 4 guesses per 15 minutes forever meant all 10,000
--    PINs could be tried in about 26 days.
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_lockouts INTEGER NOT NULL DEFAULT 0;

-- 5. When a student's phone numbers last changed. M-Pesa withdrawals may only
--    go to the account's own numbers, and are paused for 48 hours after a
--    number changes, so a stolen session can't swap the number and cash out.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_numbers_changed_at TIMESTAMPTZ;
