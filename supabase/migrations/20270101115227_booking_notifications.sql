-- Database-backed booking notifications for customers and hotel teams.
CREATE TABLE IF NOT EXISTS public.hotel_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  audience text NOT NULL CHECK (audience IN ('customer','hotel')),
  customer_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  booking_request_id uuid REFERENCES public.hotel_booking_requests(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('booking_received','booking_contacted','booking_rejected','booking_confirmed','booking_cancelled')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  message text NOT NULL DEFAULT '' CHECK (length(message)<=500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hotel_notifications_audience_owner_check CHECK (
    (audience='customer' AND customer_user_id IS NOT NULL)
    OR (audience='hotel' AND customer_user_id IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS hotel_notifications_customer_created_idx
  ON public.hotel_notifications(customer_user_id,created_at DESC) WHERE audience='customer';
CREATE INDEX IF NOT EXISTS hotel_notifications_hotel_created_idx
  ON public.hotel_notifications(hotel_id,created_at DESC) WHERE audience='hotel';

CREATE TABLE IF NOT EXISTS public.hotel_notification_reads (
  notification_id uuid NOT NULL REFERENCES public.hotel_notifications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(notification_id,user_id)
);
CREATE INDEX IF NOT EXISTS hotel_notification_reads_user_idx
  ON public.hotel_notification_reads(user_id,read_at DESC);

ALTER TABLE public.hotel_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_notification_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hotel_notifications FROM anon,authenticated;
REVOKE ALL ON public.hotel_notification_reads FROM anon,authenticated;
GRANT SELECT ON public.hotel_notifications TO authenticated;
GRANT SELECT ON public.hotel_notification_reads TO authenticated;

DROP POLICY IF EXISTS hotel_notifications_read_scoped ON public.hotel_notifications;
CREATE POLICY hotel_notifications_read_scoped ON public.hotel_notifications
FOR SELECT TO authenticated USING (
  (audience='customer' AND customer_user_id=(SELECT auth.uid()))
  OR (audience='hotel' AND (
    (SELECT private.is_super_admin())
    OR (hotel_id=(SELECT private.mon_hotel_id()) AND (SELECT private.has_permission('bookings.read')))
  ))
);

DROP POLICY IF EXISTS hotel_notification_reads_read_own ON public.hotel_notification_reads;
CREATE POLICY hotel_notification_reads_read_own ON public.hotel_notification_reads
FOR SELECT TO authenticated USING (user_id=(SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.mark_hotel_notification_read(p_notification_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Connexion requise' USING errcode='42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.hotel_notifications n
    WHERE n.id=p_notification_id
      AND (
        (n.audience='customer' AND n.customer_user_id=(SELECT auth.uid()))
        OR (n.audience='hotel' AND (
          (SELECT private.is_super_admin())
          OR (n.hotel_id=(SELECT private.mon_hotel_id()) AND (SELECT private.has_permission('bookings.read')))
        ))
      )
  ) THEN
    RAISE EXCEPTION 'Notification introuvable ou accès refusé' USING errcode='42501';
  END IF;
  INSERT INTO public.hotel_notification_reads(notification_id,user_id)
  VALUES(p_notification_id,(SELECT auth.uid()))
  ON CONFLICT(notification_id,user_id) DO NOTHING;
END;
$function$;
REVOKE ALL ON FUNCTION public.mark_hotel_notification_read(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mark_hotel_notification_read(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.create_booking_notifications()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  v_type text;
  v_customer_title text;
  v_customer_message text;
  v_hotel_title text;
  v_hotel_message text;
BEGIN
  IF TG_OP='INSERT' THEN
    v_type:='booking_received';
    v_customer_title:='Demande envoyée';
    v_customer_message:='Votre demande a bien été transmise à l’établissement. Elle attend sa confirmation.';
    v_hotel_title:='Nouvelle demande de réservation';
    v_hotel_message:=NEW.customer_name||' souhaite réserver une chambre de type '||NEW.room_type||'.';
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    CASE NEW.status
      WHEN 'contacted' THEN
        v_type:='booking_contacted';
        v_customer_title:='Votre demande est prise en charge';
        v_customer_message:='L’hôtel a commencé le traitement de votre demande. La réservation reste à confirmer.';
        v_hotel_title:='Demande prise en charge';
        v_hotel_message:='La demande de '||NEW.customer_name||' a été marquée comme contactée.';
      WHEN 'rejected' THEN
        v_type:='booking_rejected';
        v_customer_title:='Mise à jour de votre demande';
        v_customer_message:='L’établissement ne peut pas accepter cette demande. Consultez votre espace client pour le suivi.';
        v_hotel_title:='Demande refusée';
        v_hotel_message:='La demande de '||NEW.customer_name||' a été refusée.';
      WHEN 'converted' THEN
        v_type:='booking_confirmed';
        v_customer_title:='Votre réservation est confirmée';
        v_customer_message:='Votre séjour a été créé par l’hôtel. Référence : '||coalesce(NEW.reservation_reference,'à communiquer par l’hôtel')||'.';
        v_hotel_title:='Réservation confirmée';
        v_hotel_message:='Le séjour de '||NEW.customer_name||' a été créé dans le planning.';
      WHEN 'cancelled' THEN
        v_type:='booking_cancelled';
        v_customer_title:='Demande annulée';
        v_customer_message:='Votre demande de réservation a été annulée.';
        v_hotel_title:='Demande annulée';
        v_hotel_message:='La demande de '||NEW.customer_name||' a été annulée.';
      ELSE
        RETURN NEW;
    END CASE;
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO public.hotel_notifications(
    hotel_id,audience,customer_user_id,booking_request_id,event_type,title,message
  ) VALUES
  (NEW.hotel_id,'customer',NEW.customer_user_id,NEW.id,v_type,v_customer_title,v_customer_message),
  (NEW.hotel_id,'hotel',NULL,NEW.id,v_type,v_hotel_title,v_hotel_message);
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.create_booking_notifications() FROM PUBLIC,anon,authenticated;

DROP TRIGGER IF EXISTS hotel_booking_requests_notify ON public.hotel_booking_requests;
CREATE TRIGGER hotel_booking_requests_notify
AFTER INSERT OR UPDATE OF status ON public.hotel_booking_requests
FOR EACH ROW EXECUTE FUNCTION private.create_booking_notifications();

-- Backfill only current, still-open requests as a one-time inbox hint; no historic customer messages.
INSERT INTO public.hotel_notifications(hotel_id,audience,booking_request_id,event_type,title,message)
SELECT r.hotel_id,'hotel',r.id,'booking_received','Demande en attente',
       r.customer_name||' a envoyé une demande de réservation.'
FROM public.hotel_booking_requests r
WHERE r.status IN ('pending','contacted')
  AND NOT EXISTS (
    SELECT 1 FROM public.hotel_notifications n
    WHERE n.booking_request_id=r.id AND n.audience='hotel'
  );
