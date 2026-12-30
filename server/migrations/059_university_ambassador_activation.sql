-- Track first-time activation separately from invitation creation.
ALTER TABLE university_ambassadors
  ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_university_ambassadors_pending
  ON university_ambassadors (created_at)
  WHERE activated_at IS NULL;
