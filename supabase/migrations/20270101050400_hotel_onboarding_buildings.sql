-- Atomic hotel onboarding with an optional initial building/floor layout.
CREATE OR REPLACE FUNCTION public.creer_hotel_configure(
  p_nom text,
  p_ville text,
  p_buildings jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  hotel public.hotels%ROWTYPE;
  clean_name text := btrim(p_nom);
  clean_city text := btrim(p_ville);
  building_item jsonb;
  floor_item jsonb;
  building_id uuid;
  building_name text;
  floor_name text;
  floor_level integer;
  building_total integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'Création réservée au Super Administrateur actif' USING ERRCODE='42501';
  END IF;
  IF clean_name IS NULL OR char_length(clean_name) NOT BETWEEN 1 AND 120
     OR clean_city IS NULL OR char_length(clean_city) NOT BETWEEN 1 AND 80
     OR clean_name ~ '[[:cntrl:]]' OR clean_city ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Nom ou ville invalide' USING ERRCODE='23514';
  END IF;
  IF p_buildings IS NULL OR jsonb_typeof(p_buildings) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Configuration des bâtiments invalide' USING ERRCODE='23514';
  END IF;
  IF jsonb_array_length(p_buildings) > 30 THEN
    RAISE EXCEPTION '30 bâtiments maximum lors de la création' USING ERRCODE='23514';
  END IF;

  -- Validate the complete structure sequentially; malformed JSON never reaches casts.
  FOR building_item IN SELECT value FROM jsonb_array_elements(p_buildings) LOOP
    IF jsonb_typeof(building_item) IS DISTINCT FROM 'object'
       OR length(btrim(coalesce(building_item->>'name',''))) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Chaque bâtiment doit avoir un nom valide' USING ERRCODE='23514';
    END IF;
    IF jsonb_typeof(building_item->'floors') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Les étages doivent être fournis sous forme de liste' USING ERRCODE='23514';
    END IF;
    IF jsonb_array_length(building_item->'floors') NOT BETWEEN 1 AND 100 THEN
      RAISE EXCEPTION 'Chaque bâtiment doit avoir entre 1 et 100 étages' USING ERRCODE='23514';
    END IF;
    IF length(coalesce(building_item->>'code','')) > 30
       OR length(coalesce(building_item->>'description','')) > 500 THEN
      RAISE EXCEPTION 'Code ou description du bâtiment trop long' USING ERRCODE='23514';
    END IF;
    FOR floor_item IN SELECT value FROM jsonb_array_elements(building_item->'floors') LOOP
      IF jsonb_typeof(floor_item) IS DISTINCT FROM 'object'
         OR length(btrim(coalesce(floor_item->>'name',''))) NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'Chaque étage doit avoir un nom valide' USING ERRCODE='23514';
      END IF;
      IF coalesce(floor_item->>'level_number','') !~ '^-?[0-9]+$' THEN
        RAISE EXCEPTION 'Le niveau numérique de chaque étage est obligatoire' USING ERRCODE='23514';
      END IF;
      floor_level := (floor_item->>'level_number')::integer;
      IF floor_level NOT BETWEEN -5 AND 200 THEN
        RAISE EXCEPTION 'Le niveau numérique doit être compris entre -5 et 200' USING ERRCODE='23514';
      END IF;
    END LOOP;
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(building_item->'floors') f
      GROUP BY (f->>'level_number')::integer HAVING count(*) > 1
    ) THEN
      RAISE EXCEPTION 'Un bâtiment ne peut pas avoir deux étages au même niveau numérique' USING ERRCODE='23514';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_buildings) b
    GROUP BY lower(btrim(b->>'name')) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Les noms des bâtiments doivent être uniques' USING ERRCODE='23514';
  END IF;

  -- A retry after a lost response never overwrites an existing hotel layout.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    pg_catalog.jsonb_build_array(lower(clean_name),lower(clean_city))::text,0
  ));
  SELECT * INTO hotel FROM public.hotels h
  WHERE lower(btrim(h.nom))=lower(clean_name)
    AND lower(btrim(coalesce(h.ville,'')))=lower(clean_city)
  ORDER BY h.created_at,h.id LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('id',hotel.id,'nom',hotel.nom,'ville',hotel.ville,'created',false);
  END IF;

  INSERT INTO public.hotels(nom,ville) VALUES(clean_name,clean_city) RETURNING * INTO hotel;
  INSERT INTO public.app_collections(id,hotel_id,name,data)
  VALUES(hotel.id::text||':config',hotel.id,'config',
    jsonb_build_object('nom',clean_name,'raison',clean_name,'ville',clean_city,
      'adresse','','tel','','email','','site','','nif','','rccm','','agrement','','bcb',''));

  FOR building_item IN SELECT value FROM jsonb_array_elements(p_buildings) LOOP
    building_name := btrim(building_item->>'name');
    INSERT INTO public.hotel_buildings(hotel_id,name,code,description)
    VALUES(hotel.id,building_name,nullif(btrim(building_item->>'code'),''),nullif(btrim(building_item->>'description'),''))
    RETURNING id INTO building_id;
    FOR floor_item IN SELECT value FROM jsonb_array_elements(building_item->'floors') LOOP
      floor_name := btrim(floor_item->>'name');
      floor_level := (floor_item->>'level_number')::integer;
      INSERT INTO public.hotel_floors(hotel_id,building_id,name,level_number,sort_order)
      VALUES(hotel.id,building_id,floor_name,floor_level,floor_level);
    END LOOP;
    building_total := building_total + 1;
  END LOOP;

  RETURN jsonb_build_object('id',hotel.id,'nom',hotel.nom,'ville',hotel.ville,
    'created',true,'buildings_created',building_total);
END;
$function$;

REVOKE ALL ON FUNCTION public.creer_hotel_configure(text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.creer_hotel_configure(text,text,jsonb) TO authenticated;
COMMENT ON FUNCTION public.creer_hotel_configure(text,text,jsonb) IS
  'Super Admin only. Atomically creates a hotel and its optional initial building/floor structure. Identical retries do not overwrite existing hotel data.';
