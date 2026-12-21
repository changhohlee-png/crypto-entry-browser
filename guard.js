const KEY='entry.guard.3', prefs='soxl.inputs.3';
const frozen=()=> $('workspace').hidden;
let state,failed=false;
function persist(){
 try{localStorage.setItem(KEY,JSON.stringify(state))}
 catch{failClosed()}
}
function failClosed(){
 failed=true;$('workspace').hidden=$('journal').hidden=$('settle').hidden=true;
 $('guard').classList.add('block');$('phase').textContent='저장 불가 · 분석 잠금';
 $('lockInfo').textContent='브라우저의 로컬 저장소 허용 여부를 확인하고 같은 주소에서 다시 여세요.';
}
const schedules={flex:[0,5,15,30,60,120],balanced:[5,15,30,60,120,240],strict:[15,30,60,120,240,720]};
const day=t=>Math.floor((t+32400000)/86400000);
function daily(){
 const today=day(Date.now()),rows=state.log.filter(r=>day(r.time)===today&&F(r.pnl));
 const net=+rows.reduce((n,r)=>n+r.pnl,0).toFixed(8);
 return {today,net,count:rows.length,left:Math.max(0,Math.min(7,7+net))}
}
let lastDay,draft;
function refreshGuard(){
 if(failed)return;
 try{
 const now=Date.now(),raw=localStorage.getItem(KEY);
 state=raw===null?{loss:0,until:0,active:false,log:[]}:JSON.parse(raw);
 if(!Number.isInteger(state.loss)||state.loss<0||!F(state.until)||!Array.isArray(state.log)||typeof state.active!=='boolean')throw Error();
 if(!state.profile){state.profile='balanced';state.reason='이전 잠금';state.legacy=!!state.until;persist()}
 if(!Object.hasOwn(schedules,state.profile))throw Error();
 if(state.until && now>=state.until){state.until=0;if(state.legacy)state.loss=0;state.legacy=false;persist()}
 const d=daily();lastDay=d.today;
 if(d.left===0||d.count>=5){
  const end=(d.today+1)*86400000-32400000;
  if(end>state.until){state.until=end;state.reason='일일 한도';persist()}
 }
 if(failed)return;
 const locked=state.until>now,blocked=locked||state.active;
 if(blocked&&!frozen()){$('auto').checked=false;clearOutputs();$('price').value=$('stopPx').value=$('held').value='';$('held').value='0';$('snapshot').textContent=''}
 $('workspace').hidden=blocked;
 $('guard').classList.toggle('block',blocked);
 $('phase').textContent=locked?'신규 진입 잠금 · '+state.reason:state.active?'거래 중 · 결과 대기':'진입 분석 가능';
 $('streak').innerHTML='연속 손실 '+state.loss+Array.from({length:6},(_,i)=>'<i class="'+(i<state.loss?'lost':'')+'"></i>').join('');
 const sec=Math.ceil((state.until-now)/1000),schedule=schedules[state.profile];
 const next=schedule[Math.min(state.loss,5)];
 $('summaryLine').innerHTML='<span>오늘 '+d.count+' / 5회</span><span>순손익 '+fmt(d.net)+' USDT</span><span>남은 손실 한도 '+fmt(d.left)+' USDT</span>';
 $('lockInfo').textContent=locked?'해제 '+KST(state.until)+' · '+[Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,'0')).join(':')+' 남음 · Binance에서 포지션과 보호 주문을 확인하세요.':state.active?'Binance에서 손절과 청산을 관리하세요. 전량 청산 후 결과를 입력하세요.':'다음 손실 시 '+next+'분 휴식 · 거래 시작 시 종료 기록 전까지 신호를 숨깁니다.';
 $('profile').value=state.profile;$('profile').disabled=blocked||state.loss>0;
 $('steps').innerHTML=schedule.map((x,i)=>'<div class="'+(i===Math.min(5,state.loss)?'next':'')+'">'+(i+1)+(i===5?'+':'')+'패<b>'+x+'분</b></div>').join('');
 $('manage').hidden=!(state.active&&state.plan);
 if(state.active&&state.plan){
  const v=state.plan;
  $('planTitle').textContent='SOXL '+(v.side===1?'LONG':'SHORT')+' · 기준가 '+fmt(v.p)+' · 계획 상한 '+fmt(v.q)+' SOXL';
  $('stopNow').textContent='초기 손절 '+fmt(v.t)+' → 현재 참고 손절 '+fmt(v.trail)+' USDT';
 }
 $('journal').hidden=locked;$('begin').hidden=$('pause').hidden=state.active;
 if(locked)$('settle').hidden=true;
 $('recent').innerHTML=state.log.slice(-10).reverse().map(r=>'<div>'+KST(r.time)+'　'+(r.pnl===null?'직접 잠금':esc(r.pnl)+' USDT')+(r.liq?' · 강제 청산':'')+'</div>').join('')||'기록 없음';
 if(!blocked)sizeDesk()
 }catch{failClosed()}
}
function commit(change){
 refreshGuard();if(failed||state.until)return;
 change();persist();refreshGuard()
}
$('profile').onchange=()=>{const val=$('profile').value;commit(()=>{if(!state.active&&!state.loss&&Object.hasOwn(schedules,val))state.profile=val})};
$('begin').onclick=()=>commit(()=>{if(state.active)return;
 state.plan=mode()==='live'&&draft&&symbol()==='SOXLUSDT'&&market()==='Perp'?{...draft,trail:draft.t}:null;
 $('lastClose').value=$('lastAtr').value=$('trailMsg').textContent='';
 state.active=true;$('settle').hidden=true});
