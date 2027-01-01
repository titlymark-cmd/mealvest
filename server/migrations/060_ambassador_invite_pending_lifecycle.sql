-- Persist admin confirmation that an invitation link was sent, separately from activation.
ALTER TABLE university_ambassadors
  ADD COLUMN IF NOT EXISTS invite_sent_at TIMESTAMPTZ;

ALTER TABLE ambassador_assignments
  DROP CONSTRAINT IF EXISTS ambassador_assignments_status_check;
ALTER TABLE ambassador_assignments
  ADD CONSTRAINT ambassador_assignments_status_check
  CHECK (status IN ('pending', 'active', 'inactive', 'transferred'));

CREATE INDEX IF NOT EXISTS idx_ambassador_assignments_pending
  ON ambassador_assignments (university_id, created_at)
  WHERE status = 'pending';

-- Preserve previously active ambassador assignments as already activated.
UPDATE university_ambassadors ua
   SET activated_at = COALESCE(ua.activated_at, aa.assigned_at)
  FROM ambassador_assignments aa
 WHERE aa.ambassador_id = ua.id AND aa.status = 'active' AND ua.activated_at IS NULL;
