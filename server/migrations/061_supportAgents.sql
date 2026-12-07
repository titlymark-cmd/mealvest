-- 061: Support agents.
--
-- The support queue used to be reachable only by mealvest_admin (plus the
-- university ambassador customer-care desk, which sees one university).
-- This adds a dedicated, least-privilege role for the central support team:
--
--   support_agent -> sees and answers the support queue only.
--                    No hotels, students, orders, payouts, settings or
--                    announcements.
--
-- The role lives in its own table (support_agents) instead of admins so an
-- admin action can never be granted through a data slip on a support row,
-- and disabling an agent is one boolean rather than a user rename.
--
-- Run this BEFORE deploying the server code that knows the role.

-- 1. Allow the new role on users.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN (
    'student', 'hotel_staff', 'hotel_owner', 'mealvest_admin',
    'university_ambassador', 'team_member', 'support_agent'
  ));

-- 2. Support agent profiles.
CREATE TABLE IF NOT EXISTS support_agents (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  full_name   TEXT NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_support_agents_updated_at ON support_agents;
CREATE TRIGGER trg_support_agents_updated_at
  BEFORE UPDATE ON support_agents
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 3. Same PostgREST lockdown as every other table after 044 (see 060):
--    the API connects as the owner, so only direct anon/authenticated
--    access is closed.
ALTER TABLE support_agents ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON support_agents FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON support_agents FROM authenticated';
  END IF;
END $$;
