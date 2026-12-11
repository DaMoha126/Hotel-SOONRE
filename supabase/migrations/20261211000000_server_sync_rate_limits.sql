-- Hotel Soonré: server-side quotas for authenticated synchronization.
-- Staged on the isolated test branch. Never apply to production without approval.

create table if not exists private.sync_rate_limits (
  scope_type text not null check (scope_type in ('user','hotel')),
  scope_id uuid not null,
  window_started_at timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  row_count integer not null default 0 check (row_count >= 0),
  primary key (scope_type, scope_id)
);

alter table private.sync_rate_limits enable row level security;
revoke all on table private.sync_rate_limits from public, anon, authenticated;

create or replace function private.consume_sync_quota(
  p_hotel uuid,
  p_user uuid,
  p_rows integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_scope record;
  v_ok boolean;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if auth.uid() is null
     or p_user is distinct from auth.uid()
     or private.mon_role() is null
     or p_hotel is null
     or (not private.is_super_admin() and p_hotel is distinct from private.mon_hotel_id()) then
    raise exception 'Accès refusé' using errcode='42501';
  end if;

  if p_rows is null or p_rows < 0 or p_rows > 2000 then
    raise exception 'Volume de synchronisation invalide' using errcode='22023';
  end if;

  -- Two independent ceilings: one for the account and one for the whole hotel.
  -- Atomic UPSERT conditions serialize concurrent calls on each quota row.
  for v_scope in
    select 'user'::text as kind, p_user as id, 60::integer as max_requests, 6000::integer as max_rows
    union all
    select 'hotel'::text, p_hotel, 180, 18000
  loop
    v_ok := null;
    insert into private.sync_rate_limits as q
      (scope_type, scope_id, window_started_at, request_count, row_count)
    values (v_scope.kind, v_scope.id, v_now, 1, p_rows)
    on conflict (scope_type, scope_id) do update
      set window_started_at = case
            when q.window_started_at <= v_now - interval '1 minute' then v_now
            else q.window_started_at end,
          request_count = case
            when q.window_started_at <= v_now - interval '1 minute' then 1
            else q.request_count + 1 end,
          row_count = case
            when q.window_started_at <= v_now - interval '1 minute' then p_rows
            else q.row_count + p_rows end
      where q.window_started_at <= v_now - interval '1 minute'
         or (q.request_count < v_scope.max_requests
             and q.row_count + p_rows <= v_scope.max_rows)
    returning true into v_ok;

    if v_ok is distinct from true then
      raise exception 'Trop de synchronisations en peu de temps. Patientez une minute puis réessayez.'
        using errcode='PT429',
              detail = pg_catalog.format('Limite %s atteinte: %s requêtes/minute ou %s lignes/minute.',
                                         v_scope.kind, v_scope.max_requests, v_scope.max_rows);
    end if;
  end loop;
end
$function$;

revoke all on function private.consume_sync_quota(uuid,uuid,integer) from public, anon;
grant execute on function private.consume_sync_quota(uuid,uuid,integer) to authenticated;

create or replace function public.sync_hotel_changes(p_hotel uuid, p_changes jsonb)
returns jsonb
language plpgsql
set search_path to ''
as $function$
declare
  affected integer;
  change jsonb;
  row_data jsonb;
  previous jsonb;
  t text;
  rowid text;
  expected bigint;
  assignments text;
  output jsonb := '[]'::jsonb;
begin
  if auth.uid() is null
     or private.mon_role() is null
     or (not private.is_super_admin() and p_hotel is distinct from private.mon_hotel_id()) then
    raise exception 'Accès refusé' using errcode='42501';
  end if;

  if p_changes is null
     or jsonb_typeof(p_changes) <> 'array'
     or jsonb_array_length(p_changes) > 2000 then
    raise exception 'Lot invalide';
  end if;

  perform private.consume_sync_quota(p_hotel, auth.uid(), jsonb_array_length(p_changes));

  for change in select value from jsonb_array_elements(p_changes) loop
    t := change->>'table';
    rowid := change->>'id';
    expected := (change->>'version')::bigint;

    if t <> all(array['chambres','clients','reservations','factures','menu','commandes','stock','mouvements_stock','depenses','caisse','sessions_caisse','app_collections'])
       or t is null or rowid is null then
      raise exception 'Table ou identifiant invalide';
    end if;

    execute format('select to_jsonb(x) from public.%I x where id=$1 and hotel_id=$2 for update', t)
      into previous using rowid, p_hotel;

    if expected is null then
      if previous is not null then
        raise exception 'Conflit : cet élément existe déjà' using errcode='40001';
      end if;
    elsif previous is null or (previous->>'version')::bigint <> expected then
      raise exception 'Conflit : données modifiées sur un autre poste. Rechargez avant de réessayer.' using errcode='40001';
    end if;

    if change->>'delete'='true' then
      execute format('delete from public.%I where id=$1 and hotel_id=$2', t) using rowid, p_hotel;
      get diagnostics affected = row_count;
      if affected <> 1 then raise exception 'Suppression refusée' using errcode='42501'; end if;
      output := output || jsonb_build_array(jsonb_build_object('table',t,'id',rowid,'deleted',true));
    else
      row_data := coalesce(previous,'{}'::jsonb)
        || coalesce(change->'data','{}'::jsonb)
        || jsonb_build_object('id',rowid,'hotel_id',p_hotel,'version',coalesce(expected,1));
      if previous is null then
        execute format('insert into public.%I select (jsonb_populate_record(null::public.%I,$1)).* returning to_jsonb(%I.*)',t,t,t)
          into row_data using row_data;
      else
        select string_agg(format('%1$I=r.%1$I',a.attname),',')
          into assignments
          from pg_attribute a
         where a.attrelid=format('public.%I',t)::regclass
           and a.attnum>0 and not a.attisdropped
           and a.attname not in ('id','hotel_id','version');
        execute format('update public.%1$I x set %2$s from jsonb_populate_record(null::public.%1$I,$1) r where x.id=$2 and x.hotel_id=$3 returning to_jsonb(x.*)',t,assignments)
          into row_data using row_data,rowid,p_hotel;
        if row_data is null then raise exception 'Modification refusée' using errcode='42501'; end if;
      end if;
      output := output || jsonb_build_array(jsonb_build_object('table',t,'id',rowid,'version',(row_data->>'version')::bigint));
    end if;
  end loop;

  return output;
end
$function$;

revoke all on function public.sync_hotel_changes(uuid,jsonb) from public, anon;
grant execute on function public.sync_hotel_changes(uuid,jsonb) to authenticated;
