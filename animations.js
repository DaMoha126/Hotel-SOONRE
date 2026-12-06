/* Animations d'ambiance : présentation uniquement. Aucune donnée, aucun droit, aucune écriture serveur. */
(function(){
'use strict';
const X=window.SOONRE_EXPERIENCE;
if(!X||typeof X.motionTier!=='function'||typeof Element.prototype.animate!=='function')return;
const tier=()=>X.motionTier(),EASE='cubic-bezier(.2,.8,.2,1)';
let guarded=false,lastReveal=-1e9,lastPage=null,revealedFor=null;

// Garde-fou : si l'appareil saccade pendant la première animation, on repasse en mode léger.
function guard(){
 if(guarded||tier()!=='full'||typeof requestAnimationFrame!=='function')return;
 guarded=true;const deltas=[];let last=performance.now();const stopAt=last+1500;
 const finish=()=>{const sample=deltas.slice(3);if(sample.length<12){guarded=false;return;}
  if(sample.filter(d=>d>34).length/sample.length>.3){X.downgradeMotion();toast('Animations allégées automatiquement pour garder l’application fluide','warning');}};
 const tick=now=>{if(document.hidden){guarded=false;return;}deltas.push(now-last);last=now;if(now<stopAt)requestAnimationFrame(tick);else finish();};
 requestAnimationFrame(tick);
}

// 1. « La pièce s'allume » : l'espace de travail se révèle depuis un cercle, d'abord flou puis net.
function reveal(){
 const app=document.getElementById('app'),main=app?.querySelector('.main');if(!app)return;
 const radius=Math.ceil(Math.hypot(innerWidth,innerHeight)),at=' at 50% 38vh';lastReveal=performance.now();
 app.animate([{clipPath:'circle(0px'+at+')'},{clipPath:'circle('+radius+'px'+at+')'}],{duration:1300,easing:EASE});
 // Le flou porte sur le contenu seulement : un filtre sur #app déplacerait le menu fixe.
 main?.animate([{filter:'blur(14px)',opacity:.4},{filter:'blur(0px)',opacity:1}],{duration:1300,easing:EASE});
 guard();
}
const originalApp=showApp;
showApp=function(){
 const result=originalApp.apply(this,arguments),user=db.currentUser?.id;
 if(user&&revealedFor!==user&&tier()==='full'){revealedFor=user;reveal();}
 return result;
};

// 5. « Tout est animé » : les blocs de la page apparaissent l'un après l'autre (9 au maximum).
const TARGETS='.workspace-hero,.workspace-agenda,.kpi,.workspace-shortcut,.card,.room-card,.chat-panel,.filters';
function stagger(page){
 if(tier()!=='full'||!page?.classList.contains('active'))return;
 const all=[...page.querySelectorAll(TARGETS)].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&r.top<innerHeight*1.1;});
 const nodes=all.filter(el=>!all.some(other=>other!==el&&other.contains(el))).slice(0,9);
 const base=performance.now()-lastReveal<1500?300:0;
 nodes.forEach((el,i)=>el.animate([
  {opacity:0,transform:'perspective(900px) rotateX(18deg) translateY(10px)',filter:'blur(18px)'},
  {opacity:1,transform:'none',filter:'blur(0px)'}
 ],{duration:600,delay:base+i*80,easing:EASE,fill:'backwards'}));
 guard();
}
const originalPage=showPage;
showPage=function(name){
 const result=originalPage.apply(this,arguments);
 if(name!==lastPage){lastPage=name;if(tier()==='full'&&typeof requestAnimationFrame==='function')requestAnimationFrame(()=>stagger(document.getElementById('page-'+name)));}
 return result;
};

// 3. Les courbes se redessinent d'un tracé fluide quand la période ou les chiffres changent.
if(window.Chart?.register){
 Chart.register({id:'soonreMorph',beforeUpdate(chart){
  if(chart.config.type!=='line'||tier()!=='full')return;
  chart.options.animation={duration:900,easing:'easeInOutCubic'};
  for(const dataset of chart.data.datasets)dataset.tension=.4;
 }});
}

// 6. Messagerie : seuls les vrais nouveaux messages arrivent avec une animation (rien n'est simulé).
const box=document.getElementById('chatMessages');
if(box&&typeof MutationObserver==='function'){
 const seen=new Set();let primed=false;
 const keyOf=n=>[n.querySelector('time')?.dateTime,n.querySelector('strong')?.textContent,n.querySelector('p')?.textContent].join('|');
 new MutationObserver(()=>{
  const items=[...box.querySelectorAll('.chat-message')];
  if(!items.length){seen.clear();primed=false;return;}
  const fresh=items.filter(n=>!seen.has(keyOf(n)));for(const n of items)seen.add(keyOf(n));
  if(!primed){primed=true;return;}
  const level=tier();if(level==='off'||!fresh.length||fresh.length>3||fresh.at(-1)!==items.at(-1))return;
  for(const n of fresh){const origin=n.classList.contains('is-own')?'100% 100%':'0% 100%';
   n.animate(level==='full'
    ?[{opacity:0,transform:'translateY(14px) scale(.94)',filter:'blur(6px)',transformOrigin:origin},{opacity:1,transform:'none',filter:'blur(0px)',transformOrigin:origin}]
    :[{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}],
    {duration:level==='full'?420:200,easing:EASE});}
 }).observe(box,{childList:true});
}
})();
