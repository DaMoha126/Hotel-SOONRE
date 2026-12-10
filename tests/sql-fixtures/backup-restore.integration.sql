\set ON_ERROR_STOP on
select set_config('test.allowed_hotel','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);

do $$
declare b uuid; preview jsonb; result jsonb; room public.chambres%rowtype; reads bigint; seq_next bigint;
begin
 select id into b from private.hotel_backups where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and kind='daily';
 if b is null then raise exception 'fixture backup missing'; end if;

 if (select count(*) from public.list_hotel_backups('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'))<>1
 then raise exception 'backup listing failed'; end if;

 preview:=public.preview_hotel_backup('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b);
 if preview->'counts'->>'reservations'<>'1' then raise exception 'preview count mismatch: %',preview; end if;

 update public.clients set nom='Client modifié après sauvegarde' where id='client-a';
 update public.chambres set statut='libre',etat_menage='propre' where id='room-a';
 -- The business snapshot must survive deletion of linked auth/profile records.
 delete from auth.users where id='99999999-9999-4999-8999-999999999999';
 delete from public.profiles where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 insert into public.hotel_messages(client_id,hotel_id,auteur_nom,auteur_role,texte)
 values ('ffffffff-ffff-4fff-8fff-ffffffffffff','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Test','Gérant','message ajouté après sauvegarde');

 result:=public.restore_hotel_backup('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b);
 if result->>'success'<>'true' then raise exception 'restore failed: %',result; end if;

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
end $$;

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
declare b uuid; result jsonb;
begin
 select id into b from private.hotel_backups where hotel_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and kind='daily';
 update public.clients set nom='État avant tentative en échec' where id='client-a';
 result:=public.restore_hotel_backup('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b);
 if result->>'success'<>'false' then raise exception 'expected controlled failure, got %',result; end if;
 if (select nom from public.clients where id='client-a')<>'État avant tentative en échec'
 then raise exception 'failed restore did not roll back changes'; end if;
 if not exists(select 1 from private.hotel_backups where id=(result->>'pre_restore_backup_id')::uuid and kind='pre_restore')
 then raise exception 'pre-restore safety backup missing'; end if;
end $$;
select 'PASS PostgreSQL fixture: listing, preview, check-in restore, room version, identity sequence, hotel isolation and atomic rollback' as result;
