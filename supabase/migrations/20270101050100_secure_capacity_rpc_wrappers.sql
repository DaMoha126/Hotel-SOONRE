-- Keep privileged capacity readers out of the exposed public schema.
-- Public RPCs become SECURITY INVOKER wrappers; their private callees retain
-- the Super Admin / hotel-manager checks and run with a fixed search_path.

CREATE OR REPLACE FUNCTION private.get_platform_usage()
RETURNS TABLE (
  hotel_id uuid,
  rooms_count bigint,
  active_users_count bigint,
  buildings_count bigint,
  building_tracking_available boolean,
  room_limit integer,
  user_limit integer,
  room_override boolean,
  user_override boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $platform_usage$
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'Super Administrateur requis'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    h.id,
    (SELECT count(*) FROM public.chambres AS room WHERE room.hotel_id = h.id),
    (SELECT count(*) FROM public.profiles AS profile WHERE profile.hotel_id = h.id AND profile.actif IS TRUE),
    NULL::bigint,
    FALSE,
    private.get_hotel_resource_limit(h.id, 'rooms'),
    private.get_hotel_resource_limit(h.id, 'users'),
    EXISTS (
      SELECT 1 FROM public.saas_limit_overrides AS override_row
      WHERE override_row.hotel_id = h.id AND override_row.resource_key = 'rooms'
        AND override_row.active IS TRUE AND override_row.starts_at <= now()
        AND (override_row.expires_at IS NULL OR override_row.expires_at > now())
    ),
    EXISTS (
      SELECT 1 FROM public.saas_limit_overrides AS override_row
      WHERE override_row.hotel_id = h.id AND override_row.resource_key = 'users'
        AND override_row.active IS TRUE AND override_row.starts_at <= now()
        AND (override_row.expires_at IS NULL OR override_row.expires_at > now())
    )
  FROM public.hotels AS h
  ORDER BY h.nom;
END;
$platform_usage$;

CREATE OR REPLACE FUNCTION private.get_my_hotel_capacity()
RETURNS TABLE (
  hotel_id uuid,
  rooms_count bigint,
  active_users_count bigint,
  room_limit integer,
  user_limit integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $hotel_capacity$
DECLARE
  target_hotel uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_permission('hotel_settings.read') THEN
    RAISE EXCEPTION 'Permission de consultation des limites refusée'
      USING ERRCODE = '42501';
  END IF;

  target_hotel := private.mon_hotel_id();
  IF target_hotel IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    target_hotel,
    (SELECT count(*) FROM public.chambres AS room WHERE room.hotel_id = target_hotel),
    (SELECT count(*) FROM public.profiles AS profile WHERE profile.hotel_id = target_hotel AND profile.actif IS TRUE),
    private.get_hotel_resource_limit(target_hotel, 'rooms'),
    private.get_hotel_resource_limit(target_hotel, 'users');
END;
$hotel_capacity$;

REVOKE ALL ON FUNCTION private.get_platform_usage() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.get_my_hotel_capacity() FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.get_platform_usage() TO authenticated;
GRANT EXECUTE ON FUNCTION private.get_my_hotel_capacity() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_platform_usage()
RETURNS TABLE (
  hotel_id uuid,
  rooms_count bigint,
  active_users_count bigint,
  buildings_count bigint,
  building_tracking_available boolean,
  room_limit integer,
  user_limit integer,
  room_override boolean,
  user_override boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $platform_usage_wrapper$
  SELECT * FROM private.get_platform_usage();
$platform_usage_wrapper$;

CREATE OR REPLACE FUNCTION public.get_my_hotel_capacity()
RETURNS TABLE (
  hotel_id uuid,
  rooms_count bigint,
  active_users_count bigint,
  room_limit integer,
  user_limit integer
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $hotel_capacity_wrapper$
  SELECT * FROM private.get_my_hotel_capacity();
$hotel_capacity_wrapper$;

REVOKE ALL ON FUNCTION public.get_platform_usage() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_hotel_capacity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_platform_usage() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_hotel_capacity() TO authenticated;
