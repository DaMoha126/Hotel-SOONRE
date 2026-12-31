(function(){
'use strict';
const M=window.HotelSoonreOnboardingModel, KEY='soonre:onboarding:draft:v1';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
let step=0, config=loadDraft()||M.createEmptyConfig();
function loadDraft(){try{return JSON.parse(localStorage.getItem(KEY)||'null')}catch{return null}}
function saveDraft(){config=collect();config.onboarding.updatedAt=new Date().toISOString();localStorage.setItem(KEY,JSON.stringify(config));$('#saveState').textContent='Brouillon enregistré sur cet appareil';}
function collect(){
 const c=M.createEmptyConfig();
 $$('[name]').forEach(el=>{const path=el.name.split('.');let o=c;path.slice(0,-1).forEach(k=>o=o[k]);o[path.at(-1)]=el.type==='checkbox'?el.checked:el.value;});
 c.buildings=$$('.building').map((b,i)=>({id:'building-'+(i+1),name:b.querySelector('.building-name').value||'Bâtiment '+(i+1),floors:Number(b.querySelector('.building-floors').value)||1,rooms:[...b.querySelectorAll('.room-row')].map(r=>({number:r.querySelector('.room-number').value,type:r.querySelector('.room-type').value,capacity:Number(r.querySelector('.room-capacity').value)||1,nightlyRate:Number(r.querySelector('.room-rate').value)||0}))}));
 c.facilities={};$$('[data-facility]').forEach(el=>{const k=el.dataset.facility,box=el.closest('.facility-detail');c.facilities[k]=el.checked?{enabled:true,name:box?.querySelector('[data-name]')?.value||'',quantity:Number(box?.querySelector('[data-quantity]')?.value)||1,details:box?.querySelector('textarea')?.value||''}:{enabled:false};});
 c.departments=$$('.departments input:checked').map(x=>x.value);
 c.operations.acceptedPayments=$$('.payment-list input:checked').map(x=>x.value);
 return M.normalizeConfig(c);
}
function restore(){
 const c=M.normalizeConfig(config);
 $$('[name]').forEach(el=>{const path=el.name.split('.');let v=c;path.forEach(k=>v=v?.[k]);if(v!==undefined){if(el.type==='checkbox')el.checked=!!v;else el.value=v;}});
 c.buildings.forEach(b=>addBuilding(b));
 Object.entries(c.facilities).forEach(([k,v])=>{const el=$('[data-facility="'+k+'"]');if(el){el.checked=!!v.enabled;renderFacilityDetail(k,v);}});
 c.departments.forEach(k=>{const el=$('.departments [value="'+k+'"]');if(el)el.checked=true;});
 c.operations.acceptedPayments.forEach(k=>{const el=$('.payment-list [value="'+k+'"]');if(el)el.checked=true;});
 updateTotals();
}
function addBuilding(data){
 const node=$('#buildingTemplate').content.firstElementChild.cloneNode(true), list=$('#buildings');list.append(node);
 node.querySelector('.building-title').textContent=data?.name||'Bâtiment '+list.children.length;
 node.querySelector('.building-name').value=data?.name||'';
 node.querySelector('.building-floors').value=data?.floors||1;
 node.querySelector('.remove').onclick=()=>{node.remove();updateTotals();};
 node.querySelector('.add-room').onclick=()=>addRoom(node);
 (data?.rooms||[{number:'',type:'Standard',capacity:1,nightlyRate:0}]).forEach(r=>addRoom(node,r));
 node.querySelector('.building-name').addEventListener('input',()=>node.querySelector('.building-title').textContent=node.querySelector('.building-name').value||'Bâtiment');
 updateTotals();
}
function addRoom(building,data){
 const row=$('#roomTemplate').content.firstElementChild.cloneNode(true);building.querySelector('.rooms').append(row);
 row.querySelector('.room-number').value=data?.number||'';
 row.querySelector('.room-type').value=data?.type||'Standard';
 row.querySelector('.room-capacity').value=data?.capacity||1;
 row.querySelector('.room-rate').value=data?.nightlyRate||0;
 row.querySelector('.remove-room').onclick=()=>{row.remove();updateTotals();};
 row.querySelectorAll('input,select').forEach(el=>el.addEventListener('input',updateTotals));
 updateTotals();
}
function updateTotals(){const bs=$$('.building');const rooms=bs.reduce((n,b)=>n+b.querySelectorAll('.room-row').length,0);$('#roomTotals').textContent=bs.length+' bâtiment(s) · '+rooms+' chambre(s)';}
function renderFacilityDetail(key,data={}){
 const container=$('#facilityDetails'),id='facility-'+key;let box=$('#'+id);
 if(!data.enabled){box?.remove();return;}
 if(!box){box=document.createElement('div');box.className='facility-detail';box.id=id;box.innerHTML='<h3></h3><div class="fields"><label>Nom (facultatif)<input data-name maxlength="80"></label><label>Nombre<input data-quantity type="number" min="1" max="100" value="1"></label><label class="wide">Précisions<textarea rows="2" maxlength="500"></textarea></label></div>';container.append(box);}
 box.querySelector('h3').textContent=key.replaceAll('_',' ');
 box.querySelector('[data-name]').value=data.name||'';
 box.querySelector('[data-quantity]').value=data.quantity||1;
 box.querySelector('textarea').value=data.details||'';
}
function showStep(n){step=Math.max(0,Math.min(4,n));$$('.panel').forEach(p=>p.classList.toggle('active',Number(p.dataset.panel)===step));$$('.step').forEach(b=>{b.classList.toggle('active',Number(b.dataset.step)===step);b.classList.toggle('done',Number(b.dataset.step)<step);});$('#stepLabel').textContent='Étape '+(step+1)+' sur 5';$('#progressPercent').textContent=((step+1)*20)+' %';$('#progressBar').style.width=((step+1)*20)+'%';$('#prev').disabled=step===0;$('#next').textContent=step===4?'Vérifier la configuration':'Continuer →';if(step===4)renderSummary();}
function stepErrors(){const c=collect(),e=[];if(step===0){if(!c.hotel.name)e.push('Indiquez le nom de votre hôtel.');if(!c.hotel.city)e.push('Indiquez la ville.');}if(step===1){if(!c.buildings.length)e.push('Ajoutez au moins un bâtiment.');c.buildings.forEach(b=>{if(!b.name)e.push('Donnez un nom à chaque bâtiment.');if(!b.rooms.length)e.push('Ajoutez au moins une chambre dans chaque bâtiment.');b.rooms.forEach(r=>{if(!r.number)e.push('Renseignez le numéro de chaque chambre.');});});}if(step===4&&!c.operations.acceptedPayments.length)e.push('Sélectionnez au moins un moyen de paiement.');return e;}
function renderSummary(){const c=collect(),v=M.validateConfig(c);$('#summary').innerHTML='<h3>Résumé de votre établissement</h3><p><b>'+esc(c.hotel.name||'Votre hôtel')+'</b> · '+esc(c.hotel.city||'Ville non renseignée')+'</p><p>'+v.totals.buildings+' bâtiment(s), '+v.totals.rooms+' chambre(s), '+v.totals.floors+' étage(s) au total.</p><p>Installations : '+Object.entries(c.facilities).filter(([,x])=>x.enabled).map(([k])=>esc(k.replaceAll('_',' '))).join(', ')+'</p><p>Services internes : '+c.departments.length+' sélectionné(s).</p><p>Paiements : '+c.operations.acceptedPayments.map(esc).join(', ')+'</p>';}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
$('#addBuilding').onclick=()=>addBuilding();
$('#next').onclick=()=>{const e=stepErrors();$('#errors').textContent=e.join(' ');if(e.length)return;saveDraft();if(step<4)showStep(step+1);else{const result=M.validateConfig(collect());$('#errors').textContent=result.errors.join(' ');if(result.valid){const blob=new Blob([JSON.stringify(result.config,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='configuration-hotel-brouillon.json';a.click();URL.revokeObjectURL(url);$('#errors').textContent='Configuration vérifiée. Un fichier JSON de démonstration a été généré. Le compte et l’hôtel ne sont pas encore créés.';}}};
$('#prev').onclick=()=>{saveDraft();showStep(step-1);};
$$('.step').forEach(b=>b.onclick=()=>{if(Number(b.dataset.step)<=step)showStep(Number(b.dataset.step));});
$$('[data-facility]').forEach(el=>el.addEventListener('change',()=>{renderFacilityDetail(el.dataset.facility,{enabled:el.checked});}));
$('#wizardForm').addEventListener('input',()=>{updateTotals();$('#errors').textContent='';});
restore();showStep(0);
})();