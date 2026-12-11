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
  const {error:userQuotaError}=await userClient.rpc('consume_edge_quota',{p_action:'create-user',p_scope_type:'user',p_scope_id:user.id});
  if(userQuotaError)return response({error:limited(userQuotaError)?'Trop de créations de comptes. Réessayez dans une heure.':'Vérification de limite impossible.'},limited(userQuotaError)?429:503);
  const admin=createClient(Deno.env.get('SUPABASE_URL'),Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:caller,error:callerError}=await admin.from('profiles').select('id,role,hotel_id,actif').eq('id',user.id).single();
  if(callerError||!caller||caller.actif!==true||(ranks[caller.role]||0)<2)return response({error:'Accès refusé'},403);
  const raw=await req.text();if(raw.length>16384)return response({error:'Requête trop volumineuse'},413);
  const body=JSON.parse(raw);
  const password=body.password??body.newPassword;
  if(typeof password!=='string'||password.length<12||password.length>128||weakPassword(password,body.login))return response({error:'Choisissez un mot de passe de 12 à 128 caractères, difficile à deviner'},400);
  const {login,nom,role,hotel_id}=body;
  if(typeof login!=='string'||login.length>254||!/^[-A-Za-z0-9._+@]+$/.test(login)||typeof nom!=='string'||!nom.trim()||nom.length>200||!Object.hasOwn(ranks,role))return response({error:'Champs invalides'},400);
  if(caller.role!=='Super Administrateur'&&ranks[role]>=ranks[caller.role])return response({error:'Vous pouvez créer uniquement des comptes de niveau inférieur'},403);
  const hotel=caller.role==='Super Administrateur'?(hotel_id??caller.hotel_id):caller.hotel_id;
  if(role!=='Super Administrateur'&&!hotel)return response({error:'Hôtel obligatoire'},400);
  if(hotel){
    const {error:hotelQuotaError}=await userClient.rpc('consume_edge_quota',{p_action:'create-user',p_scope_type:'hotel',p_scope_id:hotel});
    if(hotelQuotaError)return response({error:limited(hotelQuotaError)?'Trop de créations de comptes pour cet hôtel. Réessayez dans une heure.':'Vérification de limite impossible.'},limited(hotelQuotaError)?429:503);
    const{data:found,error}=await admin.from('hotels').select('id').eq('id',hotel).single();if(error||!found)return response({error:'Hôtel invalide'},400);
  }
  const email=login.includes('@')?login.toLowerCase():login.toLowerCase()+'@hotelsoonre.local';
  const{data:created,error:createError}=await admin.auth.admin.createUser({email,password,email_confirm:true});
  if(createError||!created.user)throw createError??new Error('Création échouée');
  const{error:profileError}=await admin.from('profiles').insert({id:created.user.id,hotel_id:hotel,email,nom:nom.trim(),role,actif:true});
  if(profileError){const{error:cleanupError}=await admin.auth.admin.deleteUser(created.user.id);if(cleanupError)console.error('Orphan cleanup required',created.user.id);throw profileError;}
  const{error:auditError}=await admin.from('audit_events').insert({hotel_id:hotel,actor:user.id,table_name:'profiles',operation:'INSERT',entity_id:created.user.id,before_row:null,after_row:{id:created.user.id,email,nom:nom.trim(),role,actif:true}});
  if(auditError)console.error('Audit insert failed',auditError.message);
  return response({ok:true,id:created.user.id});
 }catch(error){console.error('Account operation failed',error?.message);return response({error:'Opération impossible. Vérifiez les champs ou contactez l’administrateur.'},400);}
});
