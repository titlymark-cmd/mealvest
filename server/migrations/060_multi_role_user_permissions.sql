-- Multi-role identities: a user can hold their primary role plus separately granted roles.
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('student','hotel_staff','hotel_owner','mealvest_admin','university_ambassador','team_member','parent')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  granted_by uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  UNIQUE (user_id, role)
);
INSERT INTO public.user_roles (user_id, role)
SELECT id, role FROM public.users WHERE role IS NOT NULL
ON CONFLICT (user_id, role) DO NOTHING;
CREATE INDEX IF NOT EXISTS idx_user_roles_user_role ON public.user_roles(user_id, role);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
