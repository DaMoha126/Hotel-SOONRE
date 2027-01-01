-- Extend SaaS usage accounting and enforcement to the real building registry.
ALTER TABLE public.saas_limit_overrides
  DROP CONSTRAINT IF EXISTS saas_limit_overrides_resource_key_check,
  ADD CONSTRAINT saas_limit_overrides_resource_key_check
    CHECK (resource_key IN ('rooms','users','buildings'));

ALTER TABLE private.saas_usage_counters
  DROP CONSTRAINT IF EXISTS saas_usage_counters_resource_key_check,
  ADD CONSTRAINT saas_usage_counters_resource_key_check
    CHECK (resource_key IN ('rooms','users','buildings'));

CREATE OR REPLACE FUNCTION private.get_hotel_resource_limit(p_hotel_id uuid, p_resource_key text)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  override_row public.saas_limit_overrides%ROWTYPE;
  configured_limit integer;
BEGIN
  IF p_hotel_id IS NULL OR p_resource_key NOT IN ('rooms','users','buildings') THEN
    RETURN NULL;
  END IF;

  SELECT * INTO override_row
  FROM public.saas_limit_overrides
  WHERE hotel_id = p_hotel_id
    AND resource_key = p_resource_key
    AND active IS TRUE
    AND starts_at <= now()
    AND (expires_at IS NULL OR expires_at > now())
  LIMIT 1;

  IF FOUND THEN
    RETURN override_row.limit_value;
  END IF;

  SELECT CASE p_resource_key
    WHEN 'rooms' THEN plan.max_rooms
    WHEN 'users' THEN plan.max_users
    WHEN 'buildings' THEN plan.max_buildings
    ELSE NULL
  END
  INTO configured_limit
  FROM public.hotel_subscriptions AS subscription
  JOIN public.saas_plans AS plan ON plan.id = subscription.plan_id
  WHERE subscription.hotel_id = p_hotel_id
    AND subscription.status IN ('trial','active')
    AND (subscription.trial_ends_at IS NULL OR subscription.trial_ends_at > now())
    AND (subscription.current_period_end IS NULL OR subscription.current_period_end > now())
    AND plan.active IS TRUE
    AND plan.features->>'commercial_status' IS DISTINCT FROM 'draft'
  ORDER BY subscription.updated_at DESC
  LIMIT 1;

  RETURN configured_limit;
END;
$function$;
REVOKE ALL ON FUNCTION private.get_hotel_resource_limit(uuid,text) FROM PUBLIC, anon, authenticated;

-- Backfill the third resource counter from active buildings only.
INSERT INTO private.saas_usage_counters (hotel_id, resource_key, usage_count)
SELECT hotel_id, 'buildings', count(*)
FROM public.hotel_buildings
WHERE is_active IS TRUE
GROUP BY hotel_id
ON CONFLICT (hotel_id, resource_key) DO UPDATE
SET usage_count = EXCLUDED.usage_count, updated_at = now();

INSERT INTO private.saas_usage_counters (hotel_id, resource_key, usage_count)
SELECT h.id, 'buildings', 0
FROM public.hotels h
ON CONFLICT (hotel_id, resource_key) DO NOTHING;

CREATE OR REPLACE FUNCTION private.provision_hotel_usage_counters()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  INSERT INTO private.saas_usage_counters (hotel_id, resource_key, usage_count)
  VALUES (NEW.id, 'rooms', 0), (NEW.id, 'users', 0), (NEW.id, 'buildings', 0)
  ON CONFLICT (hotel_id, resource_key) DO NOTHING;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.provision_hotel_usage_counters() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.track_hotel_resource_usage()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_resource_key text;
  old_hotel uuid;
  new_hotel uuid;
  old_counted boolean := false;
  new_counted boolean := false;
  configured_limit integer;
