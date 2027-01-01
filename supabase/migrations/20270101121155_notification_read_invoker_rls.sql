-- Keep notification read receipts inside ordinary RLS instead of a public SECURITY DEFINER RPC.
DROP POLICY IF EXISTS hotel_notification_reads_insert_own ON public.hotel_notification_reads;
CREATE POLICY hotel_notification_reads_insert_own
ON public.hotel_notification_reads
FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.hotel_notifications n
    WHERE n.id = notification_id
  )
);

GRANT INSERT ON public.hotel_notification_reads TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_hotel_notification_read(p_notification_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Connexion requise' USING errcode='42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.hotel_notifications n
    WHERE n.id = p_notification_id
  ) THEN
    RAISE EXCEPTION 'Notification introuvable ou accès refusé' USING errcode='42501';
  END IF;

  INSERT INTO public.hotel_notification_reads(notification_id, user_id)
  VALUES (p_notification_id, (SELECT auth.uid()))
  ON CONFLICT (notification_id, user_id) DO NOTHING;
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_hotel_notification_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_hotel_notification_read(uuid) TO authenticated;
