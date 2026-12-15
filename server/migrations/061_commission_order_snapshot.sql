-- 061: freeze configurable hotel commission when an order is created.
-- Existing redeemed orders derive their historical percentage from the
-- already-frozen commission amount. Pending/legacy orders receive the
-- currently-effective setting once, rather than changing on later redemption.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS commission_percent NUMERIC(5, 2);

WITH effective_setting AS (
  SELECT COALESCE(
    NULLIF((SELECT value FROM platform_settings WHERE key = 'hotel_order_commission_percent'), '')::numeric,
    10::numeric
  ) AS percent
)
UPDATE orders o
SET commission_percent = CASE
  WHEN o.status = 'redeemed' AND o.commission_amount IS NOT NULL AND o.amount > 0
    THEN ROUND((o.commission_amount / o.amount) * 100, 2)
  ELSE (SELECT percent FROM effective_setting)
END
WHERE o.commission_percent IS NULL;

ALTER TABLE orders
  ALTER COLUMN commission_percent SET NOT NULL;

-- Existing accounts predate cross-device onboarding. Marking them completed
-- prevents deployment from unexpectedly opening a tutorial for existing users.
-- Newly registered users remain absent until they complete or skip a tutorial.
INSERT INTO user_onboarding (user_id, role, status, completed_at)
SELECT u.id,
       CASE WHEN u.role = 'student' THEN 'student' ELSE 'hotel_owner' END,
       'completed',
       now()
FROM users u
WHERE u.role IN ('student', 'hotel_owner')
ON CONFLICT (user_id) DO NOTHING;
