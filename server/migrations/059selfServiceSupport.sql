-- 059: Self-service support (students and hotel partners raise their own tickets).
--
-- 058 built support_tickets for the ambassador Customer Care desk, where an
-- agent types a ticket on a student's behalf. Self-service needs four changes:
--
--  1. university_id becomes optional. Students are never linked to a
--     university at signup (students.university_id is never written), so a
--     NOT NULL column would make every self-service ticket impossible. A
--     ticket with no university goes to the central admin queue; one with a
--     university also shows in that ambassador's Customer Care desk.
--  2. Ticket numbers come from a sequence. The old random 6-digit number
--     could collide with the UNIQUE constraint and fail the insert.
--  3. Context columns, so support can act without a back-and-forth:
--     who raised it (role), which order it is about, and the screen it was
--     raised from.
--  4. Row Level Security. 058 did not enable it on these tables, and they
--     now hold messages written by users. Deny-by-default, mirroring 044/056.

ALTER TABLE support_tickets ALTER COLUMN university_id DROP NOT NULL;

CREATE SEQUENCE IF NOT EXISTS support_ticket_number_seq START WITH 100001;

ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'agent'
    CHECK (source IN ('agent', 'self_service')),
  ADD COLUMN IF NOT EXISTS reporter_role TEXT
    CHECK (reporter_role IN ('student', 'hotel_owner', 'hotel_staff')),
  ADD COLUMN IF NOT EXISTS subject TEXT,
  ADD COLUMN IF NOT EXISTS related_order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS page_path TEXT,
  ADD COLUMN IF NOT EXISTS last_reply_at TIMESTAMPTZ;

-- "Something is broken on the site" needs its own bucket so bugs reach the
-- developers instead of being mixed into account or payment questions.
-- reporter_role already allows hotel roles so partners can be added later
-- without another constraint change; "student_name" stays the reporter's
-- display name for the existing desk UI.
ALTER TABLE support_tickets DROP CONSTRAINT IF EXISTS support_tickets_category_check;
ALTER TABLE support_tickets ADD CONSTRAINT support_tickets_category_check CHECK (category IN (
  'login_problems', 'payment_issues', 'meal_plan_issues',
  'hotel_complaints', 'qr_meal_pass_issues', 'refund_or_transaction',
  'account_issues', 'general_inquiries', 'bug_report'
));

CREATE INDEX IF NOT EXISTS idx_support_tickets_reporter ON support_tickets (student_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status_created ON support_tickets (status, created_at DESC);

-- One open ticket per order, so a frustrated double-tap or retry cannot
-- create two tickets about the same meal.
CREATE UNIQUE INDEX IF NOT EXISTS uq_support_tickets_open_order
  ON support_tickets (student_user_id, related_order_id)
  WHERE related_order_id IS NOT NULL AND status NOT IN ('resolved', 'closed');

ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_messages ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON support_tickets FROM anon';
    EXECUTE 'REVOKE ALL ON support_messages FROM anon';
    EXECUTE 'REVOKE ALL ON SEQUENCE support_ticket_number_seq FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON support_tickets FROM authenticated';
    EXECUTE 'REVOKE ALL ON support_messages FROM authenticated';
    EXECUTE 'REVOKE ALL ON SEQUENCE support_ticket_number_seq FROM authenticated';
  END IF;
END $$;