BEGIN
  IF TG_TABLE_NAME = 'chambres' THEN
    v_resource_key := 'rooms';
    IF TG_OP <> 'INSERT' THEN
      old_hotel := OLD.hotel_id;
      old_counted := OLD.hotel_id IS NOT NULL;
    END IF;
    IF TG_OP <> 'DELETE' THEN
      new_hotel := NEW.hotel_id;
      new_counted := NEW.hotel_id IS NOT NULL;
    END IF;
  ELSIF TG_TABLE_NAME = 'profiles' THEN
    v_resource_key := 'users';
    IF TG_OP <> 'INSERT' THEN
      old_hotel := OLD.hotel_id;
      old_counted := OLD.hotel_id IS NOT NULL AND OLD.actif IS TRUE;
    END IF;
    IF TG_OP <> 'DELETE' THEN
      new_hotel := NEW.hotel_id;
      new_counted := NEW.hotel_id IS NOT NULL AND NEW.actif IS TRUE;
    END IF;
  ELSIF TG_TABLE_NAME = 'hotel_buildings' THEN
    v_resource_key := 'buildings';
    IF TG_OP <> 'INSERT' THEN
      old_hotel := OLD.hotel_id;
      old_counted := OLD.hotel_id IS NOT NULL AND OLD.is_active IS TRUE;
    END IF;
    IF TG_OP <> 'DELETE' THEN
      new_hotel := NEW.hotel_id;
      new_counted := NEW.hotel_id IS NOT NULL AND NEW.is_active IS TRUE;
    END IF;
  ELSE
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;

  IF old_counted AND (NOT new_counted OR old_hotel IS DISTINCT FROM new_hotel) THEN
    UPDATE private.saas_usage_counters
    SET usage_count = greatest(usage_count - 1, 0), updated_at = now()
    WHERE hotel_id = old_hotel AND resource_key = v_resource_key;
  END IF;

  IF new_counted AND (NOT old_counted OR old_hotel IS DISTINCT FROM new_hotel) THEN
    configured_limit := private.get_hotel_resource_limit(new_hotel, v_resource_key);
    INSERT INTO private.saas_usage_counters (hotel_id, resource_key, usage_count)
    VALUES (new_hotel, v_resource_key, 0)
    ON CONFLICT (hotel_id, resource_key) DO NOTHING;

    UPDATE private.saas_usage_counters
    SET usage_count = usage_count + 1, updated_at = now()
    WHERE hotel_id = new_hotel
      AND resource_key = v_resource_key
      AND (configured_limit IS NULL OR usage_count < configured_limit);

    IF NOT FOUND THEN
      RAISE EXCEPTION 'SAAS_LIMIT_EXCEEDED:%:limit=%',
        v_resource_key, configured_limit
        USING ERRCODE = '23514',
              HINT = 'Ask the platform administrator to review the hotel plan or create an audited temporary exception.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$function$;
REVOKE ALL ON FUNCTION private.track_hotel_resource_usage() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS hotel_buildings_track_saas_usage ON public.hotel_buildings;
CREATE TRIGGER hotel_buildings_track_saas_usage
BEFORE INSERT OR DELETE OR UPDATE OF hotel_id, is_active ON public.hotel_buildings
FOR EACH ROW EXECUTE FUNCTION private.track_hotel_resource_usage();

DROP TRIGGER IF EXISTS hotel_buildings_audit_admin_change ON public.hotel_buildings;
CREATE TRIGGER hotel_buildings_audit_admin_change
AFTER INSERT OR UPDATE OR DELETE ON public.hotel_buildings
FOR EACH ROW EXECUTE FUNCTION private.audit_platform_admin_change();

DROP TRIGGER IF EXISTS hotel_floors_audit_admin_change ON public.hotel_floors;
CREATE TRIGGER hotel_floors_audit_admin_change
AFTER INSERT OR UPDATE OR DELETE ON public.hotel_floors
FOR EACH ROW EXECUTE FUNCTION private.audit_platform_admin_change();

-- Recreate the private and public RPC signatures to expose building quota details.
DROP FUNCTION IF EXISTS public.get_platform_usage();
DROP FUNCTION IF EXISTS private.get_platform_usage();

