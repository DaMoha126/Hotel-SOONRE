-- Real hotel building and floor registry, with room-level references.
CREATE TABLE public.hotel_buildings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  code text,
  description text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hotel_buildings_id_hotel_unique UNIQUE (id, hotel_id),
  CONSTRAINT hotel_buildings_name_unique UNIQUE (hotel_id, name),
  CONSTRAINT hotel_buildings_code_unique UNIQUE (hotel_id, code)
);

CREATE TABLE public.hotel_floors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  building_id uuid NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  level_number integer NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hotel_floors_building_hotel_fk
    FOREIGN KEY (building_id, hotel_id)
    REFERENCES public.hotel_buildings(id, hotel_id) ON DELETE CASCADE,
  CONSTRAINT hotel_floors_building_level_unique UNIQUE (building_id, level_number),
  CONSTRAINT hotel_floors_id_hotel_unique UNIQUE (id, hotel_id)
);

CREATE INDEX hotel_buildings_hotel_sort_idx
  ON public.hotel_buildings(hotel_id, sort_order, name);
CREATE INDEX hotel_floors_hotel_building_sort_idx
  ON public.hotel_floors(hotel_id, building_id, sort_order, level_number);

ALTER TABLE public.chambres
  ADD COLUMN building_id uuid,
  ADD COLUMN floor_id uuid;

-- Preserve existing bloc/etage values by translating them into real entities.
INSERT INTO public.hotel_buildings (hotel_id, name, code)
SELECT DISTINCT hotel_id,
       COALESCE(NULLIF(btrim(bloc), ''), 'Bâtiment principal'),
       NULL
FROM public.chambres
ON CONFLICT (hotel_id, name) DO NOTHING;

INSERT INTO public.hotel_floors (hotel_id, building_id, name, level_number, sort_order)
SELECT DISTINCT r.hotel_id, b.id,
       CASE WHEN COALESCE(r.etage, 0) = 0 THEN 'Rez-de-chaussée'
            WHEN r.etage < 0 THEN 'Sous-sol ' || abs(r.etage)::text
            ELSE 'Étage ' || r.etage::text END,
       COALESCE(r.etage, 0),
       COALESCE(r.etage, 0)
FROM public.chambres r
JOIN public.hotel_buildings b
  ON b.hotel_id = r.hotel_id
 AND b.name = COALESCE(NULLIF(btrim(r.bloc), ''), 'Bâtiment principal')
ON CONFLICT (building_id, level_number) DO NOTHING;

UPDATE public.chambres r
SET building_id = b.id,
    floor_id = f.id
FROM public.hotel_buildings b
JOIN public.hotel_floors f
  ON f.building_id = b.id
WHERE b.hotel_id = r.hotel_id
  AND b.name = COALESCE(NULLIF(btrim(r.bloc), ''), 'Bâtiment principal')
  AND f.level_number = COALESCE(r.etage, 0);

ALTER TABLE public.chambres
  ADD CONSTRAINT chambres_building_hotel_fk
    FOREIGN KEY (building_id, hotel_id)
    REFERENCES public.hotel_buildings(id, hotel_id) ON DELETE RESTRICT,
  ADD CONSTRAINT chambres_floor_hotel_fk
    FOREIGN KEY (floor_id, hotel_id)
    REFERENCES public.hotel_floors(id, hotel_id) ON DELETE RESTRICT;

CREATE INDEX chambres_building_idx ON public.chambres(building_id);
CREATE INDEX chambres_floor_idx ON public.chambres(floor_id);

CREATE OR REPLACE FUNCTION private.validate_room_building_floor()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  floor_building uuid;
BEGIN
  IF NEW.floor_id IS NULL AND NEW.building_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.building_id IS NULL OR NEW.floor_id IS NULL THEN
    RAISE EXCEPTION 'Un bâtiment et un étage doivent être sélectionnés ensemble'
      USING ERRCODE = '23514';
  END IF;
  SELECT f.building_id INTO floor_building
  FROM public.hotel_floors f
  WHERE f.id = NEW.floor_id AND f.hotel_id = NEW.hotel_id;
  IF floor_building IS NULL OR floor_building IS DISTINCT FROM NEW.building_id THEN
    RAISE EXCEPTION 'L’étage sélectionné ne dépend pas du bâtiment choisi'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER chambres_validate_building_floor
BEFORE INSERT OR UPDATE OF building_id, floor_id, hotel_id
ON public.chambres
FOR EACH ROW EXECUTE FUNCTION private.validate_room_building_floor();

ALTER TABLE public.hotel_buildings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_floors ENABLE ROW LEVEL SECURITY;

CREATE POLICY hotel_buildings_read ON public.hotel_buildings
FOR SELECT TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR (hotel_id = (SELECT private.mon_hotel_id())
      AND (SELECT private.has_permission('rooms.read')))
);
CREATE POLICY hotel_buildings_create ON public.hotel_buildings
FOR INSERT TO authenticated
WITH CHECK (
  (SELECT private.is_super_admin())
  OR (hotel_id = (SELECT private.mon_hotel_id())
      AND (SELECT private.has_permission('rooms.create')))
);
CREATE POLICY hotel_buildings_update ON public.hotel_buildings
FOR UPDATE TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR (hotel_id = (SELECT private.mon_hotel_id())
      AND (SELECT private.has_permission('rooms.update')))
)
WITH CHECK (
  (SELECT private.is_super_admin())
  OR (hotel_id = (SELECT private.mon_hotel_id())
      AND (SELECT private.has_permission('rooms.update')))
);
CREATE POLICY hotel_buildings_delete ON public.hotel_buildings
FOR DELETE TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR (hotel_id = (SELECT private.mon_hotel_id())
      AND (SELECT private.has_permission('rooms.delete')))
);

CREATE POLICY hotel_floors_read ON public.hotel_floors
FOR SELECT TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR (hotel_id = (SELECT private.mon_hotel_id())
      AND (SELECT private.has_permission('rooms.read')))
);
CREATE POLICY hotel_floors_create ON public.hotel_floors
FOR INSERT TO authenticated
WITH CHECK (
  (SELECT private.is_super_admin())
  OR (hotel_id = (SELECT private.mon_hotel_id())
      AND (SELECT private.has_permission('rooms.create')))
);
CREATE POLICY hotel_floors_update ON public.hotel_floors
FOR UPDATE TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR (hotel_id = (SELECT private.mon_hotel_id())
      AND (SELECT private.has_permission('rooms.update')))
)
WITH CHECK (
  (SELECT private.is_super_admin())
  OR (hotel_id = (SELECT private.mon_hotel_id())
      AND (SELECT private.has_permission('rooms.update')))
);
CREATE POLICY hotel_floors_delete ON public.hotel_floors
FOR DELETE TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR (hotel_id = (SELECT private.mon_hotel_id())
      AND (SELECT private.has_permission('rooms.delete')))
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hotel_buildings, public.hotel_floors TO authenticated;
REVOKE ALL ON public.hotel_buildings, public.hotel_floors FROM anon;

CREATE OR REPLACE FUNCTION private.get_platform_usage()
RETURNS TABLE(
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
AS $function$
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
    (SELECT count(*) FROM public.hotel_buildings AS building WHERE building.hotel_id = h.id AND building.is_active IS TRUE),
    TRUE,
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
$function$;

REVOKE ALL ON FUNCTION private.get_platform_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_platform_usage() TO authenticated;
