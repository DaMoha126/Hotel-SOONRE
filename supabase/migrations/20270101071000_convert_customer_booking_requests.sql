-- Convert a reviewed customer booking request into a real hotel reservation.
-- The operation is atomic and revalidates room capacity and date conflicts on the server.

ALTER TABLE public.hotel_booking_requests
  ADD COLUMN IF NOT EXISTS v_reservation_id text REFERENCES public.reservations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reservation_reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS converted_at timestamptz,
  ADD COLUMN IF NOT EXISTS converted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.hotel_booking_requests
  DROP CONSTRAINT IF EXISTS hotel_booking_requests_status_check;

ALTER TABLE public.hotel_booking_requests
  ADD CONSTRAINT hotel_booking_requests_status_check
  CHECK (status IN ('pending','contacted','rejected','cancelled','converted'));

CREATE INDEX IF NOT EXISTS hotel_booking_requests_reservation_idx
  ON public.hotel_booking_requests(v_reservation_id)
  WHERE v_reservation_id IS NOT NULL;

CREATE OR REPLACE FUNCTION private.convert_customer_booking_request(
  p_request_id uuid,
  p_room_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  request_row public.hotel_booking_requests%rowtype;
  room_row public.chambres%rowtype;
  v_client_id text;
  v_reservation_id text;
  v_reservation_ref text;
  v_first_name text;
  v_last_name text;
  v_nights integer;
  v_total_amount numeric(14,2);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Connexion requise' USING errcode='42501';
  END IF;
  IF p_request_id IS NULL OR nullif(btrim(p_room_id),'') IS NULL THEN
    RAISE EXCEPTION 'Demande et chambre obligatoires' USING errcode='23514';
  END IF;

  SELECT * INTO request_row
  FROM public.hotel_booking_requests r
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
    RAISE EXCEPTION 'Vous ne pouvez pas confirmer cette demande' USING errcode='42501';
  END IF;

  IF request_row.status NOT IN ('pending','contacted') THEN
    RAISE EXCEPTION 'Cette demande a déjà été traitée' USING errcode='23514';
  END IF;
  IF request_row.arrival<current_date OR request_row.departure<=request_row.arrival THEN
    RAISE EXCEPTION 'Les dates de cette demande ne sont plus valides' USING errcode='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.hotels h
    WHERE h.id=request_row.hotel_id AND h.status='active'
  ) THEN
    RAISE EXCEPTION 'Cet établissement est inactif' USING errcode='42501';
  END IF;

  SELECT * INTO room_row
  FROM public.chambres ch
  WHERE ch.id=p_room_id AND ch.hotel_id=request_row.hotel_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chambre introuvable dans cet établissement' USING errcode='P0002';
  END IF;
  IF room_row.type IS DISTINCT FROM request_row.room_type
     OR coalesce(room_row.capacite,0)<request_row.guests
     OR room_row.statut='maintenance' THEN
    RAISE EXCEPTION 'Cette chambre ne correspond plus à la demande ou est indisponible' USING errcode='23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.reservations r
    WHERE r.hotel_id=request_row.hotel_id
      AND r.chambre_id=room_row.id
      AND r.statut IN ('confirmee','checkin')
      AND r.arrivee<request_row.departure
      AND r.depart>request_row.arrival
  ) THEN
    RAISE EXCEPTION 'Cette chambre vient d’être réservée sur ces dates. Actualisez les disponibilités.' USING errcode='23514';
  END IF;

  SELECT c.id INTO v_client_id
  FROM public.clients c
  WHERE c.hotel_id=request_row.hotel_id
    AND c.auth_user_id=request_row.customer_user_id
  ORDER BY c.created_at ASC
  LIMIT 1;

  IF v_client_id IS NULL THEN
    v_first_name:=split_part(btrim(request_row.customer_name),' ',1);
    v_last_name:=nullif(btrim(substr(btrim(request_row.customer_name),length(v_first_name)+1)),'');
    IF v_last_name IS NULL THEN
      v_last_name:=v_first_name;
      v_first_name:='';
    END IF;
    v_client_id:='cli_'||replace(gen_random_uuid()::text,'-','');
    INSERT INTO public.clients(
      id,hotel_id,nom,prenom,type,tel,email,auth_user_id
    ) VALUES (
      v_client_id,request_row.hotel_id,v_last_name,nullif(v_first_name,''),'Particulier',
      request_row.customer_phone,request_row.customer_email,request_row.customer_user_id
    );
  END IF;

  v_nights:=request_row.departure-request_row.arrival;
  v_total_amount:=greatest(coalesce(room_row.prix,0),0)*v_nights;
  v_reservation_id:='res_'||replace(gen_random_uuid()::text,'-','');
  v_reservation_ref:='RES-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));

  INSERT INTO public.reservations(
    id,hotel_id,ref,v_client_id,chambre_id,arrivee,depart,nuits,montant,paye,statut,note
  ) VALUES (
    v_reservation_id,request_row.hotel_id,v_reservation_ref,v_client_id,room_row.id,
    request_row.arrival,request_row.departure,v_nights,v_total_amount,0,'confirmee',
    'Séjour créé depuis une demande en ligne ('||request_row.id::text||'). '||coalesce(nullif(btrim(request_row.message),''),'')
  );

  UPDATE public.hotel_booking_requests
  SET status='converted',
      v_reservation_id=v_reservation_id,
      reservation_reference=v_reservation_ref,
      converted_at=now(),
      converted_by=(SELECT auth.uid()),
      reviewed_by=(SELECT auth.uid()),
      updated_at=now()
  WHERE id=request_row.id;

  RETURN jsonb_build_object(
    'request_id',request_row.id,
    'v_reservation_id',v_reservation_id,
    'reservation_reference',v_reservation_ref,
    'v_client_id',v_client_id,
    'room_id',room_row.id,
    'amount',v_total_amount,
    'status','converted'
  );
END;
$function$;

REVOKE ALL ON FUNCTION private.convert_customer_booking_request(uuid,text) FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.convert_customer_booking_request(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.convert_customer_booking_request(
  p_request_id uuid,
  p_room_id text
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path=''
AS $function$
  SELECT private.convert_customer_booking_request(p_request_id,p_room_id)
$function$;

REVOKE ALL ON FUNCTION public.convert_customer_booking_request(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.convert_customer_booking_request(uuid,text) TO authenticated;
