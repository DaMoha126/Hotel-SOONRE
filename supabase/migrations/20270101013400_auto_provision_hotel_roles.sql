-- Automatically provision the five built-in roles for every new hotel.
CREATE OR REPLACE FUNCTION private.seed_hotel_roles()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  INSERT INTO public.hotel_roles(hotel_id,name,description,base_role,permissions,is_system)
  SELECT NEW.id,r.role_name,r.description,r.role_name,private.default_role_permissions(r.role_name),true
  FROM (VALUES
    ('Directeur Général','Direction générale : accès complet à la gestion de l’établissement.'),
    ('Gérant','Gestion quotidienne complète de l’établissement.'),
    ('Accueil / Réception','Accueil, réservations, clients et opérations autorisées.'),
    ('Ménage','Suivi des chambres et échanges avec l’équipe.'),
    ('Maintenance','Suivi des chambres et interventions techniques.')
  ) AS r(role_name,description)
  ON CONFLICT(hotel_id,name) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS seed_hotel_roles_after_insert ON public.hotels;
CREATE TRIGGER seed_hotel_roles_after_insert
AFTER INSERT ON public.hotels
FOR EACH ROW EXECUTE FUNCTION private.seed_hotel_roles();

CREATE OR REPLACE FUNCTION private.assign_profile_hotel_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE chosen public.hotel_roles%rowtype;
BEGIN
  IF NEW.role='Super Administrateur' OR NEW.hotel_id IS NULL THEN
    NEW.custom_role_id:=NULL;
    RETURN NEW;
  END IF;
  IF NEW.custom_role_id IS NOT NULL THEN
    SELECT * INTO chosen FROM public.hotel_roles WHERE id=NEW.custom_role_id AND hotel_id=NEW.hotel_id;
    IF FOUND THEN
      NEW.role:=chosen.base_role;
      RETURN NEW;
    END IF;
  END IF;
  SELECT * INTO chosen FROM public.hotel_roles
  WHERE hotel_id=NEW.hotel_id AND base_role=NEW.role AND is_system=true
  ORDER BY created_at LIMIT 1;
  IF FOUND THEN NEW.custom_role_id:=chosen.id; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS assign_profile_hotel_role_before_write ON public.profiles;
CREATE TRIGGER assign_profile_hotel_role_before_write
BEFORE INSERT OR UPDATE OF hotel_id,role,custom_role_id ON public.profiles
FOR EACH ROW EXECUTE FUNCTION private.assign_profile_hotel_role();

CREATE OR REPLACE FUNCTION private.save_hotel_role(p_role_id uuid, p_hotel_id uuid, p_name text, p_description text, p_base_role text, p_permissions jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE saved_id uuid; existing public.hotel_roles%rowtype; allowed text[]:=ARRAY[
'dashboard.view','bookings.read','bookings.create','bookings.update','bookings.delete','bookings.checkin',
'rooms.read','rooms.create','rooms.update','rooms.delete','rooms.status.update','rooms.manage_rates',
'clients.read','clients.create','clients.update','clients.delete',
'restaurant.read','restaurant.create','restaurant.update','restaurant.delete','restaurant.collect',
'menu.read','menu.create','menu.update','menu.delete',
'expenses.read','expenses.create','expenses.update','expenses.delete',
'invoices.read','invoices.create','invoices.update','invoices.delete','invoices.collect',
'cash.read','cash.create','cash.update','cash.delete',
'cash_sessions.read','cash_sessions.create','cash_sessions.update','cash_sessions.delete',
'stock.read','stock.create','stock.update','stock.delete',
'stock_movements.read','stock_movements.create','stock_movements.update','stock_movements.delete',
'audit.read','messaging.read','messaging.send','users.read','users.manage',
'hotel_settings.read','hotel_settings.update','personnel.read','personnel.manage',
'shops.read','shops.manage','shops.catalog.manage','events.read','events.manage','events.salles.manage','menu.catalog.manage','payroll.read','payroll.manage',
'backup.manage','housekeeping.update','accounting.read','accounting.manage','reports.read',
'finance.direct_payment_update','billing_docs.read','billing_docs.create','billing_docs.update','billing_docs.delete'];
BEGIN
  IF NOT private.is_super_admin() THEN RAISE EXCEPTION 'Réservé au Super Administrateur' USING errcode='42501'; END IF;
  IF p_hotel_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.hotels WHERE id=p_hotel_id)
    OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 80
    OR p_base_role NOT IN ('Directeur Général','Gérant','Accueil / Réception','Ménage','Maintenance')
    OR jsonb_typeof(p_permissions) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Paramètres de rôle invalides' USING errcode='22023';
  END IF;
  IF EXISTS(SELECT 1 FROM jsonb_each(p_permissions) e WHERE NOT (e.key=ANY(allowed)) OR jsonb_typeof(e.value)<>'boolean') THEN
    RAISE EXCEPTION 'La matrice contient une permission inconnue ou invalide' USING errcode='22023';
  END IF;
  IF p_role_id IS NULL THEN
    INSERT INTO public.hotel_roles(hotel_id,name,description,base_role,permissions,is_system,created_by,updated_by)
    VALUES(p_hotel_id,btrim(p_name),coalesce(p_description,''),p_base_role,p_permissions,false,auth.uid(),auth.uid())
    RETURNING id INTO saved_id;
  ELSE
    SELECT * INTO existing FROM public.hotel_roles WHERE id=p_role_id FOR UPDATE;
    IF NOT FOUND OR existing.hotel_id<>p_hotel_id THEN RAISE EXCEPTION 'Rôle introuvable' USING errcode='42501'; END IF;
    IF existing.is_system THEN
      UPDATE public.hotel_roles SET description=coalesce(p_description,''),permissions=p_permissions,updated_by=auth.uid()
      WHERE id=p_role_id RETURNING id INTO saved_id;
    ELSE
      UPDATE public.hotel_roles SET name=btrim(p_name),description=coalesce(p_description,''),base_role=p_base_role,
        permissions=p_permissions,updated_by=auth.uid()
      WHERE id=p_role_id RETURNING id INTO saved_id;
    END IF;
  END IF;
  UPDATE public.profiles SET role=p_base_role WHERE custom_role_id=saved_id AND role IS DISTINCT FROM p_base_role AND EXISTS (SELECT 1 FROM public.hotel_roles WHERE id=saved_id AND is_system=false);
  INSERT INTO public.audit_events(hotel_id,actor,table_name,operation,entity_id,after_row)
  VALUES(p_hotel_id,auth.uid(),'hotel_roles',CASE WHEN p_role_id IS NULL THEN 'INSERT' ELSE 'UPDATE' END,saved_id::text,
    jsonb_build_object('id',saved_id,'name',p_name,'base_role',p_base_role,'permissions',p_permissions));
  RETURN saved_id;
