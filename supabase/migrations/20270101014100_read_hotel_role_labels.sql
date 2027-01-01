DROP POLICY IF EXISTS hotel_roles_read ON public.hotel_roles;
CREATE POLICY hotel_roles_read ON public.hotel_roles
FOR SELECT TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR id=(SELECT custom_role_id FROM public.profiles WHERE id=(SELECT auth.uid()))
  OR (
    hotel_id=(SELECT private.mon_hotel_id())
    AND (SELECT private.has_permission('users.read'))
  )
);