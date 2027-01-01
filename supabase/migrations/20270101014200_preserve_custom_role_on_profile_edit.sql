CREATE OR REPLACE FUNCTION private.modifier_utilisateur(p_id uuid, p_nom text, p_role text, p_actif boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare caller public.profiles; target public.profiles; caller_rank integer; target_rank integer; new_rank integer;
begin
 select * into caller from public.profiles where id=auth.uid() and actif=true;
 select * into target from public.profiles where id=p_id for update;
 caller_rank:=case caller.role when 'Super Administrateur' then 4 when 'Directeur Général' then 3 when 'Gérant' then 2 else 0 end;
 target_rank:=case target.role when 'Super Administrateur' then 4 when 'Directeur Général' then 3 when 'Gérant' then 2 when 'Accueil / Réception' then 1 when 'Ménage' then 1 when 'Maintenance' then 1 else 0 end;
 new_rank:=case p_role when 'Directeur Général' then 3 when 'Gérant' then 2 when 'Accueil / Réception' then 1 when 'Ménage' then 1 when 'Maintenance' then 1 else 0 end;
 if not private.has_permission('users.manage') or target.id is null or target.id=caller.id or target.role='Super Administrateur' or target_rank>caller_rank or new_rank=0 or new_rank>caller_rank or (caller_rank<>4 and target.hotel_id is distinct from caller.hotel_id) then raise exception 'Gestion de ce compte non autorisée' using errcode='42501';end if;
 if p_nom is null or length(trim(p_nom)) not between 1 and 200 or p_actif is null then raise exception 'Champs invalides' using errcode='23514';end if;
 update public.profiles set nom=trim(p_nom),role=p_role,actif=p_actif,custom_role_id=CASE WHEN p_role=target.role THEN target.custom_role_id ELSE (select id from public.hotel_roles where hotel_id=target.hotel_id and base_role=p_role and is_system=true limit 1) END where id=target.id;
 insert into public.audit_events(hotel_id,actor,table_name,operation,entity_id,before_row,after_row)values(target.hotel_id,caller.id,'profiles','UPDATE',target.id::text,to_jsonb(target),jsonb_build_object('id',target.id,'nom',trim(p_nom),'role',p_role,'actif',p_actif));
 return jsonb_build_object('ok',true);
end $function$
;