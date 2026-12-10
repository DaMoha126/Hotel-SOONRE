const assert=require('assert'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');
const sql=fs.readFileSync(path.join(root,'supabase/migrations/20261210001500_secure_hotel_backup_restore.sql'),'utf8');
const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
for(const fn of ['list_hotel_backups','preview_hotel_backup','restore_hotel_backup']){
 assert(sql.includes('function public.'+fn),'Migration defines '+fn);
}
assert((sql.match(/security definer/gi)||[]).length>=3,'All backup RPCs are SECURITY DEFINER');
assert(sql.includes('private.check_backup_access(p_hotel)'),'Every RPC checks hotel-specific staff permissions');
assert(sql.includes("b.fingerprint<>md5(b.snapshot::text)"),'Restore validates the snapshot fingerprint');
assert(sql.includes("private.save_business_backup(p_hotel,'pre_restore')"),'Creates a pre-restore backup');
assert(sql.includes("exception when others then"),'Restore has an atomic rollback handler');
assert(sql.includes('pre_restore_backup_id'),'Returns the safety backup reference');
assert(sql.includes('update public.hotel_message_reads set last_id=0'),'Resets read cursors when restoring an older message history');
assert(sql.includes("pg_catalog.setval(") && sql.includes("pg_catalog.pg_get_serial_sequence('public.hotel_messages','id')") && sql.includes("(select max(id) from public.hotel_messages)"),'Advances the shared message identity sequence after explicit-ID restore');
assert(sql.includes("to_jsonb(coalesce((room_data.value->>'version')::bigint,1)-2)") && sql.includes("jsonb_array_elements(b.snapshot->'chambres') room_data(value)"),'Offsets check-in room versions for the two guarded housekeeping updates');
assert(sql.includes("set statut='terminee'") && sql.includes("where hotel_id=p_hotel and statut='checkin'"),'Checks out active stays inside the rollback subtransaction before deletion');
assert(sql.includes("set statut='libre',etat_menage='propre'"),'Temporarily prepares rooms for restoring historical check-ins');
assert(sql.includes("set statut=room_data.value->>'statut'") && sql.includes("etat_menage=room_data.value->>'etat_menage'"),'Restores saved room status and housekeeping state after check-in rows are reinserted');
assert(sql.includes("row_data->>'hotel_id'")||sql.includes("value->>'hotel_id'"),'Rejects rows belonging to another hotel');
assert(sql.includes('revoke all on function public.restore_hotel_backup(uuid,uuid) from public,anon'),'Revokes public and anonymous restore access');
assert(sql.includes('grant execute on function public.restore_hotel_backup(uuid,uuid) to authenticated'),'Grants restore only to authenticated users');
const restore=sql.slice(sql.indexOf('create or replace function public.restore_hotel_backup'));
const ordered=['delete from public.hotel_messages','delete from public.facture_sources','delete from public.commandes','delete from public.factures','delete from public.reservations','delete from public.clients','insert into public.clients','insert into public.reservations','insert into public.factures','insert into public.commandes','insert into public.facture_sources'];
let last=-1;for(const phrase of ordered){const at=restore.indexOf(phrase);assert(at>last,'Restore dependency order: '+phrase);last=at;}
for(const rpc of ["sb.rpc('list_hotel_backups'","sb.rpc('preview_hotel_backup'","sb.rpc('restore_hotel_backup'"])assert(app.includes(rpc),'UI calls '+rpc);
assert((app.match(/CONFIRMATION [12]\/2/g)||[]).length===2,'Requires two explicit confirmations');
console.log('PASS backup restore migration: permissions, integrity, rollback and dependency-order checks');
