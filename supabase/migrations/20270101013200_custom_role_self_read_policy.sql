DROP POLICY IF EXISTS hotel_roles_read_assigned ON public.hotel_roles;
CREATE POLICY hotel_roles_read_assigned ON public.hotel_roles
FOR SELECT TO authenticated
USING (
  id=(SELECT custom_role_id FROM public.profiles WHERE id=(SELECT auth.uid()))
  OR (SELECT private.is_super_admin())
);