-- A student wallet can have one active parent controller at a time.
-- Multiple pending requests are allowed; the student chooses which one to accept.
CREATE UNIQUE INDEX IF NOT EXISTS idx_family_relationships_one_active_parent
  ON family_relationships(student_user_id)
  WHERE status = 'active';
