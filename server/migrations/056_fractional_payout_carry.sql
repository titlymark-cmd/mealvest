-- Track fractional KES carried into and out of payouts without changing
-- redeemed-order commission or hotel-entitlement calculations.
ALTER TABLE hotel_payouts
  ADD COLUMN fractional_carry_in NUMERIC(12, 2) NOT NULL DEFAULT 0
    CHECK (fractional_carry_in >= 0 AND fractional_carry_in < 1),
  ADD COLUMN fractional_carry_out NUMERIC(12, 2) NOT NULL DEFAULT 0
    CHECK (fractional_carry_out >= 0 AND fractional_carry_out < 1),
  ADD COLUMN failure_code TEXT;
