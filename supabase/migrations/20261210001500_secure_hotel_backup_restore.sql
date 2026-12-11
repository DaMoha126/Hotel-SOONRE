-- Hotel Soonré: controlled listing, preview and atomic restore of business snapshots.
-- This migration is staged on the test branch only. Do not apply to production without explicit approval.

create or replace function public.list_hotel_backups(p_hotel uuid)
returns table(
  backup_id uuid,
  created_at timestamptz,
  kind text,
  format_version integer,
  fingerprint_valid boolean,
  size_bytes bigint,
  restore_tested_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform private.check_backup_access(p_hotel);
  return query
    select b.id,b.created_at,b.kind,b.format_version,
      (b.fingerprint=md5(b.snapshot::text)),
      octet_length(b.snapshot::text)::bigint,b.restore_tested_at
    from private.hotel_backups b
    where b.hotel_id=p_hotel
    order by b.created_at desc,b.id desc;
end
$function$;

create or replace function public.preview_hotel_backup(p_hotel uuid,p_backup_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  b private.hotel_backups%rowtype;
  counts jsonb;
begin
  perform private.check_backup_access(p_hotel);
  select * into b from private.hotel_backups
   where id=p_backup_id and hotel_id=p_hotel;
  if not found then raise exception 'Sauvegarde introuvable pour cet hôtel' using errcode='P0002';end if;
  if b.fingerprint<>md5(b.snapshot::text) then raise exception 'Empreinte de sauvegarde invalide' using errcode='22000';end if;
  counts:=jsonb_build_object(
    'clients',jsonb_array_length(coalesce(b.snapshot->'clients','[]'::jsonb)),
    'chambres',jsonb_array_length(coalesce(b.snapshot->'chambres','[]'::jsonb)),
    'reservations',jsonb_array_length(coalesce(b.snapshot->'reservations','[]'::jsonb)),
    'factures',jsonb_array_length(coalesce(b.snapshot->'factures','[]'::jsonb)),
    'commandes',jsonb_array_length(coalesce(b.snapshot->'commandes','[]'::jsonb)),
    'stock',jsonb_array_length(coalesce(b.snapshot->'stock','[]'::jsonb)),
    'mouvements_stock',jsonb_array_length(coalesce(b.snapshot->'mouvements_stock','[]'::jsonb)),
    'depenses',jsonb_array_length(coalesce(b.snapshot->'depenses','[]'::jsonb)),
    'caisse',jsonb_array_length(coalesce(b.snapshot->'caisse','[]'::jsonb)),
    'sessions_caisse',jsonb_array_length(coalesce(b.snapshot->'sessions_caisse','[]'::jsonb)),
    'menu',jsonb_array_length(coalesce(b.snapshot->'menu','[]'::jsonb)),
    'app_collections',jsonb_array_length(coalesce(b.snapshot->'app_collections','[]'::jsonb)),
    'facture_sources',jsonb_array_length(coalesce(b.snapshot->'facture_sources','[]'::jsonb)),
    'hotel_messages',jsonb_array_length(coalesce(b.snapshot->'hotel_messages','[]'::jsonb)),
    'financial_operations',jsonb_array_length(coalesce(b.snapshot->'financial_operations','[]'::jsonb))
  );
  return jsonb_build_object(
    'backup_id',b.id,'hotel_id',b.hotel_id,'created_at',b.created_at,
    'kind',b.kind,'format_version',b.format_version,
    'fingerprint_valid',true,'size_bytes',octet_length(b.snapshot::text),
    'counts',counts
  );
end
$function$;

create or replace function public.restore_hotel_backup(p_hotel uuid,p_backup_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  b private.hotel_backups%rowtype;
  v_before_id uuid;
  t text;
  v_tables text[]:=array[
    'clients','chambres','menu','stock','sessions_caisse','reservations',
    'factures','commandes','mouvements_stock','depenses','caisse',
    'app_collections','facture_sources','hotel_messages'
  ];
begin
  perform private.check_backup_access(p_hotel);
  perform pg_advisory_xact_lock(hashtextextended('hotel-restore:'||p_hotel::text,0));

  select * into b from private.hotel_backups
   where id=p_backup_id and hotel_id=p_hotel for update;
  if not found then raise exception 'Sauvegarde introuvable pour cet hôtel' using errcode='P0002';end if;
  if b.format_version<>1 then raise exception 'Version de sauvegarde serveur non prise en charge' using errcode='22000';end if;
  if b.fingerprint<>md5(b.snapshot::text) then raise exception 'Empreinte de sauvegarde invalide' using errcode='22000';end if;

  foreach t in array (v_tables||array['financial_operations']) loop
    if jsonb_typeof(b.snapshot->t) is distinct from 'array' then
      raise exception 'Snapshot incomplet ou invalide : %',t using errcode='22000';
    end if;
    if exists(
      select 1 from jsonb_array_elements(b.snapshot->t) as row_data(value)
      where value->>'hotel_id' is distinct from p_hotel::text
    ) then
      raise exception 'La sauvegarde contient des données appartenant à un autre hôtel (%).',t using errcode='22000';
    end if;
  end loop;

  -- Keep a fresh pre-restore snapshot outside the rollback subtransaction.
  v_before_id:=private.save_business_backup(p_hotel,'pre_restore');

  begin
    -- A check-in cannot be deleted directly: the housekeeping guard requires checkout.
    -- Convert it to a completed stay first. This is inside the rollback subtransaction.
    -- The departure trigger may mark the room dirty; room state is restored below.
    update public.reservations
       set statut='terminee'
     where hotel_id=p_hotel and statut='checkin';

    -- Delete dependants before their referenced rows.
    delete from public.hotel_messages where hotel_id=p_hotel;
    delete from public.facture_sources where hotel_id=p_hotel;
    delete from public.commandes where hotel_id=p_hotel;
    delete from public.caisse where hotel_id=p_hotel;
    delete from public.mouvements_stock where hotel_id=p_hotel;
    delete from public.factures where hotel_id=p_hotel;
    delete from public.reservations where hotel_id=p_hotel;
    delete from public.clients where hotel_id=p_hotel;
    delete from public.chambres where hotel_id=p_hotel;
    delete from public.menu where hotel_id=p_hotel;
    delete from public.stock where hotel_id=p_hotel;
    delete from public.depenses where hotel_id=p_hotel;
    delete from public.sessions_caisse where hotel_id=p_hotel;
    delete from public.app_collections where hotel_id=p_hotel;
    delete from private.hotel_financial_operations where hotel_id=p_hotel;

    -- Restore referenced records before dependants.
    -- Auth users are not part of business snapshots. If an account was deleted
    -- after this backup, preserve the client record but clear its stale auth link.
    insert into public.clients
      select * from jsonb_populate_recordset(
        null::public.clients,
        coalesce((
          select jsonb_agg(
            case
              when row_data.value->>'auth_user_id' is not null
               and not exists (
                 select 1 from auth.users u
                  where u.id::text=row_data.value->>'auth_user_id'
               )
              then jsonb_set(row_data.value,'{auth_user_id}','null'::jsonb,true)
              else row_data.value
            end
          )
          from jsonb_array_elements(b.snapshot->'clients') row_data(value)
        ),'[]'::jsonb)
      );
    -- The two guarded housekeeping updates below each increment version.
    -- Offset only check-in rooms by two on insert so their final version matches
    -- the saved version after both updates.
    insert into public.chambres
      select * from jsonb_populate_recordset(
        null::public.chambres,
        coalesce((
          select jsonb_agg(
            case when exists (
              select 1
                from jsonb_array_elements(b.snapshot->'reservations') r(value)
               where r.value->>'statut'='checkin'
                 and r.value->>'chambre_id'=room_data.value->>'id'
            )
            then jsonb_set(
              room_data.value,
              '{version}',
              to_jsonb(coalesce((room_data.value->>'version')::bigint,1)-2)
            )
            else room_data.value end
          )
          from jsonb_array_elements(b.snapshot->'chambres') room_data(value)
        ),'[]'::jsonb)
      );
    insert into public.menu select * from jsonb_populate_recordset(null::public.menu,b.snapshot->'menu');
    insert into public.stock select * from jsonb_populate_recordset(null::public.stock,b.snapshot->'stock');
    insert into public.sessions_caisse select * from jsonb_populate_recordset(null::public.sessions_caisse,b.snapshot->'sessions_caisse');

    -- Historical check-ins may reference rooms whose saved housekeeping state is dirty.
    -- Temporarily make only those rooms eligible for the guarded check-in insert.
    update public.chambres c
       set statut='libre',etat_menage='propre'
     where c.hotel_id=p_hotel
       and exists (
         select 1
           from jsonb_array_elements(b.snapshot->'reservations') r(value)
          where r.value->>'statut'='checkin'
            and r.value->>'chambre_id'=c.id
       );

    insert into public.reservations select * from jsonb_populate_recordset(null::public.reservations,b.snapshot->'reservations');

    -- Reinstate the exact saved room status and housekeeping state after check-ins exist.
    -- The room guard allows this trusted SECURITY DEFINER restore path.
    update public.chambres c
       set statut=room_data.value->>'statut',
           etat_menage=room_data.value->>'etat_menage'
      from jsonb_array_elements(b.snapshot->'chambres') room_data(value)
     where c.hotel_id=p_hotel
       and c.id=room_data.value->>'id'
       and exists (
         select 1
           from jsonb_array_elements(b.snapshot->'reservations') r(value)
          where r.value->>'statut'='checkin'
            and r.value->>'chambre_id'=c.id
       );
    insert into public.factures select * from jsonb_populate_recordset(null::public.factures,b.snapshot->'factures');
    insert into public.commandes select * from jsonb_populate_recordset(null::public.commandes,b.snapshot->'commandes');
    insert into public.mouvements_stock select * from jsonb_populate_recordset(null::public.mouvements_stock,b.snapshot->'mouvements_stock');
    insert into public.depenses select * from jsonb_populate_recordset(null::public.depenses,b.snapshot->'depenses');
    insert into public.caisse select * from jsonb_populate_recordset(null::public.caisse,b.snapshot->'caisse');
    insert into public.app_collections select * from jsonb_populate_recordset(null::public.app_collections,b.snapshot->'app_collections');
    insert into public.facture_sources select * from jsonb_populate_recordset(null::public.facture_sources,b.snapshot->'facture_sources');
    -- Profiles are not part of business snapshots either. Keep historical
    -- author labels, but clear an auteur_id whose profile has since been removed.
    insert into public.hotel_messages overriding system value
      select * from jsonb_populate_recordset(
        null::public.hotel_messages,
        coalesce((
          select jsonb_agg(
            case
              when row_data.value->>'auteur_id' is not null
               and not exists (
                 select 1 from public.profiles p
                  where p.id::text=row_data.value->>'auteur_id'
               )
              then jsonb_set(row_data.value,'{auteur_id}','null'::jsonb,true)
              else row_data.value
            end
          )
          from jsonb_array_elements(b.snapshot->'hotel_messages') row_data(value)
        ),'[]'::jsonb)
      );
    -- Explicit IDs do not advance an identity sequence. Keep the shared sequence
    -- above every message ID still present across all hotels.
    perform pg_catalog.setval(
      pg_catalog.pg_get_serial_sequence('public.hotel_messages','id')::regclass,
      coalesce((select max(id) from public.hotel_messages),1),
      exists(select 1 from public.hotel_messages)
    );
    -- Read cursors are intentionally reset because the restored message history may be older.
    update public.hotel_message_reads set last_id=0,updated_at=now() where hotel_id=p_hotel;
    insert into private.hotel_financial_operations
      select * from jsonb_populate_recordset(null::private.hotel_financial_operations,b.snapshot->'financial_operations');

    update private.hotel_backups set restore_tested_at=now() where id=p_backup_id and hotel_id=p_hotel;
  exception when others then
    return jsonb_build_object(
      'success',false,'error',sqlerrm,
      'pre_restore_backup_id',v_before_id,
      'message','La restauration a été annulée intégralement. La sauvegarde préalable a été conservée.'
    );
  end;

  return jsonb_build_object(
    'success',true,'backup_id',p_backup_id,'pre_restore_backup_id',v_before_id,
    'restored_at',now(),'message','Restauration terminée. La sauvegarde préalable est conservée.'
  );
end
$function$;

revoke all on function public.list_hotel_backups(uuid) from public,anon;
revoke all on function public.preview_hotel_backup(uuid,uuid) from public,anon;
revoke all on function public.restore_hotel_backup(uuid,uuid) from public,anon;
grant execute on function public.list_hotel_backups(uuid) to authenticated;
grant execute on function public.preview_hotel_backup(uuid,uuid) to authenticated;
grant execute on function public.restore_hotel_backup(uuid,uuid) to authenticated;
