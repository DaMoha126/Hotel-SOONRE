-- Customer portal, published hotel listings and reservation requests.
-- Additive only: existing hotel and reservation records are not rewritten.

CREATE TABLE IF NOT EXISTS public.hotel_public_profiles (
  hotel_id uuid PRIMARY KEY REFERENCES public.hotels(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE,
  public_name text NOT NULL,
  description text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  contact_email text NOT NULL DEFAULT '',
  website_url text NOT NULL DEFAULT '',
  cover_image_url text NOT NULL DEFAULT '',
  is_published boolean NOT NULL DEFAULT false,
  booking_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT hotel_public_profiles_slug_check CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) BETWEEN 3 AND 80),
  CONSTRAINT hotel_public_profiles_name_check CHECK (length(btrim(public_name)) BETWEEN 2 AND 120),
  CONSTRAINT hotel_public_profiles_description_check CHECK (length(description) <= 3000),
  CONSTRAINT hotel_public_profiles_website_check CHECK (website_url = '' OR website_url ~ '^https://'),
  CONSTRAINT hotel_public_profiles_cover_check CHECK (cover_image_url = '' OR cover_image_url ~ '^https://'),
  CONSTRAINT hotel_public_profiles_booking_check CHECK (NOT booking_enabled OR is_published)
);

CREATE TABLE IF NOT EXISTS public.hotel_customer_accounts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hotel_customer_accounts_name_check CHECK (length(btrim(full_name)) BETWEEN 2 AND 120),
  CONSTRAINT hotel_customer_accounts_phone_check CHECK (length(phone) <= 40)
);

CREATE TABLE IF NOT EXISTS public.hotel_booking_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  customer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_phone text NOT NULL DEFAULT '',
  room_type text NOT NULL,
  arrival date NOT NULL,
  departure date NOT NULL,
  guests integer NOT NULL,
  message text NOT NULL DEFAULT '',
  estimated_amount numeric(14,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  manager_note text NOT NULL DEFAULT '',
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hotel_booking_requests_dates_check CHECK (departure > arrival),
  CONSTRAINT hotel_booking_requests_guests_check CHECK (guests BETWEEN 1 AND 20),
  CONSTRAINT hotel_booking_requests_amount_check CHECK (estimated_amount >= 0),
  CONSTRAINT hotel_booking_requests_status_check CHECK (status IN ('pending','contacted','rejected','cancelled')),
  CONSTRAINT hotel_booking_requests_room_type_check CHECK (length(btrim(room_type)) BETWEEN 1 AND 120),
  CONSTRAINT hotel_booking_requests_message_check CHECK (length(message) <= 1000),
  CONSTRAINT hotel_booking_requests_manager_note_check CHECK (length(manager_note) <= 1000)
);

