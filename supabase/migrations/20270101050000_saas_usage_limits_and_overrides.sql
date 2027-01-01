-- SaaS usage measurement, audited overrides, and server-side room/user caps.
-- No commercial plans, prices, subscriptions, or quotas are seeded by this migration.

CREATE TABLE IF NOT EXISTS public.saas_limit_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  resource_key text NOT NULL CHECK (resource_key IN ('rooms','users')),
  limit_value integer CHECK (limit_value IS NULL OR limit_value >= 0),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 5 AND 500),
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT saas_limit_overrides_expiry_check CHECK (expires_at IS NULL OR expires_at > starts_at),
  CONSTRAINT saas_limit_overrides_hotel_resource_unique UNIQUE (hotel_id, resource_key)
);

CREATE INDEX IF NOT EXISTS saas_limit_overrides_active_idx
  ON public.saas_limit_overrides (hotel_id, resource_key, active, expires_at);

ALTER TABLE public.saas_limit_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.saas_limit_overrides FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.saas_limit_overrides TO authenticated;

DROP POLICY IF EXISTS saas_limit_overrides_super_admin_all ON public.saas_limit_overrides;
CREATE POLICY saas_limit_overrides_super_admin_all
  ON public.saas_limit_overrides
  FOR ALL TO authenticated
  USING ((SELECT private.is_super_admin()))
  WITH CHECK ((SELECT private.is_super_admin()));

CREATE OR REPLACE FUNCTION private.get_hotel_resource_limit(p_hotel_id uuid, p_resource_key text)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  override_row public.saas_limit_overrides%ROWTYPE;
  configured_limit integer;
BEGIN
  IF p_hotel_id IS NULL OR p_resource_key NOT IN ('rooms','users') THEN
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
$$;

REVOKE ALL ON FUNCTION private.get_hotel_resource_limit(uuid,text) FROM PUBLIC, anon, authenticated;

-- Maintain counters transactionally. The atomic UPDATE below serializes concurrent
-- inserts per hotel/resource and avoids snapshot races around advisory locks.
CREATE TABLE IF NOT EXISTS private.saas_usage_counters (
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  resource_key text NOT NULL CHECK (resource_key IN ('rooms','users')),
  usage_count bigint NOT NULL DEFAULT 0 CHECK (usage_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hotel_id, resource_key)
);
ALTER TABLE private.saas_usage_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.saas_usage_counters FROM PUBLIC, anon, authenticated;

INSERT INTO private.saas_usage_counters (hotel_id, resource_key, usage_count)
SELECT hotel_id, 'rooms', count(*) FROM public.chambres GROUP BY hotel_id
ON CONFLICT (hotel_id, resource_key) DO UPDATE
SET usage_count = EXCLUDED.usage_count, updated_at = now();

INSERT INTO private.saas_usage_counters (hotel_id, resource_key, usage_count)
SELECT hotel_id, 'users', count(*) FROM public.profiles
WHERE actif IS TRUE AND hotel_id IS NOT NULL GROUP BY hotel_id
ON CONFLICT (hotel_id, resource_key) DO UPDATE
SET usage_count = EXCLUDED.usage_count, updated_at = now();

INSERT INTO private.saas_usage_counters (hotel_id, resource_key, usage_count)
SELECT h.id, resource.resource_key, 0
FROM public.hotels AS h
CROSS JOIN (VALUES ('rooms'),('users')) AS resource(resource_key)
ON CONFLICT (hotel_id, resource_key) DO NOTHING;

CREATE OR REPLACE FUNCTION private.provision_hotel_usage_counters()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO private.saas_usage_counters (hotel_id, resource_key, usage_count)
  VALUES (NEW.id, 'rooms', 0), (NEW.id, 'users', 0)
  ON CONFLICT (hotel_id, resource_key) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.provision_hotel_usage_counters() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS hotels_provision_usage_counters ON public.hotels;
CREATE TRIGGER hotels_provision_usage_counters
AFTER INSERT ON public.hotels
FOR EACH ROW EXECUTE FUNCTION private.provision_hotel_usage_counters();

CREATE OR REPLACE FUNCTION private.track_hotel_resource_usage()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;
REVOKE ALL ON FUNCTION private.track_hotel_resource_usage() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS chambres_enforce_saas_room_limit ON public.chambres;
DROP TRIGGER IF EXISTS profiles_enforce_saas_user_limit ON public.profiles;
DROP TRIGGER IF EXISTS chambres_track_saas_usage ON public.chambres;
DROP TRIGGER IF EXISTS chambres_track_saas_usage_update ON public.chambres;
DROP TRIGGER IF EXISTS profiles_track_saas_usage ON public.profiles;
DROP TRIGGER IF EXISTS profiles_track_saas_usage_update ON public.profiles;

CREATE TRIGGER chambres_track_saas_usage
BEFORE INSERT OR DELETE ON public.chambres
FOR EACH ROW EXECUTE FUNCTION private.track_hotel_resource_usage();
CREATE TRIGGER chambres_track_saas_usage_update
BEFORE UPDATE OF hotel_id ON public.chambres
FOR EACH ROW EXECUTE FUNCTION private.track_hotel_resource_usage();

CREATE TRIGGER profiles_track_saas_usage
BEFORE INSERT OR DELETE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION private.track_hotel_resource_usage();
CREATE TRIGGER profiles_track_saas_usage_update
BEFORE UPDATE OF hotel_id, actif ON public.profiles
FOR EACH ROW EXECUTE FUNCTION private.track_hotel_resource_usage();

DROP TRIGGER IF EXISTS saas_limit_overrides_audit_admin_change ON public.saas_limit_overrides;
CREATE TRIGGER saas_limit_overrides_audit_admin_change
AFTER INSERT OR UPDATE OR DELETE ON public.saas_limit_overrides
FOR EACH ROW EXECUTE FUNCTION private.audit_platform_admin_change();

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
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;

REVOKE ALL ON FUNCTION public.get_platform_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_platform_usage() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_hotel_capacity()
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
AS $capacity$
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
$capacity$;

REVOKE ALL ON FUNCTION public.get_my_hotel_capacity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_hotel_capacity() TO authenticated;

COMMENT ON TABLE public.saas_limit_overrides IS
  'Audited Super Admin exceptions for hotel room/user caps. A NULL limit_value means unlimited while the override is active. Buildings are intentionally excluded until a dedicated building registry exists.';
COMMENT ON FUNCTION public.get_platform_usage() IS
  'Super Admin only. Returns live room and active-user consumption. Building counts remain unavailable until a dedicated building registry exists.';
