-- Keep each account's primary role represented in the permission table.
CREATE OR REPLACE FUNCTION public.sync_primary_user_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.role IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, NEW.role)
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_sync_primary_user_role ON public.users;
CREATE TRIGGER trg_sync_primary_user_role
AFTER INSERT OR UPDATE OF role ON public.users
FOR EACH ROW EXECUTE FUNCTION public.sync_primary_user_role();
INSERT INTO public.user_roles (user_id, role)
SELECT id, role FROM public.users WHERE role IS NOT NULL
ON CONFLICT (user_id, role) DO NOTHING;
