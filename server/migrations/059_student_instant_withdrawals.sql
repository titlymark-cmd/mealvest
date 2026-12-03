-- Student instant withdrawals: provider execution, exact accounting and retry trail.
ALTER TABLE savings_withdrawals
  ADD COLUMN IF NOT EXISTS provider TEXT,
  ADD COLUMN IF NOT EXISTS provider_transaction_id TEXT,
  ADD COLUMN IF NOT EXISTS provider_fee_amount NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (provider_fee_amount >= 0),
  ADD COLUMN IF NOT EXISTS provider_fee_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (provider_fee_status IN ('unknown', 'confirmed')),
  ADD COLUMN IF NOT EXISTS provider_payout_amount NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS provider_payout_amount_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (provider_payout_amount_status IN ('unknown', 'confirmed')),
  ADD COLUMN IF NOT EXISTS failure_code TEXT,
  ADD COLUMN IF NOT EXISTS failure_reason TEXT,
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS submission_attempts INTEGER NOT NULL DEFAULT 0 CHECK (submission_attempts >= 0),
  ADD COLUMN IF NOT EXISTS reconciled_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_savings_withdrawals_payout_reference
  ON savings_withdrawals (payout_reference)
  WHERE payout_reference IS NOT NULL;

CREATE TABLE IF NOT EXISTS savings_withdrawal_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  withdrawal_id UUID NOT NULL REFERENCES savings_withdrawals(id) ON DELETE RESTRICT,
  attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
  reference TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_transaction_id TEXT,
  status TEXT NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'completed', 'failed')),
  provider_fee_amount NUMERIC(10, 2),
  provider_payout_amount NUMERIC(10, 2),
  failure_code TEXT,
  failure_reason TEXT,
  raw_response JSONB,
  initiated_by_admin_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (withdrawal_id, attempt_number),
  UNIQUE (reference)
);

CREATE INDEX IF NOT EXISTS idx_savings_withdrawal_attempts_withdrawal
  ON savings_withdrawal_attempts (withdrawal_id, attempt_number DESC);

DROP TRIGGER IF EXISTS trg_savings_withdrawal_attempts_updated_at ON savings_withdrawal_attempts;
CREATE TRIGGER trg_savings_withdrawal_attempts_updated_at
  BEFORE UPDATE ON savings_withdrawal_attempts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- This feature uses the fixed Mealvest student-withdrawal fee of 5%.
UPDATE platform_settings
SET value = '5', updated_at = now()
WHERE key = 'savings_withdrawal_fee_percent';
