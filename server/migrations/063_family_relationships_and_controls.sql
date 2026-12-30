-- 063: consent-based parent/student links and enforceable parent wallet controls.
CREATE TABLE IF NOT EXISTS family_relationships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  relationship_label TEXT NOT NULL DEFAULT 'Guardian' CHECK (relationship_label IN ('Mother','Father','Guardian','Other')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','declined','revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ,
  CONSTRAINT family_relationships_distinct_users CHECK (parent_user_id <> student_user_id),
  CONSTRAINT family_relationships_parent_student_unique UNIQUE (parent_user_id, student_user_id)
);
CREATE INDEX IF NOT EXISTS idx_family_relationships_parent ON family_relationships(parent_user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_family_relationships_student ON family_relationships(student_user_id, status, created_at DESC);
DROP TRIGGER IF EXISTS trg_family_relationships_updated_at ON family_relationships;
CREATE TRIGGER trg_family_relationships_updated_at BEFORE UPDATE ON family_relationships FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS family_wallet_controls (
  student_user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  parent_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  daily_limit NUMERIC(10,2) NOT NULL DEFAULT 1000 CHECK (daily_limit >= 0 AND daily_limit <= 50000),
  paused BOOLEAN NOT NULL DEFAULT false,
  low_balance_alert BOOLEAN NOT NULL DEFAULT true,
  low_balance_threshold NUMERIC(10,2) NOT NULL DEFAULT 300 CHECK (low_balance_threshold >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (parent_user_id, student_user_id) REFERENCES family_relationships(parent_user_id, student_user_id) ON DELETE CASCADE
);
DROP TRIGGER IF EXISTS trg_family_wallet_controls_updated_at ON family_wallet_controls;
CREATE TRIGGER trg_family_wallet_controls_updated_at BEFORE UPDATE ON family_wallet_controls FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- All family data is accessed through the authenticated API, not directly
-- through the Supabase client. Enable RLS and intentionally add no anon/auth
-- policies; the server's privileged database connection performs the checks.
ALTER TABLE family_parents ENABLE ROW LEVEL SECURITY;
ALTER TABLE family_relationships ENABLE ROW LEVEL SECURITY;
ALTER TABLE family_wallet_controls ENABLE ROW LEVEL SECURITY;
