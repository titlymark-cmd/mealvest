-- 062: parent accounts and parent-funded student wallets.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('student', 'hotel_staff', 'hotel_owner', 'mealvest_admin', 'university_ambassador', 'team_member', 'parent'));
CREATE TABLE IF NOT EXISTS family_parents (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_family_parents_updated_at BEFORE UPDATE ON family_parents FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS payer_user_id UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_payer_user_id ON transactions (payer_user_id, created_at DESC) WHERE payer_user_id IS NOT NULL;
