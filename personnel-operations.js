/* Hotel SOONRE — validated HR and attendance operations. */
(function(){
'use strict';
const canManage=()=>!!(window.db?.currentUser&&typeof window.hasAppPermission==='function'&&window.hasAppPermission('personnel.manage'));
const notify=(message,type='warning')=>{if(typeof window.toast==='function')window.toast(message,type);};
const validDate=value=>{
 if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(String(value||'')))return false;
 const date=new Date(value+'T12:00:00');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
};
const validTime=value=>/^([01]\\d|2[0-3]):[0-5]\\d$/.test(String(value||''));
const originalRenderPersonnel=window.renderPersonnel;
window.renderPersonnel=function(){
 if(typeof originalRenderPersonnel==='function')originalRenderPersonnel.apply(this,arguments);
 const table=document.getElementById('personnelTable');if(!table)return;
 const allowed=canManage();
 table.querySelectorAll('tr').forEach(row=>{
  const buttons=row.querySelectorAll('button');
  buttons.forEach((button,index)=>{button.hidden=!allowed;if(index===buttons.length-1&&allowed){button.textContent='Désactiver';button.title='Désactiver sans supprimer l’historique';button.setAttribute('aria-label','Désactiver cet employé');}});
 });
};
const originalOpenEmp=window.openEmpModal;
window.openEmpModal=function(){
 if(!canManage()){notify('Gestion du personnel non autorisée');return;}
 return originalOpenEmp.apply(this,arguments);
};
const originalSaveEmp=window.saveEmp;
window.saveEmp=function(event,id){
 if(event?.preventDefault)event.preventDefault();
 if(!canManage()){notify('Gestion du personnel non autorisée');return false;}
 const byId=x=>document.getElementById(x);
 const fields=['epMat','epNom','epPrenom','epPoste','epService','epTel','epCnss','epContrat','epSal','epDate','epActif'];
 if(fields.some(key=>!byId(key))){notify('Formulaire du personnel incomplet');return false;}
 const matricule=byId('epMat').value.trim(),nom=byId('epNom').value.trim(),prenom=byId('epPrenom').value.trim(),poste=byId('epPoste').value.trim();
 const salaire=Number(byId('epSal').value),date=byId('epDate').value;
 if(!nom||!prenom||!poste||!Number.isFinite(salaire)||salaire<0||(date&&!validDate(date))){notify('Vérifiez le nom, le prénom, le poste, le salaire et la date d’embauche');return false;}
 if(matricule&&db.personnel.some(person=>person.id!==id&&String(person.matricule||'').trim().toLocaleLowerCase('fr')===matricule.toLocaleLowerCase('fr'))){notify('Ce matricule est déjà attribué');return false;}
 if(id&&!db.personnel.some(person=>person.id===id)){notify('Employé introuvable. Actualisez la page.');return false;}
 byId('epMat').value=matricule;byId('epNom').value=nom;byId('epPrenom').value=prenom;byId('epPoste').value=poste;
 return originalSaveEmp.call(this,event,id);
};
window.deleteEmp=function(id){
 if(!canManage()){notify('Gestion du personnel non autorisée');return;}
 const employee=db.personnel.find(person=>person.id===id);if(!employee)return;
 if(!employee.actif){notify('Cet employé est déjà désactivé','info');return;}
 if(typeof window.confirmDialog!=='function')return;
 confirmDialog('Désactiver cet employé ? Son dossier, ses pointages et ses bulletins seront conservés.',()=>{
  employee.actif=false;
  db.permanences=(db.permanences||[]).filter(item=>item.personnelId!==id);
  saveDB();renderPersonnel();if(typeof renderPermanences==='function')renderPermanences();
  notify('Employé désactivé. Son historique est conservé.','success');
 });
};
const originalRenderPointage=window.renderPointage;
window.renderPointage=function(){
 if(typeof originalRenderPointage==='function')originalRenderPointage.apply(this,arguments);
 const date=document.getElementById('ptDate')?.value||new Date().toISOString().slice(0,10);
 const rows=(db.pointages||[]).filter(item=>item.date===date);
 const active=(db.personnel||[]).filter(person=>person.actif);
 const checked=new Set(rows.filter(item=>validTime(item.arrivee)).map(item=>item.personnelId));
 const departed=new Set(rows.filter(item=>validTime(item.arrivee)&&validTime(item.depart)).map(item=>item.personnelId));
 const values={pointageActive:active.length,pointageArrivees:checked.size,pointageDeparts:departed.size,pointageAttente:Math.max(0,active.length-checked.size)};
 Object.entries(values).forEach(([id,value])=>{const node=document.getElementById(id);if(node)node.textContent=String(value);});
 const table=document.getElementById('pointageTable');
 table?.querySelectorAll('tr').forEach(row=>{const cell=row.cells?.[3];if(cell&&!cell.textContent.trim()){cell.textContent='Non pointé';cell.style.color='var(--muted)';cell.style.fontWeight='600';}});
};
const originalSavePointage=window.savePointage;
window.savePointage=function(event,id){
 if(event?.preventDefault)event.preventDefault();
 if(!canManage()){notify('Saisie du pointage non autorisée');return false;}
 const get=key=>document.getElementById(key)?.value||'';
 const employeeId=get('ptEmp'),date=get('ptDt'),shift=get('ptSh'),arrival=get('ptAr'),departure=get('ptDe');
 const employee=db.personnel.find(person=>person.id===employeeId);
 if(!employee||(!employee.actif&&!id)){notify('Sélectionnez un employé actif');return false;}
 if(!validDate(date)||!['jour','nuit'].includes(shift)||!validTime(arrival)||(departure&&!validTime(departure))){notify('Date, shift et heure d’arrivée obligatoires ; vérifiez les heures');return false;}
 if(departure===arrival){notify('L’heure de départ doit être différente de l’arrivée');return false;}
 if(id&&!db.pointages.some(item=>item.id===id)){notify('Pointage introuvable. Actualisez la page.');return false;}
 if(db.pointages.some(item=>item.id!==id&&item.date===date&&item.personnelId===employeeId)){notify('Un pointage existe déjà pour cet employé à cette date');return false;}
 return originalSavePointage.call(this,event,id);
};
window.pointerTous=function(){
 if(!canManage()){notify('Préparation de la feuille de présence non autorisée');return;}
 const date=document.getElementById('ptDate')?.value||new Date().toISOString().slice(0,10);
 if(!validDate(date)){notify('Choisissez une date valide');return;}
 const weekday=['DIMANCHE','LUNDI','MARDI','MERCREDI','JEUDI','VENDREDI','SAMEDI'][new Date(date+'T12:00:00').getDay()];
 let added=0;
 (db.personnel||[]).filter(person=>person.actif).forEach(person=>{
  if((db.pointages||[]).some(item=>item.date===date&&item.personnelId===person.id))return;
  const assignment=(db.permanences||[]).find(item=>item.jour===weekday&&item.personnelId===person.id);
  db.pointages.push({id:uid('pt'),date,personnelId:person.id,arrivee:'',depart:'',shift:assignment?.shift||'jour',note:'À pointer'});
  added++;
 });
 saveDB();renderPointage();
 notify(added+' ligne(s) préparée(s). Aucune présence n’a été déclarée automatiquement.', 'success');
};
const originalSetPermanence=window.setPermanence;
window.setPermanence=function(jour,shift){
 if(!canManage()){notify('Gestion des permanences non autorisée');return;}
 const result=originalSetPermanence.apply(this,arguments);
 const select=document.getElementById('pmEmp');
 if(select)Array.from(select.options).forEach(option=>{const employee=db.personnel.find(person=>person.id===option.value);if(employee&&!employee.actif)option.remove();});
 return result;
};
const originalSavePermanence=window.savePermanence;
window.savePermanence=function(jour,shift){
 if(!canManage()){notify('Gestion des permanences non autorisée');return;}
 const employeeId=document.getElementById('pmEmp')?.value;
 const employee=db.personnel.find(person=>person.id===employeeId);
 if(!employee||!employee.actif){notify('Choisissez un employé actif');return;}
 const conflict=(db.permanences||[]).find(item=>item.jour===jour&&item.personnelId===employeeId&&item.shift!==shift);
 if(conflict){notify('Cet employé est déjà affecté à un autre shift ce jour-là');return;}
 return originalSavePermanence.apply(this,arguments);
};
window.SOONRE_PERSONNEL_OPERATIONS={validDate,validTime,canManage};
})();