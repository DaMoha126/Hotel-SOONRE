DROP POLICY IF EXISTS rbac_profiles_read ON public.profiles;
CREATE POLICY rbac_profiles_read ON public.profiles
FOR SELECT TO authenticated
USING (
  id=(SELECT auth.uid())
  OR (SELECT private.is_super_admin())
  OR (
    hotel_id=(SELECT private.mon_hotel_id())
    AND role<>'Super Administrateur'
    AND (SELECT private.has_permission('users.read'))
  )
);