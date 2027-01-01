/* Customer-facing hotel directory and reservation request portal. */
(function(){
'use strict';
const SUPABASE_URL='https://gjgknrkwvjmkemcetngc.supabase.co';
const SUPABASE_ANON_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdqZ2tucmt3dmpta2VtY2V0bmdjIiwiaWF0IjoxNzg5NTg5MDEwLCJleHAiOjIxMDUxNjUwMTB9.Gf75kqQD75uPexTJWfGB4LJ6fGnQdQsqnLF7pQqFJ44';
const supabase=window.supabase?.createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id);
const state={user:null,account:null,hotels:[],selectedHotel:null,roomType:null,rooms:[],mode:'signin',busy:false,requestGeneration:0};
const show=(node,visible)=>node?.classList.toggle('hidden',!visible);
const notice=(id,message,type='')=>{const node=$(id);if(!node)return;node.textContent=message;node.className='notice'+(type?' '+type:'');show(node,true);};
const clearNotice=id=>show($(id),false);
const errorText=error=>error?.message||'Une erreur est survenue. Réessayez.';
const localDate=offset=>{const d=new Date();d.setDate(d.getDate()+offset);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const money=value=>new Intl.NumberFormat('fr-FR',{maximumFractionDigits:0}).format(Number(value)||0)+' FCFA';
const dateLabel=value=>new Date(value+'T12:00:00').toLocaleDateString('fr-FR',{day:'numeric',month:'short',year:'numeric'});
const el=(tag,className,text)=>{const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
function setMode(mode){
 state.mode=mode;
 $('signinTab').classList.toggle('active',mode==='signin');$('signupTab').classList.toggle('active',mode==='signup');
 show($('signupFields'),mode==='signup');
 $('authTitle').textContent=mode==='signup'?'Créer mon compte client':'Connexion client';
 $('authDescription').textContent=mode==='signup'?'Créez votre espace pour envoyer et suivre vos demandes.':'Connectez-vous pour consulter les hôtels et suivre vos demandes.';
 $('authSubmit').textContent=mode==='signup'?'Créer mon compte':'Se connecter';
 $('authPassword').autocomplete=mode==='signup'?'new-password':'current-password';
 clearNotice('authMessage');
}
function showAuth(){
 clearInterval(notificationTimer);notificationTimer=null;notificationIds.clear();notificationBaseline=false;
 state.user=null;state.account=null;state.hotels=[];state.selectedHotel=null;state.roomType=null;
 show($('authPanel'),true);show($('accountPanel'),false);show($('bookingPanel'),false);setMode(state.mode);
}
async function onSignedIn(user){
 if(!user)return;
 state.user=user;
 show($('authPanel'),false);show($('accountPanel'),true);
 $('customerEmail').textContent=user.email||'';
 $('customerGreeting').textContent=(user.user_metadata?.full_name||user.email?.split('@')[0]||'Client').split(' ')[0];
 try{await loadAccount();}catch(error){show($('profilePanel'),true);notice('profileMessage',errorText(error),'error');}await loadHotels();await loadRequests();notificationBaseline=false;notificationIds.clear();await loadCustomerNotifications();clearInterval(notificationTimer);notificationTimer=setInterval(()=>{if(!document.hidden)loadCustomerNotifications();},30000);
}
async function loadAccount(){
 const {data,error}=await supabase.from('hotel_customer_accounts').select('user_id,full_name,phone').eq('user_id',state.user.id).maybeSingle();
 if(error)throw error;
 state.account=data;
 $('profileName').value=data?.full_name||state.user.user_metadata?.full_name||'';
 $('profilePhone').value=data?.phone||state.user.user_metadata?.phone||'';
 show($('profilePanel'),!data);
}
async function saveAccount(event){
 event.preventDefault();
 if(!state.user)return;
 const full_name=$('profileName').value.trim(),phone=$('profilePhone').value.trim();
 if(full_name.length<2){notice('authMessage','Indiquez votre nom complet.','error');return;}
 try{
  const {data,error}=await supabase.from('hotel_customer_accounts').upsert({user_id:state.user.id,full_name,phone,updated_at:new Date().toISOString()},{onConflict:'user_id'}).select('user_id,full_name,phone').single();
  if(error)throw error;
  state.account=data;show($('profilePanel'),false);$('customerGreeting').textContent=full_name.split(' ')[0];notice('profileMessage','Profil enregistré. Vous pouvez envoyer une demande de séjour.','success');
 }catch(error){notice('profileMessage',errorText(error),'error');}
}
async function loadHotels(){
 const list=$('hotelList');list.replaceChildren(el('p','muted','Chargement des établissements…'));
 const {data,error}=await supabase.from('hotel_public_profiles')
  .select('hotel_id,slug,public_name,description,address,city,phone,contact_email,website_url,cover_image_url,booking_enabled')
  .eq('is_published',true).order('public_name',{ascending:true});
 if(error){list.replaceChildren(el('p','muted','Impossible de charger les établissements. Réessayez.'));return;}
 state.hotels=data||[];renderHotels();
}
function renderHotels(){
 const list=$('hotelList');list.replaceChildren();
 const query=$('cityFilter').value.trim().toLocaleLowerCase('fr');
 const hotels=state.hotels.filter(h=>!query||String(h.city||'').toLocaleLowerCase('fr').includes(query));
 if(!hotels.length){list.append(el('p','muted',state.hotels.length?'Aucun établissement ne correspond à cette ville.':'Aucun établissement n’est encore publié. Les hôtels apparaîtront ici après activation de leur fiche publique.'));return;}
 hotels.forEach(hotel=>{
  const card=el('article','hotel'),cover=el('div','hotel-cover');if(hotel.cover_image_url){try{const imageUrl=new URL(hotel.cover_image_url);if(imageUrl.protocol==='https:')cover.style.backgroundImage='linear-gradient(0deg,rgba(16,40,58,.15),rgba(16,40,58,.15)),url("'+imageUrl.href.replace(/["\\]/g,'')+'")';}catch{}}
  const body=el('div','hotel-body');body.append(el('h3','',hotel.public_name),el('div','city',[hotel.city,hotel.address].filter(Boolean).join(' · ')),el('p','',hotel.description||'Découvrez cet établissement et ses chambres.'));
  if(hotel.phone)body.append(el('p','muted','Téléphone : '+hotel.phone));
  const button=el('button','btn '+(hotel.booking_enabled?'primary':'ghost'),hotel.booking_enabled?'Voir les disponibilités':'Consulter la fiche');
  button.type='button';button.addEventListener('click',()=>openBooking(hotel));
  body.append(button);card.append(cover,body);list.append(card);
 });
}
function openBooking(hotel){
 state.selectedHotel=hotel;state.roomType=null;state.rooms=[];
 $('bookingHotelName').textContent=hotel.public_name;$('bookingHotelLocation').textContent=[hotel.city,hotel.address].filter(Boolean).join(' · ');
 $('arrivalDate').value=localDate(1);$('departureDate').value=localDate(2);$('guestCount').value='1';
 $('roomList').replaceChildren();show($('bookingForm'),false);clearNotice('bookingMessageBox');
 show($('bookingPanel'),true);$('bookingPanel').scrollIntoView({behavior:'smooth',block:'start'});
 $('searchRooms').disabled=!hotel.booking_enabled;
 if(!hotel.booking_enabled)notice('bookingMessageBox','Cet établissement n’a pas encore activé les demandes en ligne.');
}
async function searchRooms(){
 if(!state.selectedHotel||!state.selectedHotel.booking_enabled)return;
 const arrival=$('arrivalDate').value,departure=$('departureDate').value,guests=Number($('guestCount').value);
 if(!arrival||!departure||departure<=arrival){notice('bookingMessageBox','La date de départ doit être après la date d’arrivée.','error');return;}
 $('searchRooms').disabled=true;$('searchRooms').textContent='Recherche…';
 try{
  const {data,error}=await supabase.rpc('search_hotel_room_types',{p_hotel_id:state.selectedHotel.hotel_id,p_arrival:arrival,p_departure:departure,p_guests:guests});
  if(error)throw error;
  state.rooms=data||[];state.roomType=null;renderRooms();
 }catch(error){notice('bookingMessageBox',errorText(error),'error');}
 finally{$('searchRooms').disabled=false;$('searchRooms').textContent='Rechercher les chambres disponibles';}
}
function renderRooms(){
 const list=$('roomList');list.replaceChildren();show($('bookingForm'),false);
 if(!state.rooms.length){list.append(el('p','muted','Aucune chambre disponible pour ces dates et ce nombre de voyageurs.'));return;}
 state.rooms.forEach(room=>{
  const card=el('article','room'),features=(room.amenities||[]).join(' · ');
  card.append(el('h4','',room.room_type),el('div','price','À partir de '+money(room.min_price)+' / nuit'),el('p','muted',room.available_count+' chambre(s) disponible(s) · capacité jusqu’à '+room.max_capacity+' personne(s)'),el('p','muted',features||'Équipements selon la chambre.'));
  const button=el('button','btn '+(state.roomType===room.room_type?'gold':'ghost'),state.roomType===room.room_type?'Sélectionné':'Choisir ce type');
  button.type='button';button.addEventListener('click',()=>selectRoom(room));card.append(button);list.append(card);
 });
}
function selectRoom(room){
 state.roomType=room.room_type;
 const nights=Math.round((new Date($('departureDate').value+'T12:00:00')-new Date($('arrivalDate').value+'T12:00:00'))/86400000);
 $('selectedRoomTitle').textContent=room.room_type;
 $('selectedRoomEstimate').textContent='Estimation indicative à partir de '+money(Number(room.min_price)*nights)+' pour '+nights+' nuit(s). Le tarif final sera confirmé par l’hôtel.';
 renderRooms();show($('bookingForm'),true);
}
async function sendBooking(event){
 event.preventDefault();
 if(!state.user||!state.account){notice('bookingMessageBox','Enregistrez d’abord votre profil client.','error');return;}
 if(!state.selectedHotel||!state.roomType){notice('bookingMessageBox','Choisissez un hôtel et un type de chambre.','error');return;}
 const button=$('sendBooking');button.disabled=true;button.textContent='Envoi…';
 try{
  const {data,error}=await supabase.rpc('create_customer_booking_request',{
   p_hotel_id:state.selectedHotel.hotel_id,p_room_type:state.roomType,
   p_arrival:$('arrivalDate').value,p_departure:$('departureDate').value,
   p_guests:Number($('guestCount').value),p_message:$('bookingMessage').value.trim()
  });
  if(error)throw error;
  notice('bookingMessageBox','Votre demande a bien été transmise. Elle n’est pas encore confirmée : l’hôtel doit la traiter. Référence : '+String(data).slice(0,8).toUpperCase(),'success');
  show($('bookingForm'),false);await loadRequests();
 }catch(error){notice('bookingMessageBox',errorText(error),'error');}
 finally{button.disabled=false;button.textContent='Envoyer ma demande';}
}
const statusLabels={pending:'En attente',contacted:'Hôtel contacté',rejected:'Refusée',cancelled:'Annulée',converted:'Réservation confirmée'};
async function loadRequests(){
 if(!state.user)return;
 const generation=++state.requestGeneration,owner=state.user.id;
 const list=$('requestList');list.replaceChildren(el('p','muted','Chargement…'));
 const {data,error}=await supabase.from('hotel_booking_requests')
  .select('id,hotel_id,room_type,arrival,departure,guests,estimated_amount,status,manager_note,reservation_reference,created_at')
  .order('created_at',{ascending:false}).limit(50);
 if(generation!==state.requestGeneration||state.user?.id!==owner)return;
 if(error){list.replaceChildren(el('p','muted','Impossible de charger vos demandes.'));return;}
 list.replaceChildren();
 if(!data?.length){list.append(el('p','muted','Aucune demande pour le moment.'));return;}
 const hotels=new Map(state.hotels.map(h=>[h.hotel_id,h.public_name]));
 data.forEach(request=>{
  const card=el('article','request'),head=el('div','row');
  const title=el('strong','',(hotels.get(request.hotel_id)||'Hôtel')+' · '+request.room_type);
  const badge=el('span','badge '+request.status,statusLabels[request.status]||request.status);
  head.append(title,badge);
  card.append(head,el('p','muted',dateLabel(request.arrival)+' → '+dateLabel(request.departure)+' · '+request.guests+' voyageur(s)'),el('p','muted','Estimation : '+money(request.estimated_amount)));
  if(request.status==='converted'&&request.reservation_reference)card.append(el('p','muted','Réservation confirmée · Référence : '+request.reservation_reference));
  if(request.manager_note)card.append(el('p','','Message de l’hôtel : '+request.manager_note));
  if(['pending','contacted'].includes(request.status)){
   const cancel=el('button','btn danger','Annuler la demande');cancel.type='button';cancel.addEventListener('click',async()=>{
    if(!confirm('Annuler cette demande ?'))return;cancel.disabled=true;
    const {error}=await supabase.rpc('cancel_customer_booking_request',{p_request_id:request.id});
    if(error){notice('bookingMessageBox',errorText(error),'error');cancel.disabled=false;return;}await loadRequests();
   });card.append(cancel);
  }
  list.append(card);
 });
}

let notificationBaseline=false,notificationIds=new Set(),notificationTimer=null;
const customerAlertsEnabled=()=>{try{return localStorage.getItem('soonre-customer-alerts:'+state.user?.id)==='on';}catch(_){return false;}};
function updateCustomerAlertButton(){
 const b=$('customerAlertToggle'),status=$('customerAlertStatus');if(!b||!status)return;
 const supported='Notification'in window;
 b.disabled=!supported;b.textContent=customerAlertsEnabled()?'Désactiver les alertes navigateur':'Activer les alertes navigateur';
 status.textContent=!supported?'Les alertes système ne sont pas disponibles dans ce navigateur.':customerAlertsEnabled()?'Alertes activées pendant que cette page reste ouverte.':'Les notifications restent visibles ici. Les alertes navigateur sont facultatives.';
}
async function loadCustomerNotifications(){
 if(!state.user)return;
 const owner=state.user.id;
 try{
  const {data,error}=await supabase.from('hotel_notifications')
   .select('id,hotel_id,event_type,title,message,created_at')
   .eq('audience','customer').order('created_at',{ascending:false}).limit(30);
  if(error)throw error;if(state.user?.id!==owner)return;
  const rows=data||[],ids=rows.map(n=>n.id);let readIds=new Set();
  if(ids.length){const readResult=await supabase.from('hotel_notification_reads').select('notification_id').eq('user_id',owner).in('notification_id',ids);if(readResult.error)throw readResult.error;readIds=new Set((readResult.data||[]).map(r=>r.notification_id));}
  const list=$('customerNotificationList'),count=$('customerNotificationCount');if(!list)return;
  const unread=rows.filter(n=>!readIds.has(n.id)).length;if(count)count.textContent=unread?String(unread)+' non lue(s)':'';
  list.replaceChildren();
  if(!rows.length)list.append(el('p','muted','Aucune notification pour le moment.'));
  rows.forEach(n=>{
   const card=el('article','request'),head=el('div','row'),title=el('strong','',n.title),badge=el('span','badge',readIds.has(n.id)?'Lue':'Nouvelle');
   head.append(title,badge);card.append(head,el('p','',n.message),el('p','muted',new Date(n.created_at).toLocaleString('fr-FR')));
   if(!readIds.has(n.id)){const b=el('button','btn ghost','Marquer comme lue');b.type='button';b.addEventListener('click',async()=>{b.disabled=true;const r=await supabase.rpc('mark_hotel_notification_read',{p_notification_id:n.id});if(r.error){b.disabled=false;notice('profileMessage',errorText(r.error),'error');return;}await loadCustomerNotifications();});card.append(b);}
   list.append(card);
  });
  if(notificationBaseline&&customerAlertsEnabled()&&'Notification'in window&&Notification.permission==='granted'){
   for(const n of rows){if(!notificationIds.has(n.id)){try{new Notification(n.title,{body:n.message,tag:'soonre-customer:'+n.id});}catch(_){}}}
  }
  notificationIds=new Set(ids);notificationBaseline=true;updateCustomerAlertButton();
 }catch(error){const list=$('customerNotificationList');if(list)list.replaceChildren(el('p','muted','Impossible de charger les notifications : '+errorText(error)));}
}
async function toggleCustomerAlerts(){
 if(!state.user||!('Notification'in window))return;
 if(customerAlertsEnabled()){localStorage.removeItem('soonre-customer-alerts:'+state.user.id);updateCustomerAlertButton();return;}
 try{const permission=await Notification.requestPermission();if(permission==='granted'){localStorage.setItem('soonre-customer-alerts:'+state.user.id,'on');await loadCustomerNotifications();}else $('customerAlertStatus').textContent='Autorisation refusée. Vous pouvez la modifier dans les réglages du navigateur.';updateCustomerAlertButton();}catch(_){$('customerAlertStatus').textContent='Alertes indisponibles dans ce navigateur.';}
}

async function handleAuth(event){
 event.preventDefault();if(state.busy)return;state.busy=true;
 const button=$('authSubmit');button.disabled=true;clearNotice('authMessage');
 try{
  const email=$('authEmail').value.trim(),password=$('authPassword').value;
  if(state.mode==='signup'){
   const full_name=$('signupName').value.trim(),phone=$('signupPhone').value.trim();
   if(full_name.length<2)throw new Error('Indiquez votre nom complet.');
   const {data,error}=await supabase.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin+'/client.html',data:{full_name,phone,account_type:'customer'}}});
   if(error)throw error;
   if(data.session?.user){await onSignedIn(data.session.user);}
   else notice('authMessage','Compte créé. Confirmez votre adresse email depuis le message reçu, puis revenez sur cette page pour vous connecter.','success');
  }else{
   const {data,error}=await supabase.auth.signInWithPassword({email,password});
   if(error)throw error;if(data.user)await onSignedIn(data.user);
  }
 }catch(error){notice('authMessage',errorText(error),'error');}
 finally{state.busy=false;button.disabled=false;}
}
async function signOut(){clearInterval(notificationTimer);notificationTimer=null;notificationIds.clear();notificationBaseline=false;await supabase.auth.signOut();showAuth();}
async function start(){
 if(!supabase){notice('authMessage','Le service de connexion est momentanément indisponible.','error');return;}
 $('arrivalDate').min=localDate(0);$('departureDate').min=localDate(1);
 $('signinTab').addEventListener('click',()=>setMode('signin'));$('signupTab').addEventListener('click',()=>setMode('signup'));
 $('authForm').addEventListener('submit',handleAuth);$('profileForm').addEventListener('submit',saveAccount);
 $('cityFilter').addEventListener('input',renderHotels);$('searchRooms').addEventListener('click',searchRooms);
 $('bookingForm').addEventListener('submit',sendBooking);$('closeBooking').addEventListener('click',()=>show($('bookingPanel'),false));
 $('signoutBtn').addEventListener('click',signOut);$('refreshRequests').addEventListener('click',loadRequests);$('customerAlertToggle').addEventListener('click',toggleCustomerAlerts);
 const {data:{session}}=await supabase.auth.getSession();
 if(session?.user)await onSignedIn(session.user);else showAuth();
 supabase.auth.onAuthStateChange((_event,session)=>{setTimeout(()=>{if(session?.user){if(state.user?.id!==session.user.id)onSignedIn(session.user);}else if(state.user)showAuth();},0);});
}
start().catch(error=>notice('authMessage',errorText(error),'error'));
})();