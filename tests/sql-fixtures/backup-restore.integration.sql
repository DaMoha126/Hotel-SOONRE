\set ON_ERROR_STOP on
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
select set_config('test.role','Gérant',false);
select set_config('test.hotel_id','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
select set_config('test.is_super_admin','false',false);

-- Authorization matrix mirrors the production check_backup_access predicate.
do $auth_matrix$
begin
 begin
  perform public.list_hotel_backups('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  raise exception 'manager accessed another hotel backups';
 exception when insufficient_privilege then null;
 end;
 perform set_config('test.role','Accueil / Réception',false);
 begin
  perform public.list_hotel_backups('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  raise exception 'reception role accessed backups';
 exception when insufficient_privilege then null;
 end;
 perform set_config('request.jwt.claim.sub','',false);
 perform set_config('test.role','Gérant',false);
 begin
  perform public.list_hotel_backups('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  raise exception 'anonymous request accessed backups';
 exception when insufficient_privilege then null;
 end;
 perform set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
 perform set_config('test.role','Super Administrateur',false);
 perform set_config('test.is_super_admin','true',false);
 if (select count(*) from public.list_hotel_backups('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'))<>0
 then raise exception 'super admin could not query the other hotel'; end if;
 perform set_config('test.role','Gérant',false);
 perform set_config('test.is_super_admin','false',false);
end $auth_matrix$;

select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
select set_config('test.role','Gérant',false);
select set_config('test.hotel_id','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
select set_config('test.is_super_admin','false',false);

do $main_restore$
declare b uuid; preview jsonb; result jsonb; room public.chambres%rowtype; reads bigint; seq_next bigint; audit_before bigint;
begin
 select id into b from private.hotel_backups where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and kind='daily';
 if b is null then raise exception 'fixture backup missing'; end if;

 if (select count(*) from public.list_hotel_backups('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'))<>1
 then raise exception 'backup listing failed'; end if;

 preview:=public.preview_hotel_backup('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b);
 if preview->'counts'->>'reservations'<>'1' then raise exception 'preview count mismatch: %',preview; end if;

 -- A matching foreign key is not enough: references must belong to the same hotel.
 begin
  insert into public.reservations(id,hotel_id,client_id,chambre_id,arrivee,depart,montant)
  values('cross-hotel','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','client-a','room-b','2026-12-10','2026-12-11',1000);
  raise exception 'cross-hotel reference unexpectedly accepted';
 exception when sqlstate '23503' then null;
 end;

 update public.clients set nom='Client modifié après sauvegarde' where id='client-a';
 update public.chambres set statut='libre',etat_menage='propre' where id='room-a';
 -- The business snapshot must survive deletion of linked auth/profile records.
 delete from auth.users where id='99999999-9999-4999-8999-999999999999';
 delete from public.profiles where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 insert into public.hotel_messages(client_id,hotel_id,auteur_nom,auteur_role,texte)
 values ('ffffffff-ffff-4fff-8fff-ffffffffffff','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Test','Gérant','message ajouté après sauvegarde');

 select count(*) into audit_before from public.audit_events where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 result:=public.restore_hotel_backup('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b);
 if result->>'success'<>'true' then raise exception 'restore failed: %',result; end if;

 if (select count(*) from public.audit_events where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')<=audit_before
 then raise exception 'restore did not emit audit events'; end if;
 if not exists(select 1 from public.audit_events where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and table_name='clients' and operation='DELETE')
    or not exists(select 1 from public.audit_events where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and table_name='clients' and operation='INSERT')
 then raise exception 'client restore audit trail incomplete'; end if;
 if (select nom from public.clients where id='client-a')<>'Client A'
 then raise exception 'client snapshot not restored'; end if;
 if (select auth_user_id from public.clients where id='client-a') is not null
 then raise exception 'deleted auth user link was not cleared'; end if;
 select * into room from public.chambres where id='room-a';
 if room.statut<>'occupee' or room.etat_menage<>'a_nettoyer' or room.version<>7
 then raise exception 'check-in room state/version mismatch: %',row_to_json(room); end if;
 if (select statut from public.reservations where id='stay-a')<>'checkin'
 then raise exception 'check-in reservation not restored'; end if;
 if (select count(*) from public.hotel_messages where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')<>1
 then raise exception 'message history not restored'; end if;
 if (select auteur_id from public.hotel_messages where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') is not null
 then raise exception 'deleted profile author link was not cleared'; end if;
 if (select last_id from public.hotel_message_reads where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')<>0
 then raise exception 'message read cursor not reset'; end if;
 if (select count(*) from public.hotel_messages where hotel_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')<>1
 then raise exception 'other hotel messages were modified'; end if;
 seq_next:=nextval('public.hotel_messages_id_seq');
 if seq_next<=(select max(id) from public.hotel_messages) then raise exception 'identity sequence not advanced'; end if;
 if not exists(select 1 from private.hotel_backups where id=b and restore_tested_at is not null)
 then raise exception 'restore_tested_at not written'; end if;
end $main_restore$;

-- A forced insert failure must return success=false and roll back every partial change.
create or replace function public.test_fail_client_restore()
returns trigger language plpgsql as $$
begin
 if current_setting('test.fail_restore',true)='yes' then raise exception 'fixture forced failure'; end if;
 return new;
end $$;
create trigger test_fail_client_restore before insert on public.clients
for each row execute function public.test_fail_client_restore();

select set_config('test.fail_restore','yes',false);
do $$
declare b uuid; result jsonb; audit_before bigint;
begin
 select id into b from private.hotel_backups where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and kind='daily';
 update public.clients set nom='État avant tentative en échec' where id='client-a';
 select count(*) into audit_before from public.audit_events where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 result:=public.restore_hotel_backup('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b);
 if result->>'success'<>'false' then raise exception 'expected controlled failure, got %',result; end if;
 if (select nom from public.clients where id='client-a')<>'État avant tentative en échec'
 then raise exception 'failed restore did not roll back changes'; end if;
 if (select count(*) from public.audit_events where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')<>audit_before
 then raise exception 'failed restore leaked audit events'; end if;
 if not exists(select 1 from private.hotel_backups where id=(result->>'pre_restore_backup_id')::uuid and kind='pre_restore')
 then raise exception 'pre-restore safety backup missing'; end if;
end $$;
select 'PASS PostgreSQL fixture: listing, preview, check-in restore, room version, identity sequence, hotel isolation and atomic rollback' as result;


-- Server-side sync quota integration: per-user request cap, row budget,
-- per-hotel isolation, and expiry of the fixed one-minute window.
delete from private.sync_rate_limits;
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
select set_config('test.role','Gérant',false);
select set_config('test.hotel_id','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
select set_config('test.is_super_admin','false',false);

do $sync_quota$
declare i integer; rejected boolean;
begin
  for i in 1..60 loop
    perform private.consume_sync_quota('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',1);
  end loop;
  rejected := false;
  begin
    perform private.consume_sync_quota('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',1);
  exception when sqlstate 'PT429' then rejected := true;
  end;
  if not rejected then raise exception '61st user request was not rate limited'; end if;

  -- A different user on the same hotel has a separate user bucket.
  perform set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',false);
  perform private.consume_sync_quota('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',1);

  -- A new window is accepted after expiry.
  update private.sync_rate_limits
     set window_started_at=clock_timestamp()-interval '2 minutes'
   where scope_type in ('user','hotel');
  perform private.consume_sync_quota('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',1);

  -- A request cannot consume quota on behalf of another authenticated user.
  rejected := false;
  begin
    perform private.consume_sync_quota('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',1);
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then raise exception 'quota helper accepted a forged user id'; end if;

  -- The per-hotel ceiling is shared by accounts, independently of user ceilings.
  delete from private.sync_rate_limits where scope_type='hotel';
  perform set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
  for i in 1..180 loop
    perform set_config('request.jwt.claim.sub',
      md5('quota-user-' || ((i-1)/45)::text),false);
    perform private.consume_sync_quota('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      md5('quota-user-' || ((i-1)/45)::text)::uuid,0);
  end loop;
  perform set_config('request.jwt.claim.sub',md5('quota-user-0'),false);
  rejected := false;
  begin
    perform private.consume_sync_quota('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      md5('quota-user-0')::uuid,0);
  exception when sqlstate 'PT429' then rejected := true;
  end;
  if not rejected then raise exception '181st hotel request was not rate limited'; end if;
end
$sync_quota$;

select 'PASS server-side sync quotas: per-user, per-hotel, identity binding, expiry and HTTP 429' as result;


-- Row-volume ceilings: 6,000 rows per user and 18,000 rows per hotel.
delete from private.sync_rate_limits;
do $sync_row_quota$
declare i integer; rejected boolean; v_user uuid;
begin
  perform set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
  for i in 1..30 loop
    perform private.consume_sync_quota('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',200);
  end loop;
  rejected := false;
  begin
    perform private.consume_sync_quota('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',1);
  exception when sqlstate 'PT429' then rejected := true;
  end;
  if not rejected then raise exception 'user row budget of 6,000 was not enforced'; end if;

  delete from private.sync_rate_limits;
  for i in 1..90 loop
    v_user := md5('hotel-row-user-' || ((i-1)/30)::text)::uuid;
    perform set_config('request.jwt.claim.sub',v_user::text,false);
    perform private.consume_sync_quota('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',v_user,200);
  end loop;
  v_user := md5('hotel-row-overflow-user')::uuid;
  perform set_config('request.jwt.claim.sub',v_user::text,false);
  rejected := false;
  begin
    perform private.consume_sync_quota('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',v_user,1);
  exception when sqlstate 'PT429' then rejected := true;
  end;
  if not rejected then raise exception 'hotel row budget of 18,000 was not enforced'; end if;
end
$sync_row_quota$;
select 'PASS server-side sync row budgets: 6,000 per user and 18,000 per hotel' as result;


-- Privileged Edge Function quotas: caller identity, hotel isolation,
-- action-specific windows, per-user ceilings, shared hotel ceilings and expiry.
insert into public.profiles(id,role,hotel_id,actif)
values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Gérant','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true),
       ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','Gérant','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true)
on conflict(id) do update set role=excluded.role,hotel_id=excluded.hotel_id,actif=true;

do $edge_quota$
declare i integer; rejected boolean; v_user uuid;
begin
  if has_function_privilege('anon','public.consume_edge_quota(text,text,uuid)','EXECUTE')
     or not has_function_privilege('authenticated','public.consume_edge_quota(text,text,uuid)','EXECUTE') then
    raise exception 'Edge quota RPC grants are incorrect';
  end if;

  delete from private.edge_rate_limits;
  perform set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
  perform set_config('test.role','Gérant',false);
  perform set_config('test.hotel_id','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
  for i in 1..10 loop
    perform public.consume_edge_quota('create-user','user','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  end loop;
  rejected := false;
  begin
    perform public.consume_edge_quota('create-user','user','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  exception when sqlstate 'PT429' then rejected := true;
  end;
  if not rejected then raise exception '11th create-user request was not limited'; end if;

  for i in 1..5 loop
    perform public.consume_edge_quota('reset-password','user','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  end loop;
  rejected := false;
  begin
    perform public.consume_edge_quota('reset-password','user','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  exception when sqlstate 'PT429' then rejected := true;
  end;
  if not rejected then raise exception '6th reset-password request was not limited'; end if;

  perform set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',false);
  perform public.consume_edge_quota('create-user','user','dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  perform public.consume_edge_quota('create-user','hotel','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

  rejected := false;
  begin
    perform public.consume_edge_quota('create-user','user','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then raise exception 'forged user quota scope accepted'; end if;
  rejected := false;
  begin
    perform public.consume_edge_quota('create-user','hotel','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then raise exception 'foreign hotel quota scope accepted'; end if;

  update public.profiles set actif=false where id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  rejected := false;
  begin
    perform public.consume_edge_quota('create-user','user','dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then raise exception 'inactive account consumed privileged quota'; end if;
  update public.profiles set actif=true,role='Accueil / Réception' where id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  rejected := false;
  begin
    perform public.consume_edge_quota('create-user','user','dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then raise exception 'reception account consumed privileged quota'; end if;
  update public.profiles set role='Gérant' where id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';

  update private.edge_rate_limits set window_started_at=clock_timestamp()-interval '16 minutes';
  perform set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
  perform public.consume_edge_quota('reset-password','user','cccccccc-cccc-4ccc-8ccc-cccccccccccc');

  delete from private.edge_rate_limits;
  for i in 1..7 loop
    v_user := md5('edge-hotel-user-' || i::text)::uuid;
    insert into public.profiles(id,role,hotel_id,actif)
    values(v_user,'Gérant','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true)
    on conflict(id) do update set role='Gérant',hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',actif=true;
  end loop;
  for i in 1..50 loop
    v_user := md5('edge-hotel-user-' || (((i-1)/9)+1)::text)::uuid;
    perform set_config('request.jwt.claim.sub',v_user::text,false);
    perform public.consume_edge_quota('create-user','user',v_user);
    perform public.consume_edge_quota('create-user','hotel','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  end loop;
  v_user := md5('edge-hotel-user-7')::uuid;
  perform set_config('request.jwt.claim.sub',v_user::text,false);
  rejected := false;
  begin
    perform public.consume_edge_quota('create-user','hotel','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  exception when sqlstate 'PT429' then rejected := true;
  end;
  if not rejected then raise exception '51st hotel create-user request was not limited'; end if;

  perform set_config('request.jwt.claim.sub','',false);
  rejected := false;
  begin
    perform public.consume_edge_quota('create-user','user','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then raise exception 'unauthenticated Edge quota request accepted'; end if;
end
$edge_quota$;
select 'PASS Edge Function quotas: identity, hotel scope, role/active checks, action isolation, expiry and HTTP 429' as result;
