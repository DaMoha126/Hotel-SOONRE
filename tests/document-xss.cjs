const fs=require('fs'),path=require('path'),assert=require('assert');
const {JSDOM,ResourceLoader,VirtualConsole}=require('jsdom');
const root=path.resolve(__dirname,'..');
class Loader extends ResourceLoader{
 fetch(url){
  if(url.includes('chart'))return Promise.resolve(Buffer.from('window.Chart=class{constructor(){this.destroy=()=>{}}};'));
  if(url.includes('supabase.js'))return Promise.resolve(Buffer.from('window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),signOut:async()=>({error:null})}})};'));
  if(url.startsWith('https://soonre.test/'))return Promise.resolve(fs.readFileSync(path.join(root,new URL(url).pathname)));
  return Promise.resolve(Buffer.from(''));
 }
}
(async()=>{
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(fs.readFileSync(root+'/index.html','utf8'),{
  url:'https://soonre.test/index.html',runScripts:'dangerously',resources:new Loader(),
  pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){w.structuredClone=structuredClone;w.confirm=()=>true;}
 });
 await new Promise(resolve=>dom.window.addEventListener('load',resolve));
 await new Promise(resolve=>setTimeout(resolve,250));
 const w=dom.window;
 const html=w.docHTML({
  id:'xss-test',numero:'DEVIS-TEST',date:'2026-12-11',type:'autres',
  lignes:[],totalHT:0,tva:0,total:0,notes:'Texte normal\n<img src=x onerror="window.pwned=1"><script>window.pwned=2</script>'
 },'devis',null,false);
 const parsed=new w.DOMParser().parseFromString(html,'text/html');
 assert.equal(parsed.querySelector('img'),null,'Document notes must not create executable image elements');
 assert.equal(parsed.querySelector('script'),null,'Document notes must not create script elements');
 assert.equal(parsed.querySelector('[onerror]'),null,'Document notes must not create event handlers');
 assert(parsed.body.textContent.includes('<img src=x onerror='),'Malicious markup must remain visible as text, not HTML');
 assert(parsed.querySelector('br'),'Newlines in notes should remain line breaks');
 assert.deepEqual(errors,[],'No runtime errors during document XSS regression test');
 console.log('PASS commercial document notes are escaped before HTML rendering');
 dom.window.close();
})().catch(error=>{console.error(error);process.exit(1);});
