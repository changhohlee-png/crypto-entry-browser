const vm=require('vm'),assert=require('assert'),html=require('fs').readFileSync('index.html','utf8')
let now=Date.now(),db=new Map(),localStorage={getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)}
function tab(){
 const el={},events={}
 for(const m of html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)){
  assert(!el[m[1]],m[1])
  el[m[1]]={value:m[0].match(/value="(.*?)"/)?.[1]||'',hidden:m[0].includes(' hidden'),classList:{toggle(){},add(){},remove(){}},style:{},clientWidth:0,addEventListener(){},focus(){},reset(){},querySelector(){return {}}}
 }
 Object.assign(el.dir,{value:'1'});el.market.value='Perp';el.source.value='live'
 const ctx=vm.createContext({console,document:{getElementById:id=>el[id],querySelectorAll:()=>[]},window:{addEventListener:(k,v)=>events[k]=v},localStorage,confirm:()=>true,Date:class extends Date{static now(){return now}},ResizeObserver:class{observe(){}},setInterval(){},requestAnimationFrame(){}})
 for(const m of html.matchAll(/<script>([^]*?)<\/script>/g))vm.runInContext(m[1],ctx)
 el.sync=()=>events.storage({key:'entry.guard.3'})
 return el
}
let p=tab(),t=tab()
assert(!p.workspace.hidden)
p.price.value='45';p.stopPx.value='44.80';p.price.oninput()
assert.equal(p.units.textContent,'6.83 SOXL')
p.held.value='50';p.held.oninput();assert(p.room.textContent.includes('43.17'))
p.dir.value='-1';p.dir.oninput();assert(p.units.textContent.includes('—'))
p.stopPx.value='45.20';p.stopPx.oninput();assert.equal(p.units.textContent,'6.83 SOXL')
p.cap.value='0.001';p.cap.oninput();assert.equal(p.units.textContent,'0.00 SOXL')
p.begin.onclick();p=tab();assert(p.workspace.hidden)
function log(n){p.outcome.value=String(n);p.amount.value='0.2';p.settle.onsubmit({preventDefault(){}})}
log(-1);assert(p.profile.disabled);t.sync();assert(t.workspace.hidden)
now+=300001;p.sync();assert(!p.workspace.hidden)
log(0);assert(p.profile.disabled);log(1);assert(!p.profile.disabled)
p.profile.value='strict';p.profile.onchange();log(-1);assert(p.workspace.hidden)
now+=900001;p.sync();assert(!p.workspace.hidden)
db.set('entry.guard.3',JSON.stringify({loss:3,limit:3,hours:24,active:false,log:[],until:now+50000}))
p=tab();assert(p.workspace.hidden);now+=50001;p.sync();assert(!p.workspace.hidden)
p.pause.onclick();assert(p.workspace.hidden)
localStorage.getItem=()=>{throw Error()};assert(tab().workspace.hidden)
console.log('PASS sizing, streak, migration, storage, fail-closed')
