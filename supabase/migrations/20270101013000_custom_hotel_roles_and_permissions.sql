-- Custom hotel roles and permission enforcement
CREATE TABLE IF NOT EXISTS public.hotel_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  base_role text NOT NULL CHECK (base_role IN ('Directeur Général','Gérant','Accueil / Réception','Ménage','Maintenance')),
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(permissions)='object'),
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  UNIQUE (hotel_id,name)
);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS custom_role_id uuid REFERENCES public.hotel_roles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS profiles_custom_role_id_idx ON public.profiles(custom_role_id);
CREATE INDEX IF NOT EXISTS hotel_roles_hotel_id_idx ON public.hotel_roles(hotel_id);

CREATE OR REPLACE FUNCTION private.default_role_permissions(p_role text)
RETURNS jsonb
LANGUAGE sql IMMUTABLE
SET search_path TO ''
AS $$
  SELECT coalesce(jsonb_object_agg(permission,true),'{}'::jsonb)
  FROM unnest(
    CASE
      WHEN p_role IN ('Directeur Général','Gérant') THEN ARRAY[
        'dashboard.view',
        'bookings.read','bookings.create','bookings.update','bookings.delete','bookings.checkin',
        'rooms.read','rooms.create','rooms.update','rooms.delete','rooms.status.update','rooms.manage_rates',
        'clients.read','clients.create','clients.update','clients.delete',
        'restaurant.read','restaurant.create','restaurant.update','restaurant.delete','restaurant.collect',
        'menu.read','menu.create','menu.update','menu.delete',
        'expenses.read','expenses.create','expenses.update','expenses.delete',
        'invoices.read','invoices.create','invoices.update','invoices.delete','invoices.collect',
        'cash.read','cash.create','cash.update','cash.delete','cash_sessions.read','cash_sessions.create','cash_sessions.update','cash_sessions.delete',
        'stock.read','stock.create','stock.update','stock.delete',
        'stock_movements.read','stock_movements.create','stock_movements.update','stock_movements.delete',
        'audit.read','messaging.read','messaging.send','users.read','users.manage',
        'hotel_settings.read','hotel_settings.update','personnel.read','personnel.manage',
        'shops.read','shops.manage','shops.catalog.manage','events.read','events.manage','events.salles.manage','menu.catalog.manage','payroll.read','payroll.manage',
        'backup.manage','housekeeping.update','accounting.read','accounting.manage','reports.read',
        'finance.direct_payment_update'
      ]
      WHEN p_role='Accueil / Réception' THEN ARRAY[
        'dashboard.view',
        'bookings.read','bookings.create','bookings.update','bookings.checkin',
        'rooms.read','rooms.update','rooms.status.update',
        'clients.read','clients.create','clients.update',
        'restaurant.read','restaurant.create','restaurant.update','restaurant.collect',
        'menu.read','expenses.read',
        'invoices.read','invoices.create','invoices.update','invoices.collect',
        'cash.read','cash_sessions.read','stock.read','stock_movements.read',
        'messaging.read','messaging.send','events.read','events.manage','shops.read','shops.manage'
      ]
      WHEN p_role='Ménage' THEN ARRAY[
        'dashboard.view','rooms.read','rooms.update','rooms.status.update','housekeeping.update',
        'messaging.read','messaging.send'
      ]
      WHEN p_role='Maintenance' THEN ARRAY[
        'dashboard.view','rooms.read','rooms.update','rooms.status.update',
        'messaging.read','messaging.send'
      ]
      ELSE ARRAY[]::text[]
    END
  ) AS permission
$$;

-- Built-in roles are provisioned per hotel so their permissions can be customized.
INSERT INTO public.hotel_roles(hotel_id,name,description,base_role,permissions,is_system)
SELECT h.id, r.role_name, r.description, r.role_name, private.default_role_permissions(r.role_name), true
FROM public.hotels h
CROSS JOIN (VALUES
 ('Directeur Général','Direction générale : accès complet à la gestion de l’établissement.'),
 ('Gérant','Gestion quotidienne complète de l’établissement.'),
 ('Accueil / Réception','Accueil, réservations, clients et opérations autorisées.'),
 ('Ménage','Suivi des chambres et échanges avec l’équipe.'),
 ('Maintenance','Suivi des chambres et interventions techniques.')
) AS r(role_name,description)
ON CONFLICT (hotel_id,name) DO NOTHING;

