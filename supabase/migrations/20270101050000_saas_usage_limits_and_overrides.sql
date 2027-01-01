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

CREATE OR REPLACE FUNCTION private.enforce_hotel_resource_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  target_hotel uuid;
  resource_key text;
  configured_limit integer;
  current_usage bigint;
BEGIN
  IF TG_TABLE_NAME = 'chambres' THEN
    target_hotel := NEW.hotel_id;
    resource_key := 'rooms';
    IF TG_OP = 'UPDATE' AND OLD.hotel_id IS NOT DISTINCT FROM NEW.hotel_id THEN
      RETURN NEW;
    END IF;
  ELSIF TG_TABLE_NAME = 'profiles' THEN
    target_hotel := NEW.hotel_id;
    resource_key := 'users';
    IF NEW.actif IS NOT TRUE THEN
      RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE'
       AND OLD.actif IS TRUE
       AND OLD.hotel_id IS NOT DISTINCT FROM NEW.hotel_id THEN
      RETURN NEW;
    END IF;
  ELSE
    RETURN NEW;
  END IF;

  IF target_hotel IS NULL THEN
    RETURN NEW;
  END IF;

  -- Serialize concurrent creates for the same hotel/resource to prevent cap races.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(target_hotel::text || ':' || resource_key, 0)
  );

  configured_limit := private.get_hotel_resource_limit(target_hotel, resource_key);
  IF configured_limit IS NULL THEN
    RETURN NEW;
  END IF;

  IF resource_key = 'rooms' THEN
    SELECT count(*) INTO current_usage
    FROM public.chambres
    WHERE hotel_id = target_hotel
      AND (TG_OP <> 'UPDATE' OR id <> NEW.id);
  ELSE
    SELECT count(*) INTO current_usage
    FROM public.profiles
    WHERE hotel_id = target_hotel
      AND actif IS TRUE
      AND (TG_OP <> 'UPDATE' OR id <> NEW.id);
  END IF;

  IF current_usage >= configured_limit THEN
    RAISE EXCEPTION 'SAAS_LIMIT_EXCEEDED:%:limit=%:current=%',
      resource_key, configured_limit, current_usage
      USING ERRCODE = '23514',
            HINT = 'Ask the platform administrator to review the hotel plan or create an audited temporary exception.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_hotel_resource_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS chambres_enforce_saas_room_limit ON public.chambres;
CREATE TRIGGER chambres_enforce_saas_room_limit
BEFORE INSERT OR UPDATE OF hotel_id ON public.chambres
FOR EACH ROW EXECUTE FUNCTION private.enforce_hotel_resource_limit();

DROP TRIGGER IF EXISTS profiles_enforce_saas_user_limit ON public.profiles;
CREATE TRIGGER profiles_enforce_saas_user_limit
BEFORE INSERT OR UPDATE OF hotel_id, actif ON public.profiles
FOR EACH ROW EXECUTE FUNCTION private.enforce_hotel_resource_limit();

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

COMMENT ON TABLE public.saas_limit_overrides IS
  'Audited Super Admin exceptions for hotel room/user caps. A NULL limit_value means unlimited while the override is active. Buildings are intentionally excluded until a dedicated building registry exists.';
COMMENT ON FUNCTION public.get_platform_usage() IS
  'Super Admin only. Returns live room and active-user consumption. Building counts remain unavailable until a dedicated building registry exists.';
