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
'finance.direct_payment_update','operations.read','operations.manage','billing_docs.read','billing_docs.create','billing_docs.update','billing_docs.delete'];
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
      UPDATE public.hotel_roles SET description=coalesce(p_description,''),permissions=p_permissions,updated_at=now(),updated_by=auth.uid()
      WHERE id=p_role_id RETURNING id INTO saved_id;
    ELSE
      UPDATE public.hotel_roles SET name=btrim(p_name),description=coalesce(p_description,''),base_role=p_base_role,
        permissions=p_permissions,updated_at=now(),updated_by=auth.uid()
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