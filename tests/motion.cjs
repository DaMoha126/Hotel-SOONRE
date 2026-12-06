const fs=require('fs'),path=require('path'),assert=require('assert');const{JSDOM,ResourceLoader,VirtualConsole}=require('jsdom');
const root=path.resolve(__dirname,'..');
class Loader extends ResourceLoader{fetch(url){if(url.includes('chart'))return Promise.resolve(Buffer.from('window.Chart=class{constructor(){this.destroy=()=>{}}};'));if(url.includes('supabase.js'))return Promise.resolve(Buffer.from('window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),signOut:async()=>({error:null})}})};'));if(url.startsWith('https://soonre.test/')){const file=path.join(root,new URL(url).pathname);return Promise.resolve(fs.readFileSync(file));}return Promise.resolve(Buffer.from(''));}}
(async()=>{
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(fs.readFileSync(root+'/index.html','utf8'),{url:'https://soonre.test/index.html',runScripts:'dangerously',resources:new Loader(),pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
  w.structuredClone=structuredClone;w.confirm=()=>true;w.__anims=[];w.__reduced=false;
  w.Element.prototype.animate=function(keyframes,options){w.__anims.push({el:this,keyframes,options});return{cancel(){},finished:Promise.resolve()};};
  w.Element.prototype.getBoundingClientRect=function(){return{width:100,height:100,top:0,left:0,right:100,bottom:100};};
  w.matchMedia=q=>({matches:w.__reduced===true&&String(q).includes('reduce'),addEventListener(){},removeEventListener(){}});
  Object.defineProperty(w.navigator,'hardwareConcurrency',{value:8,configurable:true});
 }});
 await new Promise(r=>dom.window.addEventListener('load',r));await new Promise(r=>setTimeout(r,300));assert.deepEqual(errors,[],'Startup errors');
 const results=await dom.window.eval(`(async()=>{
  const checks=[],wait=ms=>new Promise(r=>setTimeout(r,ms));function check(v,n){if(!v)throw Error(n);checks.push(n);}
  const anims=()=>window.__anims,rotate=()=>anims().filter(a=>JSON.stringify(a.keyframes).includes('rotateX'));
  db.currentUser={id:'motion-test',nom:'Test',role:'Directeur Général',actif:true};db.hotelId='test';
  check(SOONRE_EXPERIENCE.motionTier()==='light'&&document.documentElement.dataset.motion==='light','Animations are light by default');
  showPage('chambres');await wait(60);check(rotate().length===0,'Light mode never uses blur or 3D entrances');
  const box=document.getElementById('experienceMotion');box.checked=true;box.onchange();
  check(SOONRE_EXPERIENCE.motionTier()==='full'&&document.documentElement.dataset.motion==='full','Opting in enables full animations');
  anims().length=0;showPage('clients');await wait(80);
  const entrance=rotate();check(entrance.length>0&&entrance.length<=9,'Page blocks enter one by one, 9 at most');
  check(entrance.every((a,i)=>a.options.delay===(a.options.delay>=0?a.options.delay:-1))&&entrance[1]?.options.delay>entrance[0].options.delay,'Entrance delays are staggered');
  check(entrance.every(a=>a.options.fill==='backwards'),'Blocks stay hidden until their turn');
  const before=anims().length;showPage('clients');await wait(60);check(anims().length===before,'Re-opening the same page does not replay the entrance');
  anims().length=0;try{showApp();}catch(e){}
  check(anims().some(a=>String(a.keyframes[0].clipPath||'').startsWith('circle(0px')),'Opening reveals the workspace from a circle');
  check(anims().filter(a=>a.keyframes[0].filter==='blur(14px)').every(a=>a.el.classList.contains('main')),'Blur is limited to the content area');
  const chat=document.getElementById('chatMessages');
  const msg=(id,own)=>{const a=document.createElement('article');a.className='chat-message'+(own?' is-own':'');const t=document.createElement('time');t.dateTime='2026-11-28T10:0'+id+':00Z';const s=document.createElement('strong');s.textContent='Test';const p=document.createElement('p');p.textContent='Message '+id;a.append(s,t,p);return a;};
  chat.replaceChildren(msg(1),msg(2));await wait(30);anims().length=0;
  chat.append(msg(3,true));await wait(30);
  const bubble=anims().filter(a=>a.el.classList.contains('chat-message'));
  check(bubble.length===1&&bubble[0].keyframes[0].transformOrigin==='100% 100%','A genuinely new message pops in from its own side');
  anims().length=0;chat.replaceChildren(...[4,5,6,7,8].map(i=>msg(i)));await wait(30);
  check(anims().filter(a=>a.el.classList.contains('chat-message')).length===0,'Loading older history does not animate');
  chat.replaceChildren();await wait(30);chat.replaceChildren(msg(1),msg(2));await wait(30);
  check(anims().filter(a=>a.el.classList.contains('chat-message')).length===0,'First load of a conversation does not animate');
  SOONRE_EXPERIENCE.setTheme('coral');await wait(1200);
  check(document.documentElement.style.getPropertyValue('--experience-accent')==='224 103 91','Accent colour fades to the chosen theme');
  window.__reduced=true;check(SOONRE_EXPERIENCE.motionTier()==='off','Reduce-motion setting wins over the preference');
  anims().length=0;showPage('stock');await wait(60);check(anims().length===0,'No animation at all when motion is reduced');
  window.__reduced=false;SOONRE_EXPERIENCE.downgradeMotion();
  check(SOONRE_EXPERIENCE.motionTier()==='light'&&!document.getElementById('experienceMotion').checked,'Slow devices fall back to light mode');
  check(JSON.parse(localStorage.getItem('soonre-appearance-v1')).smoothMotion===false,'The fallback is remembered on this browser');
  return checks;
 })()`);
 console.log(results.map(x=>'PASS '+x).join('\n'));assert.deepEqual(errors,[]);dom.window.close();
})().catch(e=>{console.error(e);process.exit(1)});
