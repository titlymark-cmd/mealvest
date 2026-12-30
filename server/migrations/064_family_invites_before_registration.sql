-- 064: parent invitations can be sent before a student registers.
CREATE TABLE IF NOT EXISTS family_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_phone TEXT NOT NULL,
  relationship_label TEXT NOT NULL DEFAULT 'Guardian'
    CHECK (relationship_label IN ('Mother','Father','Guardian','Other')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','linked','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT family_invites_parent_phone_unique UNIQUE(parent_user_id, student_phone)
);
CREATE INDEX IF NOT EXISTS idx_family_invites_phone_status
  ON family_invites(student_phone, status);
DROP TRIGGER IF EXISTS trg_family_invites_updated_at ON family_invites;
CREATE TRIGGER trg_family_invites_updated_at
  BEFORE UPDATE ON family_invites FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE family_invites ENABLE ROW LEVEL SECURITY;