CREATE INDEX IF NOT EXISTS hotel_booking_requests_hotel_status_created_idx
  ON public.hotel_booking_requests(hotel_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS hotel_booking_requests_customer_created_idx
  ON public.hotel_booking_requests(customer_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS hotel_booking_requests_room_dates_idx
  ON public.hotel_booking_requests(hotel_id,room_type,arrival,departure);

ALTER TABLE public.hotel_public_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_customer_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_booking_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.hotel_public_profiles FROM anon;
REVOKE ALL ON TABLE public.hotel_customer_accounts FROM anon;
REVOKE ALL ON TABLE public.hotel_booking_requests FROM anon;
REVOKE ALL ON TABLE public.hotel_public_profiles FROM authenticated;
REVOKE ALL ON TABLE public.hotel_customer_accounts FROM authenticated;
REVOKE ALL ON TABLE public.hotel_booking_requests FROM authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE public.hotel_public_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.hotel_customer_accounts TO authenticated;
GRANT SELECT ON TABLE public.hotel_booking_requests TO authenticated;

DROP POLICY IF EXISTS hotel_public_profiles_read ON public.hotel_public_profiles;
CREATE POLICY hotel_public_profiles_read ON public.hotel_public_profiles
FOR SELECT TO authenticated
USING (
  (is_published AND EXISTS (
    SELECT 1 FROM public.hotels h WHERE h.id=hotel_public_profiles.hotel_id AND h.status='active'
  ))
  OR (SELECT private.is_super_admin())
  OR (
    hotel_id=(SELECT private.mon_hotel_id())
    AND (
      (SELECT private.has_permission('hotel_settings.read'))
      OR (SELECT private.has_permission('hotel_settings.update'))
    )
  )
);

DROP POLICY IF EXISTS hotel_public_profiles_insert ON public.hotel_public_profiles;
CREATE POLICY hotel_public_profiles_insert ON public.hotel_public_profiles
FOR INSERT TO authenticated
WITH CHECK (
  (SELECT private.is_super_admin())
  OR (
    hotel_id=(SELECT private.mon_hotel_id())
    AND (SELECT private.has_permission('hotel_settings.update'))
  )
);

DROP POLICY IF EXISTS hotel_public_profiles_update ON public.hotel_public_profiles;
CREATE POLICY hotel_public_profiles_update ON public.hotel_public_profiles
FOR UPDATE TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR (
    hotel_id=(SELECT private.mon_hotel_id())
    AND (SELECT private.has_permission('hotel_settings.update'))
  )
)
WITH CHECK (
  (SELECT private.is_super_admin())
  OR (
    hotel_id=(SELECT private.mon_hotel_id())
    AND (SELECT private.has_permission('hotel_settings.update'))
  )
);

DROP POLICY IF EXISTS hotel_customer_accounts_read_own ON public.hotel_customer_accounts;
CREATE POLICY hotel_customer_accounts_read_own ON public.hotel_customer_accounts
FOR SELECT TO authenticated USING (user_id=(SELECT auth.uid()));

DROP POLICY IF EXISTS hotel_customer_accounts_insert_own ON public.hotel_customer_accounts;
CREATE POLICY hotel_customer_accounts_insert_own ON public.hotel_customer_accounts
FOR INSERT TO authenticated WITH CHECK (user_id=(SELECT auth.uid()));

DROP POLICY IF EXISTS hotel_customer_accounts_update_own ON public.hotel_customer_accounts;
CREATE POLICY hotel_customer_accounts_update_own ON public.hotel_customer_accounts
FOR UPDATE TO authenticated
USING (user_id=(SELECT auth.uid()))
WITH CHECK (user_id=(SELECT auth.uid()));

DROP POLICY IF EXISTS hotel_booking_requests_read_own_or_hotel ON public.hotel_booking_requests;
CREATE POLICY hotel_booking_requests_read_own_or_hotel ON public.hotel_booking_requests
FOR SELECT TO authenticated
USING (
  customer_user_id=(SELECT auth.uid())
  OR (SELECT private.is_super_admin())
  OR (
    hotel_id=(SELECT private.mon_hotel_id())
    AND (SELECT private.has_permission('bookings.read'))
  )
);

CREATE OR REPLACE FUNCTION private.provision_hotel_public_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  base_slug text;
BEGIN
  base_slug:=lower(regexp_replace(
    translate(coalesce(NEW.nom,'hotel'),
      'ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖòóôõöÙÚÛÜùúûüÝýÿ',
      'AAAAAAaaaaaaCcEEEEeeeeIIIIiiiiNnOOOOOoooooUUUUuuuuYyy'),
    '[^a-zA-Z0-9]+','-','g'));
  base_slug:=trim(both '-' from base_slug);
  IF base_slug='' THEN base_slug:='hotel'; END IF;
  INSERT INTO public.hotel_public_profiles(hotel_id,slug,public_name,city)
  VALUES (
    NEW.id,
    left(base_slug,65)||'-'||left(replace(NEW.id::text,'-',''),6),
    NEW.nom,
    coalesce(NEW.ville,'')
  )
  ON CONFLICT (hotel_id) DO NOTHING;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.provision_hotel_public_profile() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS hotels_provision_public_profile ON public.hotels;
CREATE TRIGGER hotels_provision_public_profile
AFTER INSERT ON public.hotels
FOR EACH ROW EXECUTE FUNCTION private.provision_hotel_public_profile();

INSERT INTO public.hotel_public_profiles(hotel_id,slug,public_name,city)
SELECT
  h.id,
  left(
    trim(both '-' from lower(regexp_replace(
      translate(coalesce(h.nom,'hotel'),
        'ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖòóôõöÙÚÛÜùúûüÝýÿ',
        'AAAAAAaaaaaaCcEEEEeeeeIIIIiiiiNnOOOOOoooooUUUUuuuuYyy'),
      '[^a-zA-Z0-9]+','-','g'
    ))),65
  )||'-'||left(replace(h.id::text,'-',''),6),
  h.nom,
  coalesce(h.ville,'')
FROM public.hotels h
ON CONFLICT (hotel_id) DO NOTHING;

CREATE OR REPLACE FUNCTION private.customer_room_availability(
  p_hotel_id uuid,
  p_arrival date,
  p_departure date,
  p_guests integer
)
RETURNS TABLE(room_type text,min_price numeric,max_capacity integer,available_count integer,amenities text[])
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path=''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Connexion client requise' USING errcode='42501';
  END IF;
  IF p_hotel_id IS NULL OR p_arrival IS NULL OR p_departure IS NULL
     OR p_arrival<current_date OR p_departure<=p_arrival
     OR p_departure>p_arrival+90 OR p_guests IS NULL OR p_guests<1 OR p_guests>20 THEN
    RAISE EXCEPTION 'Dates ou nombre de voyageurs invalides' USING errcode='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.hotel_public_profiles hp
    JOIN public.hotels h ON h.id=hp.hotel_id
    WHERE hp.hotel_id=p_hotel_id AND hp.is_published AND hp.booking_enabled AND h.status='active'
  ) THEN
    RAISE EXCEPTION 'Cet hôtel ne prend pas de demandes de réservation en ligne' USING errcode='42501';
  END IF;
  RETURN QUERY
  SELECT
    ch.type,
    min(ch.prix)::numeric,
    max(ch.capacite)::integer,
    count(*)::integer,
    array_remove(ARRAY[
      CASE WHEN bool_or(ch.climatisee) THEN 'Climatisation'::text END,
      CASE WHEN bool_or(ch.eau_chaude) THEN 'Eau chaude'::text END,
      CASE WHEN bool_or(nullif(btrim(coalesce(ch.equipements,'')),'') IS NOT NULL) THEN 'Équipements complémentaires'::text END
    ],NULL)
  FROM public.chambres ch
  WHERE ch.hotel_id=p_hotel_id
    AND ch.capacite>=p_guests
    AND ch.statut<>'maintenance'
    AND (p_arrival>current_date OR ch.statut<>'occupee')
    AND NOT EXISTS (
      SELECT 1 FROM public.reservations r
      WHERE r.hotel_id=ch.hotel_id
        AND r.chambre_id=ch.id
        AND r.statut IN ('confirmee','checkin')
        AND r.arrivee<p_departure
        AND r.depart>p_arrival
    )
  GROUP BY ch.type
  HAVING count(*)>0
  ORDER BY min(ch.prix),ch.type;
