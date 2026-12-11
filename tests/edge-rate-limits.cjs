const assert=require('assert'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');
const migration=fs.readFileSync(path.join(root,'supabase/migrations/20261211010000_edge_function_rate_limits.sql'),'utf8');
const create=fs.readFileSync(path.join(root,'supabase/functions/create-user/index.ts'),'utf8');
const reset=fs.readFileSync(path.join(root,'supabase/functions/reset-password/index.ts'),'utf8');
assert(migration.includes('create table if not exists private.edge_rate_limits'),'Creates private Edge Function quota table');
assert(migration.includes('enable row level security'),'Enables RLS');
assert(migration.includes('revoke all on table private.edge_rate_limits from public, anon, authenticated'),'No direct table access');
assert(migration.includes('security definer') && migration.includes("set search_path = ''"),'Quota RPC is hardened');
assert(migration.includes("v_profile.actif is distinct from true"),'Inactive accounts cannot consume privileged quotas');
assert(migration.includes("p_scope_id is distinct from auth.uid()"),'User scope is bound to JWT identity');
assert(migration.includes('p_scope_id is not distinct from v_profile.hotel_id'),'Hotel scope is bound to caller hotel except SuperAdmin');
assert(migration.includes("v_limit := 10; v_window := 3600") && migration.includes("v_limit := 50; v_window := 3600"),'Create-user limits are 10 per user and 50 per hotel hourly');
assert(migration.includes("v_limit := 5; v_window := 900") && migration.includes("v_limit := 30; v_window := 900"),'Reset-password limits are 5 per user and 30 per hotel per 15 minutes');
assert(migration.includes("using errcode='PT429'"),'Quota exhaustion returns HTTP 429');
for(const [name,source,action] of [['create-user',create,'create-user'],['reset-password',reset,'reset-password']]){
 assert(source.includes("rpc('consume_edge_quota'"),name+' consumes server-side quota');
 assert(source.includes("p_action:'"+action+"'"),name+' uses its own quota bucket');
 assert(source.includes("limited(userQuotaError)?429:503"),name+' returns 429 for quota exhaustion and fails closed if limiter is unavailable');
 assert(source.includes("content-length")&&source.includes("raw.length>16384"),name+' rejects oversized JSON requests');
}
console.log('PASS Edge Function quotas: private storage, JWT/hotel scope, endpoint-specific ceilings, fail-closed handling and body limits');
