/* Hotel manager controls for the public customer-facing hotel listing. */
(function(){
'use strict';
const allowed=()=>!!(db.currentUser&&db.hotelId&&typeof hasAppPermission==='function'&&hasAppPermission('hotel_settings.update'));
const originalRenderConfig=window.renderConfig;
function mountCard(){
 const panel=document.getElementById('param-general');if(!panel)return;
 let card=document.getElementById('publicHotelProfileCard');
 if(!card){
  card=document.createElement('section');card.id='publicHotelProfileCard';card.className='card';
  const header=document.createElement('div');header.className='card-header';
  const title=document.createElement('h3');title.textContent='Fiche publique et réservations en ligne';header.append(title);
  const description=document.createElement('p');description.textContent='Préparez les informations visibles par les clients, puis choisissez si votre hôtel apparaît dans l’espace client et accepte les demandes de réservation.';
  description.style.cssText='color:var(--muted);margin:8px 0 14px';
  const status=document.createElement('p');status.id='publicHotelProfileStatus';status.style.cssText='font-weight:700;margin-bottom:12px';
  const button=document.createElement('button');button.type='button';button.className='btn btn-primary';button.textContent='Gérer ma fiche publique';button.addEventListener('click',()=>window.openPublicProfileEditor());
  card.append(header,description,status,button);panel.append(card);
 }
 card.style.display=allowed()?'':'none';
 if(allowed())refreshStatus();
}
async function refreshStatus(){
 const owner=db.hotelId,node=document.getElementById('publicHotelProfileStatus');if(!node||!allowed())return;
 node.textContent='Chargement de la fiche…';
 try{
  const {data,error}=await sb.from('hotel_public_profiles').select('is_published,booking_enabled,slug').eq('hotel_id',owner).maybeSingle();
  if(error)throw error;if(db.hotelId!==owner||!node.isConnected)return;
  if(!data){node.textContent='Fiche non initialisée';return;}
  node.textContent=(data.is_published?'Visible dans l’espace client':'Non publiée')+' · '+(data.booking_enabled?'Demandes en ligne activées':'Demandes en ligne désactivées')+' · '+data.slug;
 }catch{if(db.hotelId===owner)node.textContent='Statut de publication indisponible';}
}
function safeUrl(value,label){
 if(!value)return '';
 let url;try{url=new URL(value);}catch{throw new Error(label+' doit être une adresse HTTPS valide.');}
 if(url.protocol!=='https:')throw new Error(label+' doit commencer par https://');
 return url.href;
}
window.openPublicProfileEditor=async function(){
 if(!allowed()){toast('Modification de la fiche publique non autorisée','warning');return;}
 const owner=db.hotelId;
 let profile;
 try{
  const {data,error}=await sb.from('hotel_public_profiles').select('*').eq('hotel_id',owner).maybeSingle();
  if(error)throw error;profile=data;
 }catch(error){toast('Impossible de charger la fiche : '+error.message,'danger');return;}
 if(db.hotelId!==owner)return;
 const defaults={
  public_name:profile?.public_name||db.config.nom||'',
  slug:profile?.slug||'',
  description:profile?.description||db.config.slogan||'',
  address:profile?.address||db.config.adresse||'',
  city:profile?.city||db.config.ville||'',
  phone:profile?.phone||db.config.tel||'',
  contact_email:profile?.contact_email||db.config.email||'',
  website_url:profile?.website_url||db.config.site||'',
  cover_image_url:profile?.cover_image_url||'',
  is_published:!!profile?.is_published,
  booking_enabled:!!profile?.booking_enabled
 };
 const e=value=>escapeHtml(String(value??''));
 openModal('Fiche publique de l’hôtel',`
  <form id="publicHotelProfileForm">
   <div class="form-grid">
    <div class="form-group"><label>Nom public *</label><input class="form-control" id="pubName" maxlength="120" required value="${e(defaults.public_name)}"></div>
    <div class="form-group"><label>Adresse de la fiche *</label><input class="form-control" id="pubSlug" maxlength="80" required value="${e(defaults.slug)}"></div>
    <div class="form-group full"><label>Description</label><textarea class="form-control" id="pubDescription" maxlength="3000" rows="4">${e(defaults.description)}</textarea></div>
    <div class="form-group"><label>Adresse</label><input class="form-control" id="pubAddress" maxlength="240" value="${e(defaults.address)}"></div>
    <div class="form-group"><label>Ville</label><input class="form-control" id="pubCity" maxlength="100" value="${e(defaults.city)}"></div>
    <div class="form-group"><label>Téléphone public</label><input class="form-control" id="pubPhone" maxlength="40" value="${e(defaults.phone)}"></div>
    <div class="form-group"><label>Email public</label><input class="form-control" id="pubEmail" type="email" maxlength="254" value="${e(defaults.contact_email)}"></div>
    <div class="form-group"><label>Site web HTTPS</label><input class="form-control" id="pubWebsite" type="url" value="${e(defaults.website_url)}"></div>
    <div class="form-group"><label>Image de couverture (URL HTTPS)</label><input class="form-control" id="pubCover" type="url" value="${e(defaults.cover_image_url)}"></div>
   </div>
   <div style="display:flex;gap:18px;flex-wrap:wrap;margin-top:14px">
    <label style="display:flex;gap:8px;align-items:center"><input id="pubPublished" type="checkbox" ${defaults.is_published?'checked':''}> Publier la fiche dans l’espace client</label>
    <label style="display:flex;gap:8px;align-items:center"><input id="pubBooking" type="checkbox" ${defaults.booking_enabled?'checked':''}> Autoriser les demandes de réservation</label>
   </div>
   <p style="font-size:12px;color:var(--muted);margin-top:10px">Les tarifs et disponibilités affichés sont indicatifs. Une demande client n’est pas une réservation confirmée et aucun paiement n’est collecté ici.</p>
  </form>
 `,`<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" onclick="savePublicHotelProfile(event)">Enregistrer</button>`);
};
window.savePublicHotelProfile=async function(event){
 event?.preventDefault?.();if(!allowed())return;
 const owner=db.hotelId,button=document.querySelector('#modalFooter .btn-primary');if(button?.disabled)return;
 const value=id=>document.getElementById(id)?.value?.trim()||'';
 const published=document.getElementById('pubPublished')?.checked===true;
 const booking=document.getElementById('pubBooking')?.checked===true;
 const name=value('pubName'),slug=value('pubSlug').toLowerCase(),city=value('pubCity');
 if(name.length<2||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)){toast('Vérifiez le nom public et l’adresse de la fiche (lettres minuscules, chiffres et tirets).','warning');return;}
 if(booking&&!published){toast('Publiez d’abord la fiche pour activer les demandes.','warning');return;}
 let website,cover;try{website=safeUrl(value('pubWebsite'),'Le site web');cover=safeUrl(value('pubCover'),'L’image de couverture');}catch(error){toast(error.message,'warning');return;}
 const payload={
  hotel_id:owner,public_name:name,slug,description:value('pubDescription'),address:value('pubAddress'),city,
  phone:value('pubPhone'),contact_email:value('pubEmail'),website_url:website,cover_image_url:cover,
  is_published:published,booking_enabled:booking,updated_at:new Date().toISOString(),updated_by:db.currentUser.id
 };
 if(button){button.disabled=true;button.textContent='Enregistrement…';}
 try{
  const {error}=await sb.from('hotel_public_profiles').upsert(payload,{onConflict:'hotel_id'});
  if(error)throw error;if(db.hotelId!==owner)return;
  closeModal();toast('Fiche publique enregistrée','success');refreshStatus();
 }catch(error){toast('Enregistrement impossible : '+error.message,'danger');}
 finally{if(button){button.disabled=false;button.textContent='Enregistrer';}}
};
window.refreshPublicHotelProfileStatus=refreshStatus;
window.renderConfig=function(){
 if(typeof originalRenderConfig==='function')originalRenderConfig.apply(this,arguments);
 mountCard();
};
document.addEventListener('DOMContentLoaded',mountCard);
})();