END;
$function$;

CREATE OR REPLACE FUNCTION private.create_customer_booking_request(
  p_hotel_id uuid,
  p_room_type text,
  p_arrival date,
  p_departure date,
  p_guests integer,
  p_message text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  account_row public.hotel_customer_accounts%rowtype;
  user_email text;
  email_confirmed timestamptz;
  nightly_price numeric;
  request_id uuid;
  nights integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Connexion client requise' USING errcode='42501';
  END IF;
  SELECT u.email,u.email_confirmed_at INTO user_email,email_confirmed
  FROM auth.users u WHERE u.id=(SELECT auth.uid());
  IF user_email IS NULL OR email_confirmed IS NULL THEN
    RAISE EXCEPTION 'Confirmez votre adresse email avant d’envoyer une demande' USING errcode='42501';
  END IF;
  SELECT * INTO account_row FROM public.hotel_customer_accounts a
  WHERE a.user_id=(SELECT auth.uid());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Complétez votre profil client avant de réserver' USING errcode='23514';
  END IF;
  IF p_room_type IS NULL OR length(btrim(p_room_type))=0 OR length(p_room_type)>120
     OR length(coalesce(p_message,''))>1000 THEN
    RAISE EXCEPTION 'Informations de demande invalides' USING errcode='23514';
  END IF;
  SELECT a.min_price INTO nightly_price
  FROM private.customer_room_availability(p_hotel_id,p_arrival,p_departure,p_guests) a
  WHERE a.room_type=p_room_type
  LIMIT 1;
  IF nightly_price IS NULL THEN
    RAISE EXCEPTION 'Ce type de chambre n’est plus disponible sur ces dates' USING errcode='23514';
  END IF;
  nights:=p_departure-p_arrival;
  INSERT INTO public.hotel_booking_requests(
    hotel_id,customer_user_id,customer_name,customer_email,customer_phone,
    room_type,arrival,departure,guests,message,estimated_amount
  )
  VALUES(
    p_hotel_id,(SELECT auth.uid()),account_row.full_name,user_email,account_row.phone,
    btrim(p_room_type),p_arrival,p_departure,p_guests,btrim(coalesce(p_message,'')),nightly_price*nights
  )
  RETURNING id INTO request_id;
  RETURN request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION private.review_customer_booking_request(
  p_request_id uuid,
  p_status text,
  p_manager_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  request_row public.hotel_booking_requests%rowtype;
BEGIN
  IF auth.uid() IS NULL OR p_status NOT IN ('contacted','rejected')
     OR length(coalesce(p_manager_note,''))>1000 THEN
    RAISE EXCEPTION 'Action de suivi invalide' USING errcode='23514';
  END IF;
  SELECT * INTO request_row FROM public.hotel_booking_requests r
  WHERE r.id=p_request_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande introuvable' USING errcode='P0002';
  END IF;
  IF NOT (
    (SELECT private.is_super_admin())
    OR (
      request_row.hotel_id=(SELECT private.mon_hotel_id())
      AND (SELECT private.has_permission('bookings.update'))
    )
  ) THEN
    RAISE EXCEPTION 'Gestion de cette demande non autorisée' USING errcode='42501';
  END IF;
  IF request_row.status NOT IN ('pending','contacted') THEN
    RAISE EXCEPTION 'Cette demande ne peut plus être modifiée' USING errcode='23514';
  END IF;
  UPDATE public.hotel_booking_requests
  SET status=p_status,manager_note=btrim(coalesce(p_manager_note,'')),
      reviewed_by=(SELECT auth.uid()),updated_at=now()
  WHERE id=p_request_id;
  RETURN jsonb_build_object('id',p_request_id,'status',p_status);
END;
$function$;

CREATE OR REPLACE FUNCTION private.cancel_customer_booking_request(p_request_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  request_row public.hotel_booking_requests%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Connexion client requise' USING errcode='42501';
  END IF;
  SELECT * INTO request_row FROM public.hotel_booking_requests r
  WHERE r.id=p_request_id AND r.customer_user_id=(SELECT auth.uid())
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande introuvable' USING errcode='P0002';
  END IF;
  IF request_row.status NOT IN ('pending','contacted') THEN
    RAISE EXCEPTION 'Cette demande ne peut plus être annulée' USING errcode='23514';
  END IF;
  UPDATE public.hotel_booking_requests
  SET status='cancelled',updated_at=now()
  WHERE id=p_request_id;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION private.customer_room_availability(uuid,date,date,integer) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION private.create_customer_booking_request(uuid,text,date,date,integer,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION private.review_customer_booking_request(uuid,text,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION private.cancel_customer_booking_request(uuid) FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.customer_room_availability(uuid,date,date,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION private.create_customer_booking_request(uuid,text,date,date,integer,text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.review_customer_booking_request(uuid,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.cancel_customer_booking_request(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.search_hotel_room_types(
  p_hotel_id uuid,p_arrival date,p_departure date,p_guests integer
)
RETURNS TABLE(room_type text,min_price numeric,max_capacity integer,available_count integer,amenities text[])
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path=''
AS $function$
  SELECT * FROM private.customer_room_availability(p_hotel_id,p_arrival,p_departure,p_guests)
$function$;

CREATE OR REPLACE FUNCTION public.create_customer_booking_request(
  p_hotel_id uuid,p_room_type text,p_arrival date,p_departure date,p_guests integer,p_message text DEFAULT ''
)
RETURNS uuid
LANGUAGE sql
SECURITY INVOKER
SET search_path=''
AS $function$
  SELECT private.create_customer_booking_request(p_hotel_id,p_room_type,p_arrival,p_departure,p_guests,p_message)
$function$;

CREATE OR REPLACE FUNCTION public.review_customer_booking_request(
  p_request_id uuid,p_status text,p_manager_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path=''
AS $function$
  SELECT private.review_customer_booking_request(p_request_id,p_status,p_manager_note)
$function$;

CREATE OR REPLACE FUNCTION public.cancel_customer_booking_request(p_request_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path=''
AS $function$
  SELECT private.cancel_customer_booking_request(p_request_id)
$function$;

REVOKE ALL ON FUNCTION public.search_hotel_room_types(uuid,date,date,integer) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.create_customer_booking_request(uuid,text,date,date,integer,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.review_customer_booking_request(uuid,text,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.cancel_customer_booking_request(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.search_hotel_room_types(uuid,date,date,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_customer_booking_request(uuid,text,date,date,integer,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_customer_booking_request(uuid,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_customer_booking_request(uuid) TO authenticated;