CREATE FUNCTION private.get_platform_usage()
RETURNS TABLE(
  hotel_id uuid,
  rooms_count bigint,
  active_users_count bigint,
  buildings_count bigint,
  building_tracking_available boolean,
  room_limit integer,
  user_limit integer,
  building_limit integer,
  room_override boolean,
  user_override boolean,
  building_override boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'Super Administrateur requis' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT
    h.id,
    (SELECT count(*) FROM public.chambres r WHERE r.hotel_id = h.id),
    (SELECT count(*) FROM public.profiles p WHERE p.hotel_id = h.id AND p.actif IS TRUE),
    (SELECT count(*) FROM public.hotel_buildings b WHERE b.hotel_id = h.id AND b.is_active IS TRUE),
    TRUE,
    private.get_hotel_resource_limit(h.id,'rooms'),
    private.get_hotel_resource_limit(h.id,'users'),
    private.get_hotel_resource_limit(h.id,'buildings'),
    EXISTS (SELECT 1 FROM public.saas_limit_overrides o WHERE o.hotel_id=h.id AND o.resource_key='rooms' AND o.active IS TRUE AND o.starts_at<=now() AND (o.expires_at IS NULL OR o.expires_at>now())),
    EXISTS (SELECT 1 FROM public.saas_limit_overrides o WHERE o.hotel_id=h.id AND o.resource_key='users' AND o.active IS TRUE AND o.starts_at<=now() AND (o.expires_at IS NULL OR o.expires_at>now())),
    EXISTS (SELECT 1 FROM public.saas_limit_overrides o WHERE o.hotel_id=h.id AND o.resource_key='buildings' AND o.active IS TRUE AND o.starts_at<=now() AND (o.expires_at IS NULL OR o.expires_at>now()))
  FROM public.hotels h
  ORDER BY h.nom;
END;
$function$;
REVOKE ALL ON FUNCTION private.get_platform_usage() FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.get_platform_usage() TO authenticated;

CREATE FUNCTION public.get_platform_usage()
RETURNS TABLE(
  hotel_id uuid,
  rooms_count bigint,
  active_users_count bigint,
  buildings_count bigint,
  building_tracking_available boolean,
  room_limit integer,
  user_limit integer,
  building_limit integer,
  room_override boolean,
  user_override boolean,
  building_override boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT * FROM private.get_platform_usage();
$function$;
REVOKE ALL ON FUNCTION public.get_platform_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_platform_usage() TO authenticated;

COMMENT ON TABLE public.saas_limit_overrides IS
  'Audited Super Admin exceptions for hotel room, active-user, and active-building caps. A NULL limit_value means unlimited while the override is active.';
COMMENT ON FUNCTION private.get_platform_usage() IS
  'Super Admin only. Returns live room, active-user, and active-building consumption and configured quota data.';


-- Expose building usage and quota to hotel managers through the same protected RPC.
DROP FUNCTION IF EXISTS public.get_my_hotel_capacity();
DROP FUNCTION IF EXISTS private.get_my_hotel_capacity();

CREATE FUNCTION private.get_my_hotel_capacity()
RETURNS TABLE(
  hotel_id uuid,
  rooms_count bigint,
  active_users_count bigint,
  buildings_count bigint,
  room_limit integer,
  user_limit integer,
  building_limit integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  target_hotel uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_permission('hotel_settings.read') THEN
    RAISE EXCEPTION 'Permission de consultation des limites refusée' USING ERRCODE = '42501';
  END IF;
  target_hotel := private.mon_hotel_id();
  IF target_hotel IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT
    target_hotel,
    (SELECT count(*) FROM public.chambres r WHERE r.hotel_id=target_hotel),
    (SELECT count(*) FROM public.profiles p WHERE p.hotel_id=target_hotel AND p.actif IS TRUE),
    (SELECT count(*) FROM public.hotel_buildings b WHERE b.hotel_id=target_hotel AND b.is_active IS TRUE),
    private.get_hotel_resource_limit(target_hotel,'rooms'),
    private.get_hotel_resource_limit(target_hotel,'users'),
    private.get_hotel_resource_limit(target_hotel,'buildings');
END;
$function$;
REVOKE ALL ON FUNCTION private.get_my_hotel_capacity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.get_my_hotel_capacity() TO authenticated;

CREATE FUNCTION public.get_my_hotel_capacity()
RETURNS TABLE(
  hotel_id uuid,
  rooms_count bigint,
  active_users_count bigint,
  buildings_count bigint,
  room_limit integer,
  user_limit integer,
  building_limit integer
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT * FROM private.get_my_hotel_capacity();
$function$;
REVOKE ALL ON FUNCTION public.get_my_hotel_capacity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_hotel_capacity() TO authenticated;