$('record').onclick=()=>{$('settle').hidden=false;$('outcome').focus()};
$('cancel').onclick=()=>{$('settle').hidden=true};
$('outcome').onchange=()=>{$('amount').disabled=$('outcome').value==='0'};
$('tighten').onclick=()=>commit(()=>{
 const v=state.plan,c=Number($('lastClose').value),a=Number($('lastAtr').value);
 if(!state.active||!v)return;
 const msg=$('trailMsg');
 if(![a,c].every(F)||a<=0||c<=0){msg.textContent='종가와 ATR을 확인하세요.';return}
 if(v.side*(c-v.trail)<=0){msg.textContent='손절선 도달 또는 이탈 · Binance에서 체결 상태를 확인하세요.';return}
 const next=(v.side===1?Math.floor:Math.ceil)((c-v.side*3*a)*100)/100;
 if(v.side*(next-v.trail)>0){v.trail=next;msg.textContent='참고 손절 갱신 '+KST(Date.now())}
 else msg.textContent='기존 손절 유지';
});
function logResult(pnl,liq=false){
 const now=Date.now();
 state.log.push({time:now,pnl,liq});state.log=state.log.slice(-100);
 if(pnl<0)state.loss++;else if(pnl>0)state.loss=0;
 const d=daily();
 let minutes=pnl<0?schedules[state.profile][Math.min(5,state.loss-1)]:0;
 state.reason=state.loss+'연패';
 if(pnl===null||liq||!d.left){minutes=1440;state.reason=liq?'강제 청산':pnl===null?'직접 잠금':'일일 손실 한도'}
 state.until=minutes?now+minutes*60000:0;
 state.plan=null;state.active=false;$('settle').reset();$('amount').disabled=false;$('settle').hidden=true;
}
$('settle').onsubmit=e=>{
 e.preventDefault();const sign=$('outcome').value,pnl=sign==='0'?0:(sign==='liq'?-1:Number(sign))*Number($('amount').value);
 if(!sign||!F(pnl)||(sign!=='0'&&!pnl))return;
 if(confirm('순손익 '+pnl+' USDT를 기록할까요? 기록 후 취소할 수 없습니다.'))commit(()=>logResult(pnl,sign==='liq'))
};
$('pause').onclick=()=>{if(confirm('24시간 잠금 · 조기 해제할 수 없습니다.'))commit(()=>logResult(null))};
window.addEventListener('storage',e=>{if(e.key===KEY||!e.key){$('settle').hidden=true;refreshGuard()}});
window.addEventListener('pageshow',refreshGuard);
setInterval(()=>{if(state?.until||lastDay!==day(Date.now()))refreshGuard()},1000);
const fields=['dir','price','stopPx','cap','held','wallet','openFee','exitFee','slippage','exposure'];
const remember=['cap','wallet','openFee','exitFee','slippage','exposure'];
function sizeDesk(){
 draft=null;
 const [side,p,t,requested,h,w,a,b,s,n]=fields.map(k=>$(k).value===''?NaN:Number($(k).value));
 const r=Math.min(requested,daily().left);$('units').textContent='— SOXL';$('room').textContent=$('breakdown').textContent='';
 $('hint').textContent='진입가와 손절가를 입력하세요.';
 if(!F(p)||!F(t))return;
 if(!fields.every(k=>$(k).value!==''&&F(Number($(k).value)))||Math.min(p,t,r,w,n)<=0||Math.min(h,a,b,s)<0||requested>=w||a>=10000||b>=10000||[p,t,h].some(v=>Math.abs(v*100-Math.round(v*100))>1e-7)){
 $('hint').textContent='입력값을 확인하세요. 가격·보유량은 소수 둘째 자리까지, 손실 한도는 총 자금 미만입니다.';return}
 const dist=side*(p-t);
 if(dist<=0){$('hint').textContent=side===1?'LONG 손절가는 진입가보다 낮아야 합니다.':'SHORT 손절가는 진입가보다 높아야 합니다.';return}
 const fee=(p*a+t*b)/10000,unit=dist+fee+s,ceiling=Math.min(n,w/2);
 let q=Math.floor(Math.min(r/unit,ceiling/p)*100+1e-9)/100;
 if(q*p<5)q=0;
 if(q>0)draft={side,p,t,q};
 const diff=Math.round((q-h)*100)/100;
 $('units').textContent=fmt(q)+' SOXL';
 $('room').style.color=diff<0?'var(--red)':'var(--text)';
 $('room').textContent=diff<0?'한도 초과 '+fmt(-diff)+' SOXL':q===0?'진입 보류':diff*p<5?'추가 주문 여유 없음':'추가 여유 (모의) '+fmt(diff)+' SOXL';
 const rows=[['상한 기준 예상 손실',q*unit],['왕복 수수료',q*fee],['명목 노출',q*p],['현재 보유분 예상 손실',h*unit]];
 $('breakdown').innerHTML=rows.map(([label,v])=>'<div>'+label+'<b>'+fmt(v,4)+' USDT</b></div>').join('');
 $('hint').textContent=(q===0?'최소 주문 금액 5 USDT 미달':r/unit<=ceiling/p?'손실 한도 적용':'명목 한도 적용')+' · 0.01 SOXL 단위 내림. 급변 시 실제 손실은 더 클 수 있습니다.';
}
for(const k of fields)$(k).oninput=()=>{
 if(['price','stopPx','dir'].includes(k))$('snapshot').textContent='수동 입력';
 if(remember.includes(k))try{localStorage.setItem(prefs,JSON.stringify(Object.fromEntries(remember.map(j=>[j,$(j).value]))))}catch{failClosed()}
 sizeDesk()
};
$('pull').onclick=()=>{
 if(frozen())return;
 const z=analysis?.x.at(-1),side=Number($('dir').value);
 const plan=z&&(side===1?z.long:z.short).length&&gate(z,dataset,quote)==='후보 확인'&&dataset?.symbol==='SOXLUSDT'&&market()==='Perp'&&symbol()==='SOXLUSDT'&&dataset.source==='live'&&Math.abs(Date.now()-z.t)<360000&&!busy&&E.plan(z,side,cfg);
 if(!plan){$('price').value=$('stopPx').value='';$('snapshot').textContent='방향이 일치하는 최신 SOXLUSDT 선물 후보가 없습니다. 조회 후 방향과 호가를 확인하세요.';sizeDesk();return}
 $('price').value=plan.entry.toFixed(2);
 $('stopPx').value=((side===1?Math.floor:Math.ceil)(plan.stop*100)/100).toFixed(2);
 $('snapshot').textContent='확정봉 '+KST(z.t)+' · 고정값입니다. 자동 갱신되지 않습니다.';sizeDesk()
};
try{const saved=JSON.parse(localStorage.getItem(prefs)||'{}');for(const k of remember)if(typeof saved[k]==='string')$(k).value=saved[k]}catch{failClosed()}
refreshGuard();
