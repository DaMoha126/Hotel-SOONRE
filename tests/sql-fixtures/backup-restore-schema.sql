-- Synthetic integration schema aligned to production column order, types and core constraints.
-- It deliberately does not clone Supabase auth/RLS or every production trigger body.
create schema if not exists private;
create schema if not exists auth;
create extension if not exists pgcrypto;
create extension if not exists btree_gist;
create role anon nologin;
create role authenticated nologin;

create table auth.users(id uuid primary key);
create table public.profiles(id uuid primary key, role text, hotel_id uuid, actif boolean not null default true);
create table public.hotels(id uuid primary key, nom text not null);
insert into public.hotels values
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Hotel test A'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Hotel test B');
insert into public.profiles(id,role,hotel_id,actif) values
('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Gérant','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true),
('dddddddd-dddd-4ddd-8ddd-dddddddddddd','Gérant','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
insert into auth.users values ('99999999-9999-4999-8999-999999999999');

create table public.clients(
 id text primary key, hotel_id uuid not null, nom text not null, prenom text,
 type text not null default 'Particulier', tel text, email text, ville text, pays text,
 piece text, num_piece text, note text, created_at timestamptz default now(),
 auth_user_id uuid, version bigint not null default 1,
 constraint clients_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint clients_auth_user_id_fkey foreign key(auth_user_id) references auth.users(id) on delete set null,
 constraint valid_client_name check(length(trim(nom))>0)
);
create table public.chambres(
 id text primary key, hotel_id uuid not null, numero text not null, type text not null,
 bloc text, etage integer default 1, capacite integer default 1, prix numeric not null default 0,
 statut text not null default 'libre', climatisee boolean not null default false,
 eau_chaude boolean not null default false, equipements text, created_at timestamptz default now(),
 version bigint not null default 1, etat_menage text not null default 'a_verifier',
 menage_modifie_at timestamptz, menage_modifie_par uuid,
 constraint chambres_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint chambres_etat_menage_check check(etat_menage in ('a_verifier','a_nettoyer','en_cours','propre')),
 constraint room_amounts check(prix>=0 and capacite>0),
 constraint valid_room_details check(length(trim(numero))>0 and prix>=0 and prix::text not in ('NaN','Infinity','-Infinity') and capacite>0)
);
create table public.menu(
 id text primary key, hotel_id uuid not null, nom text not null, categorie text, envoi text,
 prix numeric not null default 0, cout numeric, disponible boolean not null default true,
 description text, version bigint not null default 1,
 constraint menu_hotel_id_fkey foreign key(hotel_id) references public.hotels(id)
);
create table public.stock(
 id text primary key, hotel_id uuid not null, designation text not null, categorie text, unite text,
 quantite numeric not null default 0, seuil_alerte numeric, prix_unitaire numeric,
 date_peremption date, date_entree date, version bigint not null default 1,
 constraint stock_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint stock_amounts check(quantite>=0)
);
create table public.sessions_caisse(
 id text primary key, hotel_id uuid not null, numero text, date_ouverture timestamptz,
 ouverture_par text, fond_initial numeric, note_ouverture text, date_fermeture timestamptz,
 fermeture_par text, montant_compte numeric, montant_attendu numeric, ecart numeric,
 note_fermeture text, statut text not null default 'ouverte', version bigint not null default 1,
 constraint sessions_caisse_hotel_id_fkey foreign key(hotel_id) references public.hotels(id)
);
create table public.reservations(
 id text primary key, hotel_id uuid not null, ref text, client_id text not null, chambre_id text not null,
 arrivee date not null, depart date not null, nuits integer, montant numeric not null default 0,
 paye numeric not null default 0, statut text not null default 'confirmee', note text,
 created_at timestamptz default now(), version bigint not null default 1,
 constraint reservations_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint reservations_client_id_fkey foreign key(client_id) references public.clients(id),
 constraint reservations_chambre_id_fkey foreign key(chambre_id) references public.chambres(id),
 constraint reservation_amounts check(montant>=0 and paye>=0 and paye<=montant),
 constraint reservation_dates check(depart>arrivee),
 constraint reservations_no_overlap exclude using gist
   (hotel_id with =, chambre_id with =, daterange(arrivee,depart,'[)') with &&)
   where (statut in ('confirmee','checkin'))
);
create table public.factures(
 id text primary key, hotel_id uuid not null, numero text, date date, client_id text, client_nom text,
 type text, lignes jsonb default '[]'::jsonb, total_ht numeric, tva numeric,
 total numeric not null default 0, paye numeric not null default 0,
 statut text not null default 'impaye', ref_resa text, created_at timestamptz default now(),
 ref_cmd text, version bigint not null default 1, metadata jsonb not null default '{}'::jsonb,
 constraint factures_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint factures_client_id_fkey foreign key(client_id) references public.clients(id),
 constraint invoice_amounts check(total>=0 and paye>=0 and paye<=total)
);
create table public.commandes(
 id text primary key, hotel_id uuid not null, numero text, date timestamptz, type_service text,
 table_nom text, chambre_id text, client_nom text, couverts integer, serveur text, adresse text,
 tel text, lignes jsonb default '[]'::jsonb, ss_total numeric, remise_pct numeric, remise numeric,
 pourboire numeric, total numeric not null default 0, notes_gen text,
 statut text not null default 'commandee', paye numeric not null default 0,
 version bigint not null default 1, metadata jsonb not null default '{}'::jsonb,
 ref_resa text, facture_sejour_id text,
 constraint commandes_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint commandes_chambre_id_fkey foreign key(chambre_id) references public.chambres(id),
 constraint commandes_ref_resa_fkey foreign key(ref_resa) references public.reservations(id),
 constraint commandes_facture_sejour_id_fkey foreign key(facture_sejour_id) references public.factures(id)
);
create table public.mouvements_stock(
 id text primary key, hotel_id uuid not null, date date, article_id text, type text,
 quantite numeric, motif text, version bigint not null default 1,
 constraint mouvements_stock_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint mouvements_stock_article_id_fkey foreign key(article_id) references public.stock(id)
);
create table public.depenses(
 id text primary key, hotel_id uuid not null, description text not null, categorie text,
 fournisseur text, date date, montant numeric not null default 0, mode text, statut text,
 version bigint not null default 1,
 constraint depenses_hotel_id_fkey foreign key(hotel_id) references public.hotels(id)
);
create table public.caisse(
 id text primary key, hotel_id uuid not null, date date, ref text, description text, type text,
 mode text, montant numeric not null default 0, session_id text, version bigint not null default 1,
 constraint caisse_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint cash_amount check(montant>=0)
);
create table public.app_collections(
 id text primary key, hotel_id uuid not null, name text not null, data jsonb not null,
 version bigint not null default 1,
 constraint app_collections_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint app_collections_hotel_id_name_key unique(hotel_id,name),
 constraint app_collections_name_check check(name in ('config','tablesResto','reservationsResto','formules','categoriesMenu','salles','evenements','proformas','devis','personnel','magasins','locationsMagasin','pointages','permanences','paies','planComptable','ecritures','exercices','operations'))
);
create table public.facture_sources(
 hotel_id uuid not null, facture_id text not null, source_type text not null, source_id text not null,
 montant numeric not null, paye numeric not null default 0,
 constraint facture_sources_pkey primary key(hotel_id,source_type,source_id),
 constraint facture_sources_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint facture_sources_facture_id_fkey foreign key(facture_id) references public.factures(id),
 constraint facture_sources_source_type_check check(source_type in ('reservation','commande')),
 constraint facture_sources_check check(paye>=0 and paye<=montant),
 constraint facture_sources_montant_check check(montant>=0 and montant::text not in ('NaN','Infinity','-Infinity'))
);
create table public.hotel_messages(
 id bigint generated always as identity primary key, client_id uuid not null, hotel_id uuid not null,
 auteur_id uuid, auteur_nom text not null, auteur_role text not null, texte text not null,
 created_at timestamptz not null default now(), photo_path text,
 constraint hotel_messages_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint hotel_messages_auteur_id_fkey foreign key(auteur_id) references public.profiles(id) on delete set null,
 constraint hotel_messages_hotel_id_client_id_key unique(hotel_id,client_id),
 constraint hotel_message_content check(char_length(texte)<=4000 and texte=btrim(texte) and (char_length(texte)>0 or photo_path is not null))
);
create table public.hotel_message_reads(
 hotel_id uuid not null, user_id uuid not null, last_id bigint not null default 0,
 updated_at timestamptz not null default now(),
 constraint hotel_message_reads_pkey primary key(hotel_id,user_id),
 constraint hotel_message_reads_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint hotel_message_reads_user_id_fkey foreign key(user_id) references public.profiles(id) on delete cascade,
 constraint hotel_message_reads_last_id_check check(last_id>=0)
);
create table private.hotel_financial_operations(
 operation uuid primary key, hotel_id uuid not null, kind text not null, document_id text not null,
 payload jsonb not null, result jsonb not null, created_at timestamptz not null default now()
);
create table private.hotel_backups(
 id uuid primary key default gen_random_uuid(), hotel_id uuid not null,
 created_at timestamptz not null default now(), kind text not null,
 format_version integer not null default 1, snapshot jsonb not null,
 fingerprint text not null, restore_tested_at timestamptz,
 constraint hotel_backups_hotel_id_fkey foreign key(hotel_id) references public.hotels(id),
 constraint hotel_backups_kind_check check(kind in ('daily','manual','pre_restore'))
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

-- Narrow behavioral stand-ins for the production guards exercised by restore tests.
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

insert into public.clients(id,hotel_id,nom,prenom,type,tel,email,ville,pays,piece,num_piece,note,auth_user_id,version)
values ('client-a','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Client A','Test','Particulier','00000000',null,null,null,'CNIB','TEST-0001',null,'99999999-9999-4999-8999-999999999999',1);
insert into public.chambres(id,hotel_id,numero,type,capacite,prix,statut,etat_menage,version)
values ('room-a','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','01','Standard',1,15000,'occupee','a_nettoyer',7),
       ('room-b','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','02','Standard',1,15000,'libre','propre',3);
insert into public.reservations(id,hotel_id,client_id,chambre_id,arrivee,depart,nuits,montant,paye,statut)
values ('stay-a','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','client-a','room-a','2026-12-01','2026-12-03',2,30000,0,'confirmee');
update public.reservations set statut='checkin' where id='stay-a';
insert into public.hotel_messages(client_id,hotel_id,auteur_id,auteur_nom,auteur_role,texte)
values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','cccccccc-cccc-4ccc-8ccc-cccccccccccc','Test A','Gérant','message hotel A'),
       ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc','Test B','Gérant','message hotel B');
insert into public.hotel_message_reads(hotel_id,user_id,last_id)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','dddddddd-dddd-4ddd-8ddd-dddddddddddd',999);
insert into private.hotel_financial_operations(operation,hotel_id,kind,document_id,payload,result)
values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','test','doc-a','{}','{}');

select private.save_business_backup('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','daily') as test_backup_id \gset


-- Production-aligned audit and cross-hotel guards used by restore DML.
create or replace function auth.uid()
returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;

create table public.audit_events(
 id bigint generated always as identity primary key,
 hotel_id uuid, actor uuid, event_at timestamptz not null default now(),
 table_name text not null, operation text not null, entity_id text,
 before_row jsonb, after_row jsonb
);

create or replace function private.record_change()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.audit_events(hotel_id,actor,table_name,operation,entity_id,before_row,after_row)
 values(coalesce(new.hotel_id,old.hotel_id),auth.uid(),tg_table_name,tg_op,
        coalesce(new.id,old.id),case when tg_op<>'INSERT' then to_jsonb(old) end,
        case when tg_op<>'DELETE' then to_jsonb(new) end);
 return coalesce(new,old);
end $$;

create trigger audit_change after insert or delete or update on public.app_collections for each row execute function private.record_change();
create trigger audit_change after insert or delete or update on public.caisse for each row execute function private.record_change();
create trigger audit_change after insert or delete or update on public.chambres for each row execute function private.record_change();
create trigger audit_change after insert or delete or update on public.clients for each row execute function private.record_change();
create trigger audit_change after insert or delete or update on public.commandes for each row execute function private.record_change();
create trigger audit_change after insert or delete or update on public.depenses for each row execute function private.record_change();
create trigger audit_change after insert or delete or update on public.factures for each row execute function private.record_change();
create trigger audit_change after insert or delete or update on public.menu for each row execute function private.record_change();
create trigger audit_change after insert or delete or update on public.mouvements_stock for each row execute function private.record_change();
create trigger audit_change after insert or delete or update on public.reservations for each row execute function private.record_change();
create trigger audit_change after insert or delete or update on public.sessions_caisse for each row execute function private.record_change();
create trigger audit_change after insert or delete or update on public.stock for each row execute function private.record_change();

create or replace function private.check_hotel_links()
returns trigger language plpgsql set search_path='' as $$
declare j jsonb:=to_jsonb(new); target_hotel uuid; col text; tab text;
begin
 for col,tab in select * from (values
   ('client_id','clients'),('chambre_id','chambres'),
   ('article_id','stock'),('session_id','sessions_caisse')
 ) x(c,t) loop
  if j?col and j->>col is not null then
   execute format('select hotel_id from public.%I where id=$1',tab)
    into target_hotel using j->>col;
   if target_hotel is distinct from new.hotel_id then
    raise exception 'Référence étrangère à cet hôtel ou inaccessible' using errcode='23503';
   end if;
  end if;
 end loop;
 return new;
end $$;
create trigger check_hotel_links before insert or update on public.reservations for each row execute function private.check_hotel_links();
create trigger check_hotel_links before insert or update on public.factures for each row execute function private.check_hotel_links();
create trigger check_hotel_links before insert or update on public.commandes for each row execute function private.check_hotel_links();
create trigger check_hotel_links before insert or update on public.mouvements_stock for each row execute function private.check_hotel_links();

create or replace function private.guard_document_finance()
returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op<>'DELETE' then
  new.metadata:=coalesce(new.metadata,'{}'::jsonb);
  if jsonb_typeof(new.metadata)<>'object' then
   raise exception 'Métadonnées invalides' using errcode='23514';
  end if;
 end if;
 if current_user<>'authenticated' then
  if tg_op='DELETE' then return old; else return new; end if;
 end if;
 if tg_op='DELETE' then
  if old.paye>0 then raise exception 'Un document encaissé ne peut pas être supprimé' using errcode='23514'; end if;
  return old;
 end if;
 if (tg_op='INSERT' and new.paye<>0) or (tg_op='UPDATE' and new.paye is distinct from old.paye) then
  raise exception 'Utilisez l’encaissement sécurisé' using errcode='23514';
 end if;
 if tg_op='UPDATE' and old.paye>0 and (to_jsonb(new)-array['version']) is distinct from (to_jsonb(old)-array['version']) then
  raise exception 'Un document encaissé ne peut pas être modifié' using errcode='23514';
 end if;
 return new;
end $$;
create trigger guard_document_finance before insert or delete or update on public.factures for each row execute function private.guard_document_finance();
create trigger guard_document_finance before insert or delete or update on public.commandes for each row execute function private.guard_document_finance();


-- Test-only stand-ins for the Supabase identity helpers, matching the access
-- predicate used by private.check_backup_access in production.
create or replace function private.mon_role()
returns text language sql stable set search_path='' as $$
 select nullif(current_setting('test.role',true),'')
$$;
create or replace function private.mon_hotel_id()
returns uuid language sql stable set search_path='' as $$
 select nullif(current_setting('test.hotel_id',true),'')::uuid
$$;
create or replace function private.is_super_admin()
returns boolean language sql stable set search_path='' as $$
 select coalesce(nullif(current_setting('test.is_super_admin',true),''),'false')::boolean
$$;
create or replace function private.check_backup_access(p_hotel uuid)
returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null
    or private.mon_role() is null
    or private.mon_role() not in ('Super Administrateur','Directeur Général','Gérant')
    or (not private.is_super_admin() and p_hotel is distinct from private.mon_hotel_id())
    or not exists(select 1 from public.hotels where id=p_hotel) then
  raise exception 'Accès sauvegarde refusé' using errcode='42501';
 end if;
end $$;

-- Stub for the production RPC replaced by the staged migration under test.
create or replace function public.sync_hotel_changes(p_hotel uuid,p_changes jsonb)
returns jsonb language sql set search_path='' as $$ select '[]'::jsonb $$;
