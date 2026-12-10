create schema if not exists private;
create extension if not exists pgcrypto;
create role anon nologin;
create role authenticated nologin;

create table public.hotels(id uuid primary key, nom text not null);
insert into public.hotels values
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Hotel test A'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Hotel test B');

create table public.clients(id text primary key, hotel_id uuid not null, nom text not null);
create table public.chambres(
 id text primary key, hotel_id uuid not null, numero text, statut text not null default 'libre',
 etat_menage text not null default 'a_verifier', version bigint not null default 1,
 menage_modifie_at timestamptz, menage_modifie_par uuid
);
create table public.menu(id text primary key, hotel_id uuid not null);
create table public.stock(id text primary key, hotel_id uuid not null);
create table public.sessions_caisse(id text primary key, hotel_id uuid not null);
create table public.reservations(
 id text primary key, hotel_id uuid not null, client_id text, chambre_id text,
 statut text not null default 'confirmee'
);
create table public.factures(id text primary key, hotel_id uuid not null, client_id text);
create table public.commandes(id text primary key, hotel_id uuid not null);
create table public.mouvements_stock(id text primary key, hotel_id uuid not null);
create table public.depenses(id text primary key, hotel_id uuid not null);
create table public.caisse(id text primary key, hotel_id uuid not null);
create table public.app_collections(id text primary key, hotel_id uuid not null);
create table public.facture_sources(
 hotel_id uuid not null, source_type text not null, source_id text not null,
 facture_id text, montant numeric not null default 0, paye numeric not null default 0,
 primary key(hotel_id,source_type,source_id)
);
create table public.hotel_messages(
 id bigint generated always as identity primary key, hotel_id uuid not null, texte text not null
);
create table public.hotel_message_reads(
 hotel_id uuid not null, user_id uuid not null, last_id bigint not null default 0,
 updated_at timestamptz not null default now(), primary key(hotel_id,user_id)
);
create table private.hotel_financial_operations(
 operation uuid primary key, hotel_id uuid not null, kind text, document_id text,
 payload jsonb, result jsonb, created_at timestamptz default now()
);
create table private.hotel_backups(
 id uuid primary key default gen_random_uuid(), hotel_id uuid not null,
 created_at timestamptz default now(), kind text not null,
 format_version integer not null default 1, snapshot jsonb not null,
 fingerprint text not null, restore_tested_at timestamptz
);

create or replace function private.check_backup_access(p_hotel uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if current_setting('test.allowed_hotel',true) is distinct from p_hotel::text then
   raise exception 'forbidden' using errcode='42501';
 end if;
end $$;

create or replace function private.business_snapshot(p_hotel uuid)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'clients',coalesce((select jsonb_agg(to_jsonb(x)) from public.clients x where hotel_id=p_hotel),'[]'::jsonb),
  'chambres',coalesce((select jsonb_agg(to_jsonb(x)) from public.chambres x where hotel_id=p_hotel),'[]'::jsonb),
  'menu',coalesce((select jsonb_agg(to_jsonb(x)) from public.menu x where hotel_id=p_hotel),'[]'::jsonb),
  'stock',coalesce((select jsonb_agg(to_jsonb(x)) from public.stock x where hotel_id=p_hotel),'[]'::jsonb),
  'sessions_caisse',coalesce((select jsonb_agg(to_jsonb(x)) from public.sessions_caisse x where hotel_id=p_hotel),'[]'::jsonb),
  'reservations',coalesce((select jsonb_agg(to_jsonb(x)) from public.reservations x where hotel_id=p_hotel),'[]'::jsonb),
  'factures',coalesce((select jsonb_agg(to_jsonb(x)) from public.factures x where hotel_id=p_hotel),'[]'::jsonb),
  'commandes',coalesce((select jsonb_agg(to_jsonb(x)) from public.commandes x where hotel_id=p_hotel),'[]'::jsonb),
  'mouvements_stock',coalesce((select jsonb_agg(to_jsonb(x)) from public.mouvements_stock x where hotel_id=p_hotel),'[]'::jsonb),
  'depenses',coalesce((select jsonb_agg(to_jsonb(x)) from public.depenses x where hotel_id=p_hotel),'[]'::jsonb),
  'caisse',coalesce((select jsonb_agg(to_jsonb(x)) from public.caisse x where hotel_id=p_hotel),'[]'::jsonb),
  'app_collections',coalesce((select jsonb_agg(to_jsonb(x)) from public.app_collections x where hotel_id=p_hotel),'[]'::jsonb),
  'facture_sources',coalesce((select jsonb_agg(to_jsonb(x)) from public.facture_sources x where hotel_id=p_hotel),'[]'::jsonb),
  'hotel_messages',coalesce((select jsonb_agg(to_jsonb(x)) from public.hotel_messages x where hotel_id=p_hotel),'[]'::jsonb),
  'financial_operations',coalesce((select jsonb_agg(to_jsonb(x)) from private.hotel_financial_operations x where hotel_id=p_hotel),'[]'::jsonb)
 )
$$;

create or replace function private.save_business_backup(p_hotel uuid,p_kind text)
returns uuid language plpgsql security definer set search_path='' as $$
declare s jsonb; new_id uuid;
begin
 s:=private.business_snapshot(p_hotel);
 insert into private.hotel_backups(hotel_id,kind,format_version,snapshot,fingerprint)
 values(p_hotel,p_kind,1,s,md5(s::text)) returning id into new_id;
 return new_id;
end $$;

create or replace function test_guard_room_version()
returns trigger language plpgsql as $$
begin
 if new.statut is distinct from old.statut or new.etat_menage is distinct from old.etat_menage then
   new.version:=old.version+1;
 end if;
 return new;
end $$;
create trigger test_room_version before update on public.chambres
for each row execute function test_guard_room_version();

create or replace function test_guard_reservation()
returns trigger language plpgsql as $$
declare room public.chambres%rowtype;
begin
 if tg_op='DELETE' then
   if old.statut='checkin' then raise exception 'check-out required before delete'; end if;
   return old;
 end if;
 if new.statut='checkin' then
   select * into room from public.chambres where id=new.chambre_id and hotel_id=new.hotel_id;
   if not found or room.etat_menage<>'propre' then raise exception 'room must be clean'; end if;
 end if;
 return new;
end $$;
create trigger test_reservation_guard before insert or delete on public.reservations
for each row execute function test_guard_reservation();

create or replace function test_departure_room()
returns trigger language plpgsql as $$
begin
 if old.statut='checkin' and new.statut='terminee' then
  update public.chambres set statut='libre',etat_menage='a_nettoyer' where id=old.chambre_id and hotel_id=old.hotel_id;
 end if;
 return new;
end $$;
create trigger test_reservation_departure after update on public.reservations
for each row execute function test_departure_room();

insert into public.clients values ('client-a','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Client A');
insert into public.chambres(id,hotel_id,numero,statut,etat_menage,version)
values ('room-a','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','01','occupee','a_nettoyer',7),
       ('room-b','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','02','libre','propre',3);
insert into public.reservations values
('stay-a','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','client-a','room-a','confirmee');
update public.reservations set statut='checkin' where id='stay-a';
insert into public.hotel_messages(hotel_id,texte)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','message hotel A'),
       ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','message hotel B');
insert into public.hotel_message_reads(hotel_id,user_id,last_id)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','cccccccc-cccc-4ccc-8ccc-cccccccccccc',999);
insert into private.hotel_financial_operations(operation,hotel_id,kind,document_id,payload,result)
values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','test','doc-a','{}','{}');

select private.save_business_backup('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','daily') as test_backup_id \gset
