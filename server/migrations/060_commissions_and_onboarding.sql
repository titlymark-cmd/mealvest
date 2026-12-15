-- 060: configurable commissions and cross-device onboarding state
--
-- Existing effective rates are preserved as defaults. Historical order and
-- withdrawal rows keep their own commission fields and are never recomputed.

INSERT INTO platform_settings (key, value)
VALUES
  ('hotel_order_commission_percent', '10'),
  ('savings_withdrawal_fee_percent', '5')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS commission_percent NUMERIC(5, 2);

ALTER TABLE savings_withdrawals
  ADD COLUMN IF NOT EXISTS platform_fee_percent NUMERIC(5, 2);

CREATE TABLE IF NOT EXISTS user_onboarding (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('student', 'hotel_owner')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'skipped')),
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
