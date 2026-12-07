-- 062 — Give hotels.payout_time a default again.
--
-- 052 made the column NOT NULL without giving it a DEFAULT, so any INSERT that
-- did not name the column started failing outright. Admin -> create voting
-- hotel (voting.controller.ts, createVotingHotel) is exactly such an INSERT and
-- has been returning a 500.
--
-- The value matches what 052 backfilled for existing rows, so a hotel created
-- without an explicit schedule behaves like every hotel it created before it.
-- Idempotent: safe to re-run, and a no-op wherever the default already exists.

ALTER TABLE hotels ALTER COLUMN payout_time SET DEFAULT TIME '18:00';
