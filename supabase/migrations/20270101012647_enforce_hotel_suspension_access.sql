CREATE OR REPLACE FUNCTION private.mon_hotel_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT p.hotel_id
  FROM public.profiles AS p
  JOIN public.hotels AS h ON h.id = p.hotel_id
  LEFT JOIN public.hotel_subscriptions AS s ON s.hotel_id = p.hotel_id
  WHERE p.id = auth.uid()
    AND p.actif IS TRUE
    AND private.session_mfa_ok()
    AND h.status = 'active'
    AND COALESCE(s.status, 'active') NOT IN ('suspended','cancelled')
$function$;