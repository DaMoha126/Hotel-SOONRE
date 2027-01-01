ALTER TABLE public.hotels
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.hotels'::regclass
      AND conname='hotels_status_check'
  ) THEN
    ALTER TABLE public.hotels
      ADD CONSTRAINT hotels_status_check
      CHECK (status IN ('active','pending','suspended'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.saas_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  price numeric(14,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  currency text NOT NULL DEFAULT 'XOF',
  billing_interval text NOT NULL DEFAULT 'monthly'
    CHECK (billing_interval IN ('monthly','yearly')),
  max_rooms integer CHECK (max_rooms IS NULL OR max_rooms >= 0),
  max_users integer CHECK (max_users IS NULL OR max_users >= 0),
  max_buildings integer CHECK (max_buildings IS NULL OR max_buildings >= 0),
  features jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.hotel_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL UNIQUE REFERENCES public.hotels(id) ON DELETE CASCADE,
  plan_id uuid REFERENCES public.saas_plans(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'trial'
    CHECK (status IN ('trial','active','past_due','suspended','cancelled')),
  started_at timestamptz NOT NULL DEFAULT now(),
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.hotel_modules (
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  module_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  PRIMARY KEY (hotel_id,module_key),
  CONSTRAINT hotel_modules_key_check CHECK (
    module_key IN ('dashboard','messagerie','analyses','reservations','chambres','clients',
      'restauration','salles','magasins','stock','factures','caisse','depenses',
      'comptabilite','personnel','pointage','paie','rapports','audit','parametres')
  )
);

CREATE TABLE IF NOT EXISTS public.platform_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT 'null'::jsonb,
  description text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

ALTER TABLE public.saas_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.saas_plans, public.hotel_subscriptions,
  public.hotel_modules, public.platform_settings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.saas_plans,
  public.hotel_subscriptions, public.hotel_modules, public.platform_settings TO authenticated;

DROP POLICY IF EXISTS saas_plans_read ON public.saas_plans;
CREATE POLICY saas_plans_read ON public.saas_plans
  FOR SELECT TO authenticated
  USING (active OR (SELECT private.is_super_admin()));
DROP POLICY IF EXISTS saas_plans_manage ON public.saas_plans;
CREATE POLICY saas_plans_manage ON public.saas_plans
  FOR ALL TO authenticated
  USING ((SELECT private.is_super_admin()))
  WITH CHECK ((SELECT private.is_super_admin()));

DROP POLICY IF EXISTS hotel_subscriptions_read ON public.hotel_subscriptions;
CREATE POLICY hotel_subscriptions_read ON public.hotel_subscriptions
  FOR SELECT TO authenticated
  USING (
    (SELECT private.is_super_admin())
    OR hotel_id = (SELECT private.mon_hotel_id())
  );
DROP POLICY IF EXISTS hotel_subscriptions_manage ON public.hotel_subscriptions;
CREATE POLICY hotel_subscriptions_manage ON public.hotel_subscriptions
  FOR ALL TO authenticated
  USING ((SELECT private.is_super_admin()))
  WITH CHECK ((SELECT private.is_super_admin()));

DROP POLICY IF EXISTS hotel_modules_read ON public.hotel_modules;
CREATE POLICY hotel_modules_read ON public.hotel_modules
  FOR SELECT TO authenticated
  USING (
    (SELECT private.is_super_admin())
    OR hotel_id = (SELECT private.mon_hotel_id())
  );
DROP POLICY IF EXISTS hotel_modules_manage ON public.hotel_modules;
CREATE POLICY hotel_modules_manage ON public.hotel_modules
  FOR ALL TO authenticated
  USING ((SELECT private.is_super_admin()))
  WITH CHECK ((SELECT private.is_super_admin()));

DROP POLICY IF EXISTS platform_settings_manage ON public.platform_settings;
CREATE POLICY platform_settings_manage ON public.platform_settings
  FOR ALL TO authenticated
  USING ((SELECT private.is_super_admin()))
  WITH CHECK ((SELECT private.is_super_admin()));

CREATE OR REPLACE FUNCTION private.touch_platform_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  NEW.updated_at := now();
  IF TG_TABLE_NAME IN ('saas_plans','hotel_subscriptions','hotel_modules','platform_settings') THEN
    NEW.updated_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.touch_platform_updated_at() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.audit_platform_admin_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  old_json jsonb;
  new_json jsonb;
  row_json jsonb;
  target_hotel uuid;
  target_id text;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_super_admin() THEN
    IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;

  IF TG_OP <> 'INSERT' THEN old_json := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN new_json := to_jsonb(NEW); END IF;
  row_json := COALESCE(new_json,old_json);

  IF TG_TABLE_NAME='hotels' THEN
    target_hotel := NULLIF(row_json->>'id','')::uuid;
  ELSE
    target_hotel := NULLIF(row_json->>'hotel_id','')::uuid;
  END IF;
  target_id := COALESCE(row_json->>'id',row_json->>'key',row_json->>'hotel_id');

  INSERT INTO public.audit_events(
    hotel_id,actor,table_name,operation,entity_id,before_row,after_row
  ) VALUES (
    target_hotel,auth.uid(),TG_TABLE_NAME,TG_OP,target_id,old_json,new_json
  );

  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.audit_platform_admin_change() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['saas_plans','hotel_subscriptions','hotel_modules','platform_settings'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I_touch_updated_at ON public.%I',tbl,tbl);
    EXECUTE format('CREATE TRIGGER %I_touch_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.touch_platform_updated_at()',tbl,tbl);
    EXECUTE format('DROP TRIGGER IF EXISTS %I_audit_admin_change ON public.%I',tbl,tbl);
    EXECUTE format('CREATE TRIGGER %I_audit_admin_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.audit_platform_admin_change()',tbl,tbl);
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS hotels_audit_admin_change ON public.hotels;
CREATE TRIGGER hotels_audit_admin_change
  AFTER INSERT OR UPDATE OR DELETE ON public.hotels
  FOR EACH ROW EXECUTE FUNCTION private.audit_platform_admin_change();