UPDATE public.profiles p
SET custom_role_id = r.id
FROM public.hotel_roles r
WHERE p.hotel_id=r.hotel_id
  AND p.role=r.base_role
  AND p.role<>'Super Administrateur'
  AND p.custom_role_id IS NULL;

CREATE OR REPLACE FUNCTION private.has_permission(p_permission text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  actor public.profiles%rowtype;
  grants jsonb;
BEGIN
  IF auth.uid() IS NULL OR p_permission IS NULL OR length(p_permission)>100 THEN
    RETURN false;
  END IF;
  IF private.is_super_admin() THEN RETURN true; END IF;
  SELECT * INTO actor FROM public.profiles
  WHERE id=auth.uid() AND actif IS TRUE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF actor.custom_role_id IS NOT NULL THEN
    SELECT permissions INTO grants FROM public.hotel_roles
    WHERE id=actor.custom_role_id AND hotel_id=actor.hotel_id;
    IF NOT FOUND THEN RETURN false; END IF;
  ELSE
    grants:=private.default_role_permissions(actor.role);
  END IF;
  RETURN coalesce(grants->>p_permission,'false')='true';
END;
$$;

CREATE OR REPLACE FUNCTION private.can_manage_collection(p_name text,p_action text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  module_name text;
  action_name text;
BEGIN
  action_name:=CASE p_action WHEN 'insert' THEN 'create' ELSE p_action END;
  module_name:=CASE p_name
    WHEN 'config' THEN 'hotel_settings'
    WHEN 'tablesResto' THEN 'restaurant'
    WHEN 'reservationsResto' THEN 'restaurant'
    WHEN 'formules' THEN 'menu'
    WHEN 'categoriesMenu' THEN 'menu'
    WHEN 'salles' THEN 'events'
    WHEN 'evenements' THEN 'events'
    WHEN 'proformas' THEN 'invoices'
    WHEN 'devis' THEN 'invoices'
    WHEN 'personnel' THEN 'personnel'
    WHEN 'magasins' THEN 'shops'
    WHEN 'locationsMagasin' THEN 'shops'
    WHEN 'pointages' THEN 'personnel'
    WHEN 'permanences' THEN 'personnel'
    WHEN 'paies' THEN 'payroll'
    WHEN 'planComptable' THEN 'accounting'
    WHEN 'ecritures' THEN 'accounting'
    WHEN 'exercices' THEN 'accounting'
    ELSE NULL
  END;
  IF module_name IS NULL OR action_name NOT IN ('read','create','update','delete') THEN
    RETURN false;
  END IF;
  IF p_name='config' AND action_name IN ('create','delete') THEN RETURN false; END IF;
  IF p_name IN ('formules','categoriesMenu') AND action_name<>'read' THEN
    RETURN private.has_permission('menu.catalog.manage');
  END IF;
  IF p_name='salles' AND action_name<>'read' THEN
    RETURN private.has_permission('events.salles.manage');
  END IF;
  IF p_name='magasins' AND action_name<>'read' THEN
    RETURN private.has_permission('shops.catalog.manage');
  END IF;
  IF p_name IN ('personnel','pointages','permanences') THEN
    IF action_name='read' THEN RETURN private.has_permission('personnel.read'); END IF;
    RETURN private.has_permission('personnel.manage');
  END IF;
  IF p_name='paies' THEN
    IF action_name='read' THEN RETURN private.has_permission('payroll.read'); END IF;
    RETURN private.has_permission('payroll.manage');
  END IF;
  IF p_name IN ('planComptable','ecritures','exercices') THEN
    IF action_name='read' THEN RETURN private.has_permission('accounting.read'); END IF;
    RETURN private.has_permission('accounting.manage');
  END IF;
  RETURN private.has_permission(module_name||'.'||action_name);
END;
$$;

ALTER TABLE public.hotel_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hotel_roles FROM anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.hotel_roles TO authenticated;
DROP POLICY IF EXISTS hotel_roles_read ON public.hotel_roles;
CREATE POLICY hotel_roles_read ON public.hotel_roles FOR SELECT TO authenticated
USING ((SELECT private.is_super_admin()));
DROP POLICY IF EXISTS hotel_roles_manage ON public.hotel_roles;
CREATE POLICY hotel_roles_manage ON public.hotel_roles FOR ALL TO authenticated
USING ((SELECT private.is_super_admin()))
WITH CHECK ((SELECT private.is_super_admin()));

REVOKE ALL ON FUNCTION private.default_role_permissions(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.has_permission(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.has_permission(text) TO authenticated;
REVOKE ALL ON FUNCTION private.can_manage_collection(text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.can_manage_collection(text,text) TO authenticated;

-- Replace the legacy role-name policies with permission checks at the database boundary.
DO $$
DECLARE
  item record;
BEGIN
  FOR item IN
    SELECT schemaname,tablename,policyname
    FROM pg_policies
    WHERE schemaname='public'
      AND tablename = ANY(ARRAY[
        'app_collections','audit_events','caisse','chambres','clients','commandes',
        'depenses','facture_sources','factures','hotel_messages','menu',
        'mouvements_stock','reservations','sessions_caisse','stock'
      ])
      AND NOT (tablename='clients' AND policyname='own_client')
      AND NOT (tablename='reservations' AND policyname='own_reservation')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I',item.policyname,item.tablename);
  END LOOP;
END $$;

DO $$
DECLARE
  item record;
  prefix text;
  hotel_scope text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('caisse','cash'),
    ('chambres','rooms'),
    ('clients','clients'),
    ('commandes','restaurant'),
    ('depenses','expenses'),
    ('factures','invoices'),
    ('menu','menu'),
    ('mouvements_stock','stock_movements'),
    ('reservations','bookings'),
    ('sessions_caisse','cash_sessions'),
    ('stock','stock')
  ) AS t(table_name,permission_prefix)
  LOOP
    prefix:=item.permission_prefix;
    hotel_scope:='(hotel_id=(SELECT private.mon_hotel_id()))';
    EXECUTE format('CREATE POLICY rbac_read ON public.%I FOR SELECT TO authenticated USING ((SELECT private.is_super_admin()) OR (%s AND (SELECT private.has_permission(%L))))',
      item.table_name,hotel_scope,prefix||'.read');
    EXECUTE format('CREATE POLICY rbac_create ON public.%I FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_super_admin()) OR (%s AND (SELECT private.has_permission(%L))))',
      item.table_name,hotel_scope,prefix||'.create');
    EXECUTE format('CREATE POLICY rbac_update ON public.%I FOR UPDATE TO authenticated USING ((SELECT private.is_super_admin()) OR (%s AND (SELECT private.has_permission(%L)))) WITH CHECK ((SELECT private.is_super_admin()) OR (%s AND (SELECT private.has_permission(%L))))',
      item.table_name,hotel_scope,prefix||'.update',hotel_scope,prefix||'.update');
    EXECUTE format('CREATE POLICY rbac_delete ON public.%I FOR DELETE TO authenticated USING ((SELECT private.is_super_admin()) OR (%s AND (SELECT private.has_permission(%L))))',
      item.table_name,hotel_scope,prefix||'.delete');
  END LOOP;
END $$;

CREATE POLICY rbac_sources_read ON public.facture_sources FOR SELECT TO authenticated
USING ((SELECT private.is_super_admin()) OR (hotel_id=(SELECT private.mon_hotel_id()) AND (SELECT private.has_permission('invoices.read'))));

CREATE POLICY rbac_audit_read ON public.audit_events FOR SELECT TO authenticated
USING ((SELECT private.is_super_admin()) OR (hotel_id=(SELECT private.mon_hotel_id()) AND (SELECT private.has_permission('audit.read'))));

CREATE POLICY rbac_messages_read ON public.hotel_messages FOR SELECT TO authenticated
USING (hotel_id=(SELECT private.mon_hotel_id()) AND (SELECT private.has_permission('messaging.read')));

DROP POLICY IF EXISTS read_profile ON public.profiles;
CREATE POLICY rbac_profiles_read ON public.profiles FOR SELECT TO authenticated
USING (
  id=(SELECT auth.uid())
  OR (SELECT private.is_super_admin())
  OR (hotel_id=(SELECT private.mon_hotel_id()) AND (SELECT private.has_permission('users.read')))
);

CREATE POLICY rbac_app_collections_read ON public.app_collections FOR SELECT TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR (hotel_id=(SELECT private.mon_hotel_id()) AND (SELECT private.can_manage_collection(name,'read')))
);
CREATE POLICY rbac_app_collections_create ON public.app_collections FOR INSERT TO authenticated
WITH CHECK (
  (SELECT private.is_super_admin())
  OR (hotel_id=(SELECT private.mon_hotel_id()) AND (SELECT private.can_manage_collection(name,'insert')))
);
CREATE POLICY rbac_app_collections_update ON public.app_collections FOR UPDATE TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR (hotel_id=(SELECT private.mon_hotel_id()) AND (SELECT private.can_manage_collection(name,'update')))
)
WITH CHECK (
  (SELECT private.is_super_admin())
  OR (hotel_id=(SELECT private.mon_hotel_id()) AND (SELECT private.can_manage_collection(name,'update')))
);
CREATE POLICY rbac_app_collections_delete ON public.app_collections FOR DELETE TO authenticated
USING (
  (SELECT private.is_super_admin())
  OR (hotel_id=(SELECT private.mon_hotel_id()) AND (SELECT private.can_manage_collection(name,'delete')))
);

CREATE OR REPLACE FUNCTION private.save_hotel_role(
  p_role_id uuid,p_hotel_id uuid,p_name text,p_description text,p_base_role text,p_permissions jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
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
'finance.direct_payment_update'];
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
  INSERT INTO public.audit_events(hotel_id,actor,table_name,operation,entity_id,after_row)
  VALUES(p_hotel_id,auth.uid(),'hotel_roles',CASE WHEN p_role_id IS NULL THEN 'INSERT' ELSE 'UPDATE' END,saved_id::text,
    jsonb_build_object('id',saved_id,'name',p_name,'base_role',p_base_role,'permissions',p_permissions));
  RETURN saved_id;
END;
$$;

CREATE OR REPLACE FUNCTION private.delete_hotel_role(p_role_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE target public.hotel_roles%rowtype;
BEGIN
  IF NOT private.is_super_admin() THEN RAISE EXCEPTION 'Réservé au Super Administrateur' USING errcode='42501'; END IF;
  SELECT * INTO target FROM public.hotel_roles WHERE id=p_role_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rôle introuvable'; END IF;
  IF target.is_system THEN RAISE EXCEPTION 'Un rôle prédéfini ne peut pas être supprimé'; END IF;
  IF EXISTS(SELECT 1 FROM public.profiles WHERE custom_role_id=p_role_id) THEN
    RAISE EXCEPTION 'Ce rôle est encore attribué à un ou plusieurs utilisateurs';
  END IF;
  DELETE FROM public.hotel_roles WHERE id=p_role_id;
  INSERT INTO public.audit_events(hotel_id,actor,table_name,operation,entity_id,before_row)
  VALUES(target.hotel_id,auth.uid(),'hotel_roles','DELETE',target.id::text,to_jsonb(target));
END;
$$;

CREATE OR REPLACE FUNCTION private.update_profile_role(
  p_id uuid,p_nom text,p_role_id uuid,p_actif boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE target public.profiles%rowtype; chosen public.hotel_roles%rowtype;
BEGIN
  IF NOT private.is_super_admin() THEN RAISE EXCEPTION 'Réservé au Super Administrateur' USING errcode='42501'; END IF;
  SELECT * INTO target FROM public.profiles WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR target.role='Super Administrateur' THEN RAISE EXCEPTION 'Compte introuvable ou protégé' USING errcode='42501'; END IF;
  SELECT * INTO chosen FROM public.hotel_roles WHERE id=p_role_id AND hotel_id=target.hotel_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Le rôle ne correspond pas à l’hôtel de cet utilisateur' USING errcode='23503'; END IF;
  IF p_nom IS NULL OR length(btrim(p_nom)) NOT BETWEEN 1 AND 200 OR p_actif IS NULL THEN
    RAISE EXCEPTION 'Informations de compte invalides' USING errcode='22023';
  END IF;
  UPDATE public.profiles SET nom=btrim(p_nom),role=chosen.base_role,custom_role_id=chosen.id,actif=p_actif WHERE id=p_id;
  INSERT INTO public.audit_events(hotel_id,actor,table_name,operation,entity_id,before_row,after_row)
  VALUES(target.hotel_id,auth.uid(),'profiles','UPDATE',p_id::text,to_jsonb(target),
    jsonb_build_object('id',p_id,'nom',btrim(p_nom),'role',chosen.base_role,'custom_role_id',chosen.id,'actif',p_actif));
  RETURN jsonb_build_object('ok',true,'role_id',chosen.id);
END;
$$;

REVOKE ALL ON FUNCTION private.save_hotel_role(uuid,uuid,text,text,text,jsonb) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION private.delete_hotel_role(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION private.update_profile_role(uuid,text,uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.save_hotel_role(uuid,uuid,text,text,text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION private.delete_hotel_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.update_profile_role(uuid,text,uuid,boolean) TO authenticated;

-- Role-aware business operations. The hotel boundary remains enforced for every non-platform account.
CREATE OR REPLACE FUNCTION private.check_chat_member(p_hotel uuid)
RETURNS void LANGUAGE plpgsql STABLE SET search_path TO ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_hotel IS NULL OR p_hotel IS DISTINCT FROM private.mon_hotel_id()
    OR NOT private.has_permission('messaging.read') THEN
    RAISE EXCEPTION 'Cette discussion est réservée aux membres autorisés de cet hôtel.' USING errcode='42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.changer_etat_menage(p_id text,p_etat text,p_version bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE c public.chambres%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_permission('housekeeping.update') THEN
    RAISE EXCEPTION 'Action ménage non autorisée' USING errcode='42501';
  END IF;
  IF p_etat IS NULL OR p_etat NOT IN ('a_verifier','a_nettoyer','en_cours','propre') OR p_version IS NULL OR p_version<1 THEN
    RAISE EXCEPTION 'État ou version invalide' USING errcode='23514';
  END IF;
  SELECT * INTO c FROM public.chambres WHERE id=p_id AND hotel_id=private.mon_hotel_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chambre inaccessible' USING errcode='42501'; END IF;
  IF c.etat_menage=p_etat THEN RETURN jsonb_build_object('id',c.id,'etat_menage',c.etat_menage,'version',c.version,'already_applied',true); END IF;
  IF c.version<>p_version THEN RAISE EXCEPTION 'La chambre a changé. Rechargez avant de réessayer.' USING errcode='40001'; END IF;
  UPDATE public.chambres SET etat_menage=p_etat WHERE id=c.id AND hotel_id=c.hotel_id RETURNING * INTO c;
  RETURN jsonb_build_object('id',c.id,'etat_menage',c.etat_menage,'version',c.version,'already_applied',false);
END;
$$;

CREATE OR REPLACE FUNCTION private.changer_statut_reservation(p_id text,p_statut text,p_version bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE r public.reservations%rowtype;c public.chambres%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_permission('bookings.checkin') THEN
    RAISE EXCEPTION 'Mouvement client non autorisé' USING errcode='42501';
  END IF;
  IF p_statut IS NULL OR p_statut NOT IN ('checkin','checkout') OR p_version IS NULL OR p_version<1 THEN
    RAISE EXCEPTION 'Statut ou version invalide' USING errcode='23514';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id=p_id AND hotel_id=private.mon_hotel_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Séjour inaccessible' USING errcode='42501'; END IF;
  SELECT * INTO c FROM public.chambres WHERE id=r.chambre_id AND hotel_id=r.hotel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chambre inaccessible' USING errcode='42501'; END IF;
  IF r.statut=p_statut THEN RETURN jsonb_build_object('reservation_id',r.id,'statut',r.statut,'version',r.version,'chambre_id',c.id,'etat_menage',c.etat_menage,'chambre_version',c.version,'already_applied',true); END IF;
  IF r.version<>p_version THEN RAISE EXCEPTION 'Le séjour a changé. Rechargez avant de réessayer.' USING errcode='40001'; END IF;
  IF NOT ((r.statut='confirmee' AND p_statut='checkin') OR (r.statut='checkin' AND p_statut='checkout')) THEN
    RAISE EXCEPTION 'Transition de séjour invalide' USING errcode='23514';
  END IF;
  IF p_statut='checkin' AND (c.statut='maintenance' OR c.etat_menage<>'propre') THEN
    RAISE EXCEPTION 'Chambre indisponible : propreté à vérifier' USING errcode='23514';
  END IF;
  UPDATE public.reservations SET statut=p_statut WHERE id=r.id AND hotel_id=r.hotel_id RETURNING * INTO r;
  SELECT * INTO c FROM public.chambres WHERE id=r.chambre_id AND hotel_id=r.hotel_id;
  RETURN jsonb_build_object('reservation_id',r.id,'statut',r.statut,'version',r.version,'chambre_id',c.id,'etat_menage',c.etat_menage,'chambre_version',c.version,'already_applied',false);
END;
$$;

CREATE OR REPLACE FUNCTION private.check_backup_access(p_hotel uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_permission('backup.manage')
    OR (NOT private.is_super_admin() AND p_hotel IS DISTINCT FROM private.mon_hotel_id())
    OR NOT EXISTS(SELECT 1 FROM public.hotels WHERE id=p_hotel) THEN
    RAISE EXCEPTION 'Accès sauvegarde refusé' USING errcode='42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.guard_room_update()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $$
BEGIN
  IF current_user='authenticated' AND
    (to_jsonb(NEW)-ARRAY['statut','version']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['statut','version'])
    AND NOT private.has_permission('rooms.manage_rates') THEN
    RAISE EXCEPTION 'Modification des caractéristiques et tarifs non autorisée';
  END IF;
  IF current_user='authenticated' AND NEW.statut IS DISTINCT FROM OLD.statut
    AND NOT private.has_permission('rooms.status.update') THEN
    RAISE EXCEPTION 'Modification du statut de chambre non autorisée';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.guard_invoice_payment()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $$
BEGIN
  IF current_user='authenticated'
    AND (CASE WHEN TG_OP='INSERT' THEN NEW.paye<>0 ELSE NEW.paye IS DISTINCT FROM OLD.paye END)
    AND NOT private.has_permission('finance.direct_payment_update') THEN
    RAISE EXCEPTION 'Utilisez l’encaissement sécurisé pour enregistrer un paiement' USING errcode='42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.membres_messagerie_hotel(p_hotel uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  PERFORM private.check_chat_member(p_hotel);
  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'nom',coalesce(nullif(nom,''),'Membre'),'role',role) ORDER BY nom,id),'[]'::jsonb)
    FROM public.profiles
    WHERE hotel_id=p_hotel AND actif IS TRUE
      AND (role='Super Administrateur' OR custom_role_id IS NOT NULL OR private.default_role_permissions(role)->>'messaging.read'='true')
  );
END;
$$;

CREATE OR REPLACE FUNCTION private.envoyer_message_hotel(p_hotel uuid,p_id uuid,p_texte text,p_photo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE member public.profiles; msg public.hotel_messages; body text:=btrim(coalesce(p_texte,''));
BEGIN
  PERFORM private.check_chat_member(p_hotel);
  SELECT * INTO member FROM public.profiles WHERE id=auth.uid() AND hotel_id=p_hotel AND actif IS TRUE FOR UPDATE;
  IF NOT FOUND OR NOT private.has_permission('messaging.send') THEN RAISE EXCEPTION 'Accès refusé' USING errcode='42501'; END IF;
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
  VALUES(p_id,p_hotel,auth.uid(),coalesce(nullif(member.nom,''),'Membre'),member.role,body,p_photo)
  RETURNING * INTO msg;
  RETURN jsonb_build_object('id',msg.id,'created_at',msg.created_at,'duplicate',false);
END;
$$;

CREATE OR REPLACE FUNCTION private.update_profile_role(
  p_id uuid,p_nom text,p_role_id uuid,p_actif boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE target public.profiles%rowtype; chosen public.hotel_roles%rowtype;
BEGIN
  IF NOT private.is_super_admin() THEN RAISE EXCEPTION 'Réservé au Super Administrateur' USING errcode='42501'; END IF;
  SELECT * INTO target FROM public.profiles WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR target.role='Super Administrateur' THEN RAISE EXCEPTION 'Compte introuvable ou protégé' USING errcode='42501'; END IF;
  SELECT * INTO chosen FROM public.hotel_roles WHERE id=p_role_id AND hotel_id=target.hotel_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Le rôle ne correspond pas à l’hôtel de cet utilisateur' USING errcode='23503'; END IF;
  IF p_nom IS NULL OR length(btrim(p_nom)) NOT BETWEEN 1 AND 200 OR p_actif IS NULL THEN
    RAISE EXCEPTION 'Informations de compte invalides' USING errcode='22023';
  END IF;
  UPDATE public.profiles SET nom=btrim(p_nom),role=chosen.base_role,custom_role_id=chosen.id,actif=p_actif WHERE id=p_id;
  INSERT INTO public.audit_events(hotel_id,actor,table_name,operation,entity_id,before_row,after_row)
  VALUES(target.hotel_id,auth.uid(),'profiles','UPDATE',p_id::text,to_jsonb(target),
    jsonb_build_object('id',p_id,'nom',btrim(p_nom),'role',chosen.base_role,'custom_role_id',chosen.id,'actif',p_actif));
  RETURN jsonb_build_object('ok',true,'role_id',chosen.id);
END;
$$;

REVOKE ALL ON FUNCTION private.save_hotel_role(uuid,uuid,text,text,text,jsonb) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION private.delete_hotel_role(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION private.update_profile_role(uuid,text,uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.save_hotel_role(uuid,uuid,text,text,text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION private.delete_hotel_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.update_profile_role(uuid,text,uuid,boolean) TO authenticated;
