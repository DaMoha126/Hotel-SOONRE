/* Hotel-side inbox for customer reservation requests. */
(function(){
'use strict';
const state={hotelId:null,loadedAt:0,loading:false,generation:0};
const labels={pending:'En attente',contacted:'Contactée',rejected:'Refusée',cancelled:'Annulée',converted:'Séjour créé'};
const fmtDate=value=>{const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'—';};
const fmtDay=value=>{const d=new Date(value+'T12:00:00');return Number.isFinite(d.getTime())?d.toLocaleDateString('fr-FR'):'—';};
const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
function statusBadge(status){const span=node('span',labels[status]||status);span.className='badge '+(status==='pending'?'badge-warning':status==='contacted'?'badge-info':status==='converted'?'badge-success':status==='rejected'?'badge-danger':'badge-neutral');return span;}
function renderRows(rows){
 const body=document.getElementById('onlineRequestsTable'),count=document.getElementById('onlineRequestsCount');if(!body)return;
 body.replaceChildren();if(count)count.textContent=rows.filter(r=>r.status==='pending').length+' en attente';
 if(!rows.length){const tr=node('tr'),td=node('td','Aucune demande de réservation en ligne pour le moment.');td.colSpan=8;tr.append(td);body.append(tr);return;}
 const canUpdate=typeof hasAppPermission==='function'&&hasAppPermission('bookings.update');
 rows.forEach(request=>{
  const tr=node('tr');
  tr.append(node('td',fmtDate(request.created_at)),node('td',request.customer_name),node('td',request.customer_email+'\n'+(request.customer_phone||'—')),node('td',request.room_type),node('td',fmtDay(request.arrival)+' → '+fmtDay(request.departure)+' · '+request.guests+' pers.'),node('td',new Intl.NumberFormat('fr-FR',{maximumFractionDigits:0}).format(Number(request.estimated_amount)||0)+' FCFA'),statusBadge(request.status));
  const actions=node('td');
  if(canUpdate&&['pending','contacted'].includes(request.status)){
   const contact=node('button','Marquer contactée');contact.type='button';contact.className='btn btn-sm btn-ghost';contact.addEventListener('click',()=>review(request,'contacted'));
   const reject=node('button','Refuser');reject.type='button';reject.className='btn btn-sm btn-danger';reject.addEventListener('click',()=>review(request,'rejected'));
   const convert=node('button','Confirmer & attribuer une chambre');convert.type='button';convert.className='btn btn-sm btn-primary';convert.addEventListener('click',()=>openConversion(request));
   actions.append(contact,reject,convert);
  }else actions.textContent=request.manager_note||'—';
  if(request.reservation_reference){const ref=node('small','Séjour : '+request.reservation_reference);ref.style.cssText='display:block;color:var(--success,#18785c);margin-top:4px';actions.append(ref);}
  tr.append(actions);body.append(tr);
  if(request.message){const extra=node('tr'),cell=node('td','Message du client : '+request.message);cell.colSpan=8;cell.style.cssText='color:var(--muted);font-size:12px;background:var(--cream)';extra.append(cell);body.append(extra);}
  if(request.manager_note&&canUpdate){const extra=node('tr'),cell=node('td','Note interne : '+request.manager_note);cell.colSpan=8;cell.style.cssText='color:var(--muted);font-size:12px';extra.append(cell);body.append(extra);}
 });
}
function openConversion(request){
 if(!db.currentUser||!hasAppPermission('bookings.update')){toast('Vous ne pouvez pas confirmer cette demande','warning');return;}
 if(window.hotelSyncPending){toast('Terminez la synchronisation avant de créer le séjour','warning');return;}
 const rooms=(db.chambres||[]).filter(room=>{
  if(room.type!==request.room_type||Number(room.capacite||0)<Number(request.guests)||room.statut==='maintenance')return false;
  return !(db.reservations||[]).some(r=>r.chambreId===room.id&&['confirmee','checkin'].includes(r.statut)&&r.arrivee<request.departure&&r.depart>request.arrival);
 });
 if(!rooms.length){toast('Aucune chambre compatible ne reste disponible. Actualisez les chambres et les réservations.','warning');return;}
 const options=rooms.map(room=>'<option value="'+escapeHtml(room.id)+'">'+
  'N° '+escapeHtml(room.numero)+' — '+escapeHtml(room.type)+' · '+escapeHtml(fmt(room.prix))+
  '/nuit · '+escapeHtml(room.capacite)+' place(s)</option>').join('');
 const nights=Math.round((new Date(request.departure+'T12:00:00')-new Date(request.arrival+'T12:00:00'))/86400000);
 openModal('Confirmer la demande et créer le séjour',`
  <form id="onlineBookingConvertForm" onsubmit="window.submitCustomerBookingConversion(event,'${escapeInline(request.id)}')">
   <div class="form-grid">
    <div class="form-group full"><label>Client</label><input class="form-control" value="${escapeHtml(request.customer_name)}" readonly></div>
    <div class="form-group"><label>Arrivée</label><input class="form-control" value="${escapeHtml(request.arrival)}" readonly></div>
    <div class="form-group"><label>Départ</label><input class="form-control" value="${escapeHtml(request.departure)}" readonly></div>
    <div class="form-group"><label>Voyageurs</label><input class="form-control" value="${escapeHtml(request.guests)}" readonly></div>
    <div class="form-group"><label>Durée</label><input class="form-control" value="${escapeHtml(nights)} nuit(s)" readonly></div>
    <div class="form-group full"><label>Chambre disponible *</label><select class="form-control" id="onlineBookingRoom" required>${options}</select></div>
   </div>
   <p class="muted">La disponibilité sera vérifiée une seconde fois par la base de données au moment de la confirmation. Le séjour sera créé avec le tarif actuel de la chambre ; aucun paiement ne sera enregistré.</p>
   <div id="onlineBookingConvertError" class="notice hidden" role="alert"></div>
   <button class="btn btn-primary" type="submit">Créer le séjour confirmé</button>
  </form>`,
  '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button>');
}
window.submitCustomerBookingConversion=async function(event,requestId){
 event.preventDefault();
 if(window.hotelSyncPending){toast('Terminez la synchronisation avant de créer le séjour','warning');return;}
 const roomId=document.getElementById('onlineBookingRoom')?.value;
 const button=event.submitter;
 if(!roomId)return;
 if(button){button.disabled=true;button.textContent='Vérification et création…';}
 try{
  const {data,error}=await sb.rpc('convert_customer_booking_request',{p_request_id:requestId,p_room_id:roomId});
  if(error)throw error;
  if(!data?.reservation_id||!data?.reservation_reference)throw new Error('Le serveur n’a pas confirmé la création du séjour.');
  closeModal();
  toast('Séjour '+data.reservation_reference+' créé et chambre attribuée','success');
  try{await loadCloudState();renderAll();await window.refreshCustomerBookingRequests(true);}
  catch(refreshError){toast('Séjour créé. Actualisez les données pour afficher le planning : '+refreshError.message,'warning');}
 }catch(error){
  const target=document.getElementById('onlineBookingConvertError');
  if(target){target.textContent=error.message||'Impossible de confirmer cette demande.';target.classList.remove('hidden');}
  else toast('Confirmation impossible : '+(error.message||'erreur inconnue'),'danger');
  if(button){button.disabled=false;button.textContent='Créer le séjour confirmé';}
 }
};
async function review(request,status){
 if(!db.currentUser||!hasAppPermission('bookings.update')){toast('Vous ne pouvez pas traiter ces demandes','warning');return;}
 const promptText=status==='rejected'?'Motif du refus (facultatif) :':'Note de suivi (facultatif) :';
 const note=window.prompt(promptText,request.manager_note||'');if(note===null)return;
 if(note.length>1000){toast('La note ne peut pas dépasser 1 000 caractères','warning');return;}
 try{
  const {error}=await sb.rpc('review_customer_booking_request',{p_request_id:request.id,p_status:status,p_manager_note:note});
  if(error)throw error;toast(status==='rejected'?'Demande refusée':'Demande marquée comme contactée','success');await window.refreshCustomerBookingRequests(true);
 }catch(error){toast('Action impossible : '+error.message,'danger');}
}

const notificationState={hotelId:null,userId:null,seen:new Set(),baseline:false,loading:false};
const hotelAlertsEnabled=()=>{try{return localStorage.getItem('soonre-hotel-alerts:'+db.currentUser?.id)==='on';}catch(_){return false;}};
function updateHotelAlertButton(){
 const b=document.getElementById('hotelAlertToggle'),hint=document.getElementById('hotelAlertStatus');if(!b||!hint)return;
 const supported='Notification'in window;b.disabled=!supported;
 b.textContent=hotelAlertsEnabled()?'Désactiver les alertes navigateur':'Activer les alertes navigateur';
 hint.textContent=!supported?'Alertes système indisponibles dans ce navigateur.':hotelAlertsEnabled()?'Alertes activées tant que le logiciel reste ouvert.':'Les notifications restent visibles ici. Les alertes navigateur sont facultatives.';
}
async function toggleHotelAlerts(){
 if(!db.currentUser||!('Notification'in window))return;
 if(hotelAlertsEnabled()){localStorage.removeItem('soonre-hotel-alerts:'+db.currentUser.id);updateHotelAlertButton();return;}
 try{const permission=await Notification.requestPermission();if(permission==='granted'){localStorage.setItem('soonre-hotel-alerts:'+db.currentUser.id,'on');await window.refreshHotelBookingNotifications(true);}else{const hint=document.getElementById('hotelAlertStatus');if(hint)hint.textContent='Autorisation refusée. Vous pouvez la modifier dans les réglages du navigateur.';}updateHotelAlertButton();}catch(_){}
}
window.refreshHotelBookingNotifications=async function(force=false){
 const panel=document.getElementById('hotelBookingNotificationsPanel');
 if(!panel||!db.currentUser||!db.hotelId||typeof hasAppPermission!=='function'||!hasAppPermission('bookings.read')){if(panel)panel.style.display='none';return;}
 panel.style.display='';
 if(notificationState.loading)return;
 const hotel=db.hotelId,user=db.currentUser.id;
 if(notificationState.hotelId!==hotel||notificationState.userId!==user){notificationState.seen.clear();notificationState.baseline=false;}
 if(!force&&notificationState.hotelId===hotel&&notificationState.userId===user&&document.hidden)return;
 notificationState.loading=true;
 try{
  const {data,error}=await sb.from('hotel_notifications').select('id,event_type,title,message,created_at')
   .eq('audience','hotel').eq('hotel_id',hotel).order('created_at',{ascending:false}).limit(30);
  if(error)throw error;if(db.hotelId!==hotel||db.currentUser?.id!==user)return;
  const rows=data||[],ids=rows.map(n=>n.id);let readIds=new Set();
  if(ids.length){const r=await sb.from('hotel_notification_reads').select('notification_id').eq('user_id',user).in('notification_id',ids);if(r.error)throw r.error;readIds=new Set((r.data||[]).map(x=>x.notification_id));}
  const list=document.getElementById('hotelNotificationList'),count=document.getElementById('hotelNotificationCount');if(!list)return;
  const unread=rows.filter(n=>!readIds.has(n.id)).length;if(count)count.textContent=unread?unread+' non lue(s)':'';
  list.replaceChildren();
  if(!rows.length){list.append(node('p','Aucune notification pour le moment.'));list.firstChild.className='empty';}
  rows.forEach(n=>{
   const card=node('div');card.className='notice';card.style.cssText='margin:8px 0;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap';
   const content=node('div');const title=node('strong',n.title),message=node('p',n.message),time=node('small',fmtDate(n.created_at));message.style.margin='5px 0';time.style.color='var(--muted)';content.append(title,message,time);
   if(!readIds.has(n.id)){const b=node('button','Marquer comme lue');b.type='button';b.className='btn btn-sm btn-ghost';b.addEventListener('click',async()=>{b.disabled=true;const r=await sb.rpc('mark_hotel_notification_read',{p_notification_id:n.id});if(r.error){b.disabled=false;toast('Impossible de marquer la notification : '+r.error.message,'danger');return;}await window.refreshHotelBookingNotifications(true);});card.append(content,b);}else card.append(content);
   list.append(card);
  });
  if(notificationState.baseline&&hotelAlertsEnabled()&&'Notification'in window&&Notification.permission==='granted'){
   for(const n of rows){if(!notificationState.seen.has(n.id)){try{new Notification(n.title,{body:n.message,tag:'soonre-hotel:'+n.id});}catch(_){}}}
  }
  notificationState.seen=new Set(ids);notificationState.baseline=true;notificationState.hotelId=hotel;notificationState.userId=user;updateHotelAlertButton();
 }catch(error){const list=document.getElementById('hotelNotificationList');if(list)list.textContent='Impossible de charger les notifications : '+error.message;}
 finally{notificationState.loading=false;}
};
document.getElementById('hotelAlertToggle')?.addEventListener('click',toggleHotelAlerts);

window.refreshCustomerBookingRequests=async function(force=false){
 const panel=document.getElementById('onlineRequestsPanel');if(!panel)return;
 if(!db.currentUser||!db.hotelId||typeof hasAppPermission!=='function'||!hasAppPermission('bookings.read')){panel.style.display='none';return;}
 panel.style.display='';
 const owner=db.hotelId;
 if(state.loading)return;
 if(!force&&state.hotelId===owner&&Date.now()-state.loadedAt<20000)return;
 state.loading=true;const generation=++state.generation;
 const body=document.getElementById('onlineRequestsTable');if(body){body.replaceChildren();const tr=node('tr'),td=node('td','Chargement des demandes…');td.colSpan=8;tr.append(td);body.append(tr);}
 try{
  const {data,error}=await sb.from('hotel_booking_requests').select('id,hotel_id,customer_name,customer_email,customer_phone,room_type,arrival,departure,guests,message,estimated_amount,status,manager_note,reservation_reference,created_at').eq('hotel_id',owner).order('created_at',{ascending:false}).limit(100);
  if(error)throw error;if(generation!==state.generation||db.hotelId!==owner)return;
  state.hotelId=owner;state.loadedAt=Date.now();renderRows(data||[]);await window.refreshHotelBookingNotifications(true);
 }catch(error){
  if(generation===state.generation&&db.hotelId===owner){renderRows([]);const body=document.getElementById('onlineRequestsTable');if(body){const tr=node('tr'),td=node('td','Impossible de charger les demandes : '+error.message);td.colSpan=8;tr.append(td);body.replaceChildren(tr);}}
 }finally{state.loading=false;}
};
const originalRender=window.renderReservations;
window.renderReservations=function(){
 if(typeof originalRender==='function')originalRender.apply(this,arguments);
 window.refreshCustomerBookingRequests(false);
};
document.addEventListener('DOMContentLoaded',()=>{window.refreshCustomerBookingRequests(true);setInterval(()=>{if(!document.hidden)window.refreshHotelBookingNotifications(false);},30000);});
})();