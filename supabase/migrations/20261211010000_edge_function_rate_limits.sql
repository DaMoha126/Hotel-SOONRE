-- Hotel Soonré: server-side rate limits for privileged account-management Edge Functions.
-- Staged on the isolated GitHub test branch; not applied to the hosted Supabase project.

create table if not exists private.edge_rate_limits (
  scope_type text not null check (scope_type in ('user','hotel')),
  scope_id uuid not null,
  action text not null check (action in ('create-user','reset-password')),
  window_started_at timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (scope_type, scope_id, action)
);

alter table private.edge_rate_limits enable row level security;
revoke all on table private.edge_rate_limits from public, anon, authenticated;

create or replace function public.consume_edge_quota(
  p_action text,
  p_scope_type text,
  p_scope_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_limit integer;
  v_window integer;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_ok boolean;
  v_profile record;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode='42501';
  end if;

  select p.role, p.hotel_id, p.actif
    into v_profile
    from public.profiles p
   where p.id = auth.uid();

  if not found or v_profile.actif is distinct from true
     or coalesce(v_profile.role,'') not in ('Gérant','Directeur Général','Super Administrateur') then
    raise exception 'Accès refusé' using errcode='42501';
  end if;

  if p_action = 'create-user' then
    if p_scope_type = 'user' then v_limit := 10; v_window := 3600;
    elsif p_scope_type = 'hotel' then v_limit := 50; v_window := 3600;
    else raise exception 'Portée invalide' using errcode='22023'; end if;
  elsif p_action = 'reset-password' then
    if p_scope_type = 'user' then v_limit := 5; v_window := 900;
    elsif p_scope_type = 'hotel' then v_limit := 30; v_window := 900;
    else raise exception 'Portée invalide' using errcode='22023'; end if;
  else
    raise exception 'Action invalide' using errcode='22023';
  end if;

  if p_scope_id is null
     or (p_scope_type = 'user' and p_scope_id is distinct from auth.uid())
     or (p_scope_type = 'hotel' and not (
       v_profile.role = 'Super Administrateur'
       or p_scope_id is not distinct from v_profile.hotel_id
     )) then
    raise exception 'Portée non autorisée' using errcode='42501';
  end if;

  v_ok := null;
  insert into private.edge_rate_limits as q
    (scope_type, scope_id, action, window_started_at, request_count)
  values (p_scope_type, p_scope_id, p_action, v_now, 1)
  on conflict (scope_type, scope_id, action) do update
    set window_started_at = case
          when q.window_started_at <= v_now - pg_catalog.make_interval(secs => v_window)
            then v_now
          else q.window_started_at end,
        request_count = case
          when q.window_started_at <= v_now - pg_catalog.make_interval(secs => v_window)
            then 1
          else q.request_count + 1 end
    where q.window_started_at <= v_now - pg_catalog.make_interval(secs => v_window)
       or q.request_count < v_limit
  returning true into v_ok;

  if v_ok is distinct from true then
    raise exception 'Trop de demandes. Réessayez après expiration du délai.'
      using errcode='PT429',
            detail=pg_catalog.format('Limite %s atteinte: %s demandes sur %s secondes.',
                                     p_action, v_limit, v_window);
  end if;
end
$function$;

revoke all on function public.consume_edge_quota(text,text,uuid) from public, anon;
grant execute on function public.consume_edge_quota(text,text,uuid) to authenticated;
