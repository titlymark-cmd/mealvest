-- Preserve existing student accounts while adding auditable, single-use ambassador membership approvals.
ALTER TABLE public.ambassador_assignments
  DROP CONSTRAINT IF EXISTS ambassador_assignments_status_check;
ALTER TABLE public.ambassador_assignments
  ADD CONSTRAINT ambassador_assignments_status_check
  CHECK (status = ANY (ARRAY['pending','active','suspended','revoked','inactive','transferred']::text[]));

CREATE TABLE IF NOT EXISTS public.ambassador_membership_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  university_id uuid NOT NULL REFERENCES public.universities(id) ON DELETE CASCADE,
  approved_by uuid NOT NULL REFERENCES public.users(id),
  approval_reason text NOT NULL CHECK (length(trim(approval_reason)) >= 8),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ambassador_membership_approvals_user_idx
  ON public.ambassador_membership_approvals(user_id, created_at DESC);
ALTER TABLE public.ambassador_membership_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ambassador_membership_approvals FROM anon, authenticated;