END;
$function$
;
CREATE OR REPLACE FUNCTION private.envoyer_message_hotel(p_hotel uuid, p_id uuid, p_texte text, p_photo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE member public.profiles; msg public.hotel_messages; body text:=btrim(coalesce(p_texte,'')); role_label text;
BEGIN
  PERFORM private.check_chat_member(p_hotel);
  SELECT * INTO member FROM public.profiles WHERE id=auth.uid() AND hotel_id=p_hotel AND actif IS TRUE FOR UPDATE;
  IF NOT FOUND OR NOT private.has_permission('messaging.send') THEN RAISE EXCEPTION 'Accès refusé' USING errcode='42501'; END IF;
  SELECT name INTO role_label FROM public.hotel_roles WHERE id=member.custom_role_id;
  role_label:=coalesce(role_label,member.role);
  IF p_id IS NULL OR char_length(body)>4000 OR (p_photo IS NULL AND body !~ '[^[:space:]]') THEN RAISE EXCEPTION 'Message invalide' USING errcode='22023'; END IF;
  IF p_photo IS NOT NULL AND (p_photo<>p_hotel::text||'/'||auth.uid()::text||'/'||p_id::text||'.jpg'
    OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='hotel-chat' AND name=p_photo
      AND metadata->>'mimetype'='image/jpeg' AND (metadata->>'size')::bigint BETWEEN 1 AND 3145728)) THEN
    RAISE EXCEPTION 'Photo inaccessible ou invalide' USING errcode='22023';
  END IF;
  SELECT * INTO msg FROM public.hotel_messages WHERE hotel_id=p_hotel AND client_id=p_id;
  IF FOUND THEN
    IF msg.auteur_id IS DISTINCT FROM auth.uid() OR msg.texte<>body OR msg.photo_path IS DISTINCT FROM p_photo THEN
      RAISE EXCEPTION 'Identifiant déjà utilisé' USING errcode='23514';
    END IF;
    RETURN jsonb_build_object('id',msg.id,'created_at',msg.created_at,'duplicate',true);
  END IF;
  IF (SELECT count(*) FROM public.hotel_messages WHERE hotel_id=p_hotel AND auteur_id=auth.uid() AND created_at>now()-interval '1 minute')>=30 THEN
    RAISE EXCEPTION 'Patientez une minute' USING errcode='54000';
  END IF;
  INSERT INTO public.hotel_messages(client_id,hotel_id,auteur_id,auteur_nom,auteur_role,texte,photo_path)
  VALUES(p_id,p_hotel,auth.uid(),coalesce(nullif(member.nom,''),'Membre'),role_label,body,p_photo)
  RETURNING * INTO msg;
  RETURN jsonb_build_object('id',msg.id,'created_at',msg.created_at,'duplicate',false);
END;
$function$
;
