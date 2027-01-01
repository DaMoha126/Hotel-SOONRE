/* Hotel-side inbox for customer reservation requests. */
(function(){
'use strict';
const state={hotelId:null,loadedAt:0,loading:false,generation:0};
const labels={pending:'En attente',contacted:'Contactée',rejected:'Refusée',cancelled:'Annulée'};
const fmtDate=value=>{const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'—';};
const fmtDay=value=>{const d=new Date(value+'T12:00:00');return Number.isFinite(d.getTime())?d.toLocaleDateString('fr-FR'):'—';};
const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
function statusBadge(status){const span=node('span',labels[status]||status);span.className='badge '+(status==='pending'?'badge-warning':status==='contacted'?'badge-info':status==='rejected'?'badge-danger':'badge-neutral');return span;}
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
   actions.append(contact,reject);
  }else actions.textContent=request.manager_note||'—';
  tr.append(actions);body.append(tr);
  if(request.message){const extra=node('tr'),cell=node('td','Message du client : '+request.message);cell.colSpan=8;cell.style.cssText='color:var(--muted);font-size:12px;background:var(--cream)';extra.append(cell);body.append(extra);}
  if(request.manager_note&&canUpdate){const extra=node('tr'),cell=node('td','Note interne : '+request.manager_note);cell.colSpan=8;cell.style.cssText='color:var(--muted);font-size:12px';extra.append(cell);body.append(extra);}
 });
}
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
  const {data,error}=await sb.from('hotel_booking_requests').select('id,hotel_id,customer_name,customer_email,customer_phone,room_type,arrival,departure,guests,message,estimated_amount,status,manager_note,created_at').eq('hotel_id',owner).order('created_at',{ascending:false}).limit(100);
  if(error)throw error;if(generation!==state.generation||db.hotelId!==owner)return;
  state.hotelId=owner;state.loadedAt=Date.now();renderRows(data||[]);
 }catch(error){
  if(generation===state.generation&&db.hotelId===owner){renderRows([]);const body=document.getElementById('onlineRequestsTable');if(body){const tr=node('tr'),td=node('td','Impossible de charger les demandes : '+error.message);td.colSpan=8;tr.append(td);body.replaceChildren(tr);}}
 }finally{state.loading=false;}
};
const originalRender=window.renderReservations;
window.renderReservations=function(){
 if(typeof originalRender==='function')originalRender.apply(this,arguments);
 window.refreshCustomerBookingRequests(false);
};
document.addEventListener('DOMContentLoaded',()=>window.refreshCustomerBookingRequests(true));
})();