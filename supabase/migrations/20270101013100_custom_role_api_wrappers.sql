CREATE OR REPLACE FUNCTION public.save_hotel_role(
  p_role_id uuid,p_hotel_id uuid,p_name text,p_description text,p_base_role text,p_permissions jsonb
) RETURNS uuid LANGUAGE sql SET search_path TO ''
AS $$ SELECT private.save_hotel_role(p_role_id,p_hotel_id,p_name,p_description,p_base_role,p_permissions) $$;

CREATE OR REPLACE FUNCTION public.delete_hotel_role(p_role_id uuid)
RETURNS void LANGUAGE sql SET search_path TO ''
AS $$ SELECT private.delete_hotel_role(p_role_id) $$;

CREATE OR REPLACE FUNCTION public.update_profile_role(p_id uuid,p_nom text,p_role_id uuid,p_actif boolean)
RETURNS jsonb LANGUAGE sql SET search_path TO ''
AS $$ SELECT private.update_profile_role(p_id,p_nom,p_role_id,p_actif) $$;

REVOKE ALL ON FUNCTION public.save_hotel_role(uuid,uuid,text,text,text,jsonb) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.delete_hotel_role(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.update_profile_role(uuid,text,uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_hotel_role(uuid,uuid,text,text,text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_hotel_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_profile_role(uuid,text,uuid,boolean) TO authenticated;