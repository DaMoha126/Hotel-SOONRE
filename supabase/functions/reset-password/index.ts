import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,x-client-info,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'};
const ranks={'Maintenance':1,'Ménage':1,'Accueil / Réception':1,'Gérant':2,'Directeur Général':3,'Super Administrateur':4};
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const limited=error=>error?.code==='PT429';
const weakPassword=(password,login)=>{const p=password.toLowerCase();const l=String(login??'').toLowerCase().split('@')[0];return /^(.)\\1+$/.test(p)||(l.length>=3&&p.includes(l))||['password','motdepasse','hotelsoonre','soonre','azerty','qwerty','123456','gerant','accueil','admin'].some(w=>p.includes(w));};
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
 if(req.method!=='POST')return response({error:'Méthode non autorisée'},405);
 const declaredSize=Number(req.headers.get('content-length')||0);
 if(declaredSize>16384)return response({error:'Requête trop volumineuse'},413);
 try{
  const token=req.headers.get('Authorization');if(!token?.startsWith('Bearer '))return response({error:'Non authentifié'},401);
  const userClient=createClient(Deno.env.get('SUPABASE_URL'),Deno.env.get('SUPABASE_ANON_KEY'),{global:{headers:{Authorization:token}}});
  const {data:{user},error:authError}=await userClient.auth.getUser();if(authError||!user)return response({error:'Non authentifié'},401);
  const {error:sessionError}=await userClient.rpc('verifier_securite_session');if(sessionError)return response({error:'Validation supplémentaire de la session requise'},403);
  const {error:userQuotaError}=await userClient.rpc('consume_edge_quota',{p_action:'reset-password',p_scope_type:'user',p_scope_id:user.id});
  if(userQuotaError)return response({error:limited(userQuotaError)?'Trop de réinitialisations. Réessayez dans 15 minutes.':'Vérification de limite impossible.'},limited(userQuotaError)?429:503);
  const admin=createClient(Deno.env.get('SUPABASE_URL'),Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:caller,error:callerError}=await admin.from('profiles').select('id,role,hotel_id,actif').eq('id',user.id).single();
  if(callerError||!caller||caller.actif!==true||(ranks[caller.role]||0)<2)return response({error:'Accès refusé'},403);
  const raw=await req.text();if(raw.length>16384)return response({error:'Requête trop volumineuse'},413);
  const body=JSON.parse(raw);
  const password=body.password??body.newPassword;
  if(typeof body.userId!=='string'||! /^[0-9a-f-]{36}$/i.test(body.userId))return response({error:'Compte invalide'},400);
  const{data:target,error:targetError}=await admin.from('profiles').select('id,role,hotel_id,actif,email').eq('id',body.userId).single();
  if(targetError||!target)return response({error:'Compte inaccessible'},403);
  if(typeof password!=='string'||password.length<12||password.length>128||weakPassword(password,target.email))return response({error:'Choisissez un mot de passe de 12 à 128 caractères, difficile à deviner'},400);
  if(caller.role!=='Super Administrateur'&&(target.hotel_id!==caller.hotel_id||target.id!==caller.id&&(ranks[target.role]||99)>=ranks[caller.role]))return response({error:'Réinitialisation non autorisée pour ce compte'},403);
  if(target.hotel_id){
    const {error:hotelQuotaError}=await userClient.rpc('consume_edge_quota',{p_action:'reset-password',p_scope_type:'hotel',p_scope_id:target.hotel_id});
    if(hotelQuotaError)return response({error:limited(hotelQuotaError)?'Trop de réinitialisations pour cet hôtel. Réessayez dans 15 minutes.':'Vérification de limite impossible.'},limited(hotelQuotaError)?429:503);
  }
  const{error}=await admin.auth.admin.updateUserById(target.id,{password});if(error)throw error;
  const{error:auditError}=await admin.from('audit_events').insert({hotel_id:target.hotel_id,actor:user.id,table_name:'profiles',operation:'PASSWORD_RESET',entity_id:target.id,before_row:null,after_row:{id:target.id,email:target.email,role:target.role,self:target.id===user.id}});
  if(auditError)console.error('Audit insert failed',auditError.message);
  return response({ok:true});
 }catch(error){console.error('Account operation failed',error?.message);return response({error:'Opération impossible. Vérifiez les champs ou contactez l’administrateur.'},400);}
});
