DROP POLICY IF EXISTS hotel_roles_read ON public.hotel_roles;
DROP POLICY IF EXISTS hotel_roles_manage ON public.hotel_roles;
DROP POLICY IF EXISTS hotel_roles_read_assigned ON public.hotel_roles;

CREATE POLICY hotel_roles_read ON public.hotel_roles
FOR SELECT TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR id=(SELECT custom_role_id FROM public.profiles WHERE id=(SELECT auth.uid()))
);
CREATE POLICY hotel_roles_insert ON public.hotel_roles
FOR INSERT TO authenticated
WITH CHECK ((SELECT private.is_super_admin()));
CREATE POLICY hotel_roles_update ON public.hotel_roles
FOR UPDATE TO authenticated
USING ((SELECT private.is_super_admin()))
WITH CHECK ((SELECT private.is_super_admin()));
CREATE POLICY hotel_roles_delete ON public.hotel_roles
FOR DELETE TO authenticated
USING ((SELECT private.is_super_admin()));

DROP POLICY IF EXISTS manage_profile ON public.profiles;
CREATE POLICY manage_profile_insert ON public.profiles
FOR INSERT TO authenticated
WITH CHECK ((SELECT private.is_super_admin()));
CREATE POLICY manage_profile_update ON public.profiles
FOR UPDATE TO authenticated
USING ((SELECT private.is_super_admin()))
WITH CHECK ((SELECT private.is_super_admin()));
CREATE POLICY manage_profile_delete ON public.profiles
FOR DELETE TO authenticated
USING ((SELECT private.is_super_admin()));