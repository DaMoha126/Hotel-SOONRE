DROP POLICY IF EXISTS rbac_messages_read ON public.hotel_messages;
CREATE POLICY rbac_messages_read ON public.hotel_messages
FOR SELECT TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR (hotel_id=(SELECT private.mon_hotel_id()) AND (SELECT private.has_permission('messaging.read')))
);

DROP POLICY IF EXISTS own_message_read_state ON public.hotel_message_reads;
CREATE POLICY own_message_read_state ON public.hotel_message_reads
FOR SELECT TO authenticated
USING (
  user_id=(SELECT auth.uid())
  AND ((SELECT private.is_super_admin()) OR hotel_id=(SELECT private.mon_hotel_id()))
);

CREATE OR REPLACE FUNCTION private.check_chat_member(p_hotel uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR p_hotel IS NULL OR (NOT private.is_super_admin() AND p_hotel IS DISTINCT FROM private.mon_hotel_id())
    OR NOT private.has_permission('messaging.read') THEN
    RAISE EXCEPTION 'Cette discussion est réservée aux membres autorisés de cet hôtel.' USING errcode='42501';
  END IF;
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
  SELECT * INTO member FROM public.profiles WHERE id=auth.uid() AND (hotel_id=p_hotel OR private.is_super_admin()) AND actif IS TRUE FOR UPDATE;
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
