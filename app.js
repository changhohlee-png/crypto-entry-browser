(()=>{
'use strict';
const E=Engine,$=id=>document.getElementById(id),F=Number.isFinite,fmt=(v,n=2)=>F(v)?v.toLocaleString('en-US',{maximumFractionDigits:n,minimumFractionDigits:n}):'—';
const KST=t=>F(t)?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(t))+' KST':'—';
const esc=v=>String(v??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const BASE={Perp:'https://fapi.binance.com',Spot:'https://data-api.binance.vision'},PREFIX={Perp:'/fapi/v1',Spot:'/api/v3'};
let cfg={...E.defaults},analysis=null,quote=null,ctx={},dataset=null,scanRows=[],btRows=[],btTrades=[],busy=false,tab='detail',tf='5m',autoTimer=null,universeCache={};
const mode=()=>$('source').value,market=()=>$('market').value,symbol=()=>$('symbol').value.trim().toUpperCase();
function notice(id,msg,type=''){const el=$(id);el.className='notice'+(type?' '+type:'');el.textContent=msg}
function status(msg,type=''){const el=$('status');el.className='status'+(type?' '+type:'');el.textContent=msg}
function metric(title,val,cls=''){return '<div class="metric"><small>'+esc(title)+'</small><strong class="'+esc(cls)+'">'+esc(val)+'</strong></div>'}
function setBusy(v){busy=v;for(const id of ['connect','diagnose','scanBtn','btBtn','market','source','symbol','file','applyCfg','resetCfg'])$(id).disabled=v}
const critical=e=>String(e.message).match(/HTTP (403|451|418|429)/);
async function api(m,path,params={}){
 const u=new URL(BASE[m]+path);for(const [k,v] of Object.entries(params))u.searchParams.set(k,String(v));
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),15000);
 try{
  const r=await fetch(u,{method:'GET',mode:'cors',credentials:'omit',cache:'no-store',signal:ctrl.signal});
  if(!r.ok){if([403,451].includes(r.status))throw Error('HTTP '+r.status+': Binance 접근 제한. 프록시로 우회하지 않습니다.');if([418,429].includes(r.status))throw Error('HTTP '+r.status+': 요청 제한. 잠시 후 다시 시도하세요.');throw Error('HTTP '+r.status)}
  const data=await r.json();if(data&&typeof data.code==='number'&&data.code<0)throw Error('Binance '+data.code+' '+data.msg);return data;
 }catch(e){if(e.name==='AbortError')throw Error('요청 시간 초과. 네트워크를 확인하세요.');if(e instanceof TypeError)throw Error('직접 API 요청 실패: 네트워크·CORS·지역 제한 가능. API 진단을 실행하세요.');throw e}
 finally{clearTimeout(timer)}
}
async function serverClock(m){const t=Number((await api(m,PREFIX[m]+'/time')).serverTime);if(!F(t))throw Error('서버 시간 응답 오류');return Math.floor(t/E.M5)*E.M5}
async function getUniverse(m){
 if(universeCache[m]&&Date.now()-universeCache[m].time<120000)return universeCache[m].rows;
 const info=await api(m,PREFIX[m]+'/exchangeInfo'),ticks=await api(m,PREFIX[m]+'/ticker/24hr');
 const allowed=new Set(info.symbols.filter(s=>s.status==='TRADING'&&s.quoteAsset==='USDT'&&(m==='Perp'?s.contractType==='PERPETUAL'&&s.marginAsset==='USDT':s.isSpotTradingAllowed!==false)).map(s=>s.symbol));
 const rows=ticks.filter(t=>allowed.has(t.symbol)).map(t=>({symbol:t.symbol,volume:Number(t.quoteVolume),last:Number(t.lastPrice)})).filter(t=>F(t.volume)&&t.volume>=0&&F(t.last)&&t.last>0).sort((a,b)=>b.volume-a.volume);
 if(!rows.length)throw Error('거래 가능 USDT 종목이 없습니다.');
 universeCache[m]={time:Date.now(),rows};
 $('symbols').replaceChildren(...rows.map(r=>{const e=document.createElement('option');e.value=r.symbol;return e}));
 return rows;
}
async function candles(m,s,cutoff,count=960){
 let end=cutoff-1,raw=[];
 while(raw.length<count){
  const limit=Math.min(1000,count-raw.length),part=await api(m,PREFIX[m]+'/klines',{symbol:s,interval:'5m',limit,endTime:end});
  if(!Array.isArray(part)||!part.length)break;
  raw=part.concat(raw);const prev=Number(part[0][0])-1;if(prev>=end||part.length<limit)break;end=prev;
  if(raw.length<count)await new Promise(r=>setTimeout(r,180));
 }
 const rows=E.parseKlines(raw,cutoff);if(!rows.length)throw Error('확정 5분봉 없음');return rows;
}
async function getBook(m,s){
 const r=await api(m,PREFIX[m]+'/ticker/bookTicker',{symbol:s}),bid=Number(r.bidPrice),ask=Number(r.askPrice);
 if(!F(bid)||!F(ask)||bid<=0||ask<bid)throw Error('유효한 호가 없음');
 const mid=(ask+bid)/2;return {bid,ask,mid,spread:10000*(ask-bid)/mid};
}
async function getContext(s){
 const out={},errors=[];
 try{const p=await api('Perp','/fapi/v1/premiumIndex',{symbol:s});out.mark=Number(p.markPrice);out.funding=100*Number(p.lastFundingRate);out.next=Number(p.nextFundingTime)}
 catch(e){errors.push('Mark/Funding: '+e.message);if(critical(e))return {out,errors}}
 try{const p=await api('Perp','/fapi/v1/openInterest',{symbol:s});out.oi=Number(p.openInterest);
 const h=await api('Perp','/futures/data/openInterestHist',{symbol:s,period:'5m',limit:13});
 if(Array.isArray(h)&&h.length>=7){const a=h.slice().sort((a,b)=>Number(a.timestamp)-Number(b.timestamp)),z=a.at(-1),p=a.at(-7);if(Number(z.timestamp)-Number(p.timestamp)===1800000&&Number(p.sumOpenInterest)>0){out.oi30=100*(Number(z.sumOpenInterest)/Number(p.sumOpenInterest)-1);out.oiTime=Number(z.timestamp)}}
 }catch(e){errors.push('OI: '+e.message)}
 return {out,errors}
}
function parseCSV(text){
 const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/).filter(l=>l.trim());
 if(lines.length>100001)throw Error('CSV 최대 100,000행');
 const split=l=>l.split(',').map(x=>x.trim().replace(/^"|"$/g,''));
 const head=split(lines[0]),lower=head.map(x=>x.toLowerCase()),ix=k=>lower.indexOf(k.toLowerCase());
 let rows=[];
 if(ix('End')>=0){
  if(['Open','High','Low','Close','Volume'].some(k=>ix(k)<0))throw Error('CSV 필수 열: End, Open, High, Low, Close, Volume');
  rows=lines.slice(1).map(l=>{const a=split(l);return {t:Date.parse(a[ix('End')]),o:a[ix('Open')],h:a[ix('High')],l:a[ix('Low')],c:a[ix('Close')],v:a[ix('Volume')],q:a[ix('QuoteVolume')],b:a[ix('TakerBuyQuote')]}})
 }else{
  // Official Binance archive: 12 cells, opening/closing timestamp. Convert microseconds if applicable.
  const start=isNaN(Number(head[0]))?1:0;
  rows=lines.slice(start).map(l=>{const a=split(l);if(a.length<11)return null;const raw=Number(a[6]);const t=raw>1e14?Math.floor(raw/1000)+1:raw+1;return {t,o:a[1],h:a[2],l:a[3],c:a[4],v:a[5],q:a[7],b:a[10]}}).filter(Boolean);
 }
 const d=E.regularize(rows,Date.now());if(!d.length)throw Error('유효한 5분봉 없음. End UTC 종료 시각을 확인하세요.');return d
}
async function loadData(count=960){
 const s=mode(),m=market();
 if(s==='demo'){const rows=E.demo();return {rows,cutoff:rows.at(-1).t,symbol:'SYNTHETIC',source:s,market:m}}
 if(s==='csv'){const file=$('file').files[0];if(!file)throw Error('CSV 파일을 선택하세요.');const rows=parseCSV(await file.text());return {rows,cutoff:rows.at(-1).t,symbol:'CSV',source:s,market:m}}
 const sym=symbol();if(!/^[A-Z0-9]{3,30}$/.test(sym)||!sym.endsWith('USDT'))throw Error('USDT 종목 코드를 입력하세요 (예: BTCUSDT).');
 const cutoff=await serverClock(m),rows=await candles(m,sym,cutoff,count);
 return {rows,cutoff,symbol:sym,market:m,source:s}
}
function gate(z,d,book){
 if(d.source!=='live')return '과거/가상 데이터';
 if(z.t!==d.cutoff||!F(z.c))return '데이터 지연·누락';
 if(!book)return '호가 미확인';
 if(book.spread>cfg.spread)return '스프레드 초과';
 if(!F(z.atr)||Math.abs(book.mid-z.c)>cfg.maxExtension*z.atr)return '현재 호가 이격';
 return '후보 확인';
}
function setTab(next){tab=next;for(const b of document.querySelectorAll('[data-tab]'))b.classList.toggle('active',b.dataset.tab===next);for(const id of ['detail','scan','backtest','help'])$(id).classList.toggle('hidden',id!==next);if(next==='detail')requestAnimationFrame(drawChart)}
function clearOutputs(){
 analysis=null;dataset=null;quote=null;ctx={};scanRows=[];btRows=[];btTrades=[];
 $('assetTitle').textContent=mode()==='live'?symbol():'가상 / 과거 데이터';
 $('timeLabel').textContent='기준 시각 없음';$('dataLabel').textContent='시장 분석';
 $('metrics').innerHTML=metric('5분 확정 종가','—')+metric('15분 추세','—')+metric('거래량 배수','—')+metric('Taker 매수 비중','—');
 $('context').innerHTML=metric('ATR(5m)','—')+metric('RSI(14)','—')+metric('최근 12봉 CVD 변화','—')+metric('스프레드','—');
 $('contextNote').textContent='';notice('signals','연결 확인 · 조회 버튼으로 다시 분석하세요.');notice('risk','가격 데이터가 필요합니다.');
 $('scanMetrics').innerHTML='';$('scanTable').innerHTML='<div class="empty">스캔을 실행하세요.</div>';$('scanStatus').textContent='';
 $('btTable').innerHTML='<div class="empty">백테스트를 실행하세요.</div>';$('btStatus').textContent='신호 다음 봉 시가 진입, 구조 손절 및 목표 R.';$('tradesWrap').classList.add('hidden');
 drawChart()
}
function updateSource(){
 $('filewrap').classList.toggle('hidden',mode()!=='csv');$('auto').disabled=mode()!=='live';if(mode()!=='live')$('auto').checked=false;
 $('symbol').disabled=mode()!=='live';$('side').querySelector('option[value="-1"]').disabled=market()==='Spot';if(market()==='Spot')$('side').value='1';
 clearOutputs();status('연결 확인 전');notice('connection',mode()==='live'?'브라우저에서 직접 Binance에 연결합니다. 연결 확인 · 조회 버튼을 누르세요.':mode()==='demo'?'가상 데이터입니다. 실제 시장 가격이나 투자 신호가 아닙니다.':'CSV를 선택한 뒤 조회하세요. 현재 시세가 아닌 과거 데이터입니다.');$('diag').textContent='';
}
async function diagnose(){
 if(frozen()||busy)return;setBusy(true);$('diag').textContent='API 주소 확인 중…';
 const m=market();const lines=[];
 try{
  const cutoff=await serverClock(m);lines.push('서버 시간: 정상 ('+KST(cutoff)+')');
  const sample=await candles(m,'BTCUSDT',cutoff,10);lines.push('BTCUSDT 확정봉: '+sample.filter(r=>F(r.c)).length+'개');
  const b=await getBook(m,'BTCUSDT');lines.push('호가: 정상 (Spread '+fmt(b.spread,2)+' bps)');
  $('diag').textContent=lines.join(' · ');status('직접 API 연결 정상','good');notice('connection','이 브라우저에서 공식 Binance API 직접 연결에 성공했습니다.','ok');
 }catch(e){$('auto').checked=false;$('diag').textContent=lines.join(' · ')+(lines.length?' · ':'')+e.message;status('연결 불가','bad');notice('connection',e.message+' 접근 권한이 있는 네트워크 또는 CSV 모드만 사용하세요.','error')}
 finally{setBusy(false);$('symbol').disabled=mode()!=='live'}
}
async function detail(){
 if(frozen()||busy)return;setBusy(true);status('조회 중');notice('connection','데이터 조회 및 확정봉 분석 중…');quote=null;ctx={};
 try{
  const d=await loadData();dataset=d;analysis=E.signals(d.rows,cfg);
  if(d.source==='live'){
   try{quote=await getBook(d.market,d.symbol)}catch(e){ctx.errors=[e.message];if(critical(e)){$('auto').checked=false;renderDetail();status('호가 확인 제한','bad');notice('connection',e.message,'error');return}}
   if(d.market==='Perp'){const c=await getContext(d.symbol);ctx={...c.out,errors:[...(ctx.errors||[]),...c.errors]};if(c.errors.some(x=>/HTTP (403|451|418|429)/.test(x)))$('auto').checked=false}
  }
  status(d.source==='live'?'직접 API 연결 정상':d.source==='demo'?'가상 데이터':'과거 CSV',d.source==='live'?'good':'');
  notice('connection',d.source==='live'?'Binance 공개 API 직접 연결 성공 · '+KST(Date.now())+' 조회':d.source==='demo'?'가상 데이터 — 실제 시장에 사용하지 마세요.':'과거 CSV 분석 — 실시간 데이터가 아닙니다.',d.source==='live'?'ok':'warn');
  renderDetail();
 }catch(e){$('auto').checked=false;analysis=null;dataset=null;drawChart();notice('connection',e.message,'error');status('조회 실패','bad');notice('signals','현재 데이터가 확인되지 않았습니다.','error');notice('risk','위험 계산 보류','warn');$('metrics').innerHTML=metric('5분 확정 종가','—')+metric('15분 추세','—')+metric('거래량 배수','—')+metric('Taker 매수 비중','—');$('context').innerHTML=metric('ATR(5m)','—')+metric('RSI(14)','—')+metric('최근 12봉 CVD 변화','—')+metric('스프레드','—');$('contextNote').textContent='';$('timeLabel').textContent='확인 불가';$('dataLabel').textContent='데이터 없음'}
 finally{setBusy(false);$('symbol').disabled=mode()!=='live'}
}
function renderDetail(){
 legacyVisible();
 legacyVisible();
 if(!analysis||!dataset)return;
 const z=analysis.x.at(-1),long=z.long,short=dataset.market==='Perp'?z.short:[],g=gate(z,dataset,quote);
 $('assetTitle').textContent=dataset.symbol;$('dataLabel').textContent=dataset.source==='live'?'LIVE MARKET · 확정봉':dataset.source==='demo'?'가상 데이터':'과거 CSV';
 $('timeLabel').textContent='봉 종료 '+KST(z.t);
 $('metrics').innerHTML=metric('5분 확정 종가',fmt(z.c,5))+metric('15분 방향',z.trend===1?'LONG':z.trend===-1?'SHORT':'중립',z.trend===1?'up':z.trend===-1?'down':'')+metric('거래량 배수',fmt(z.volRatio,2)+'×')+metric('Taker 매수 비중',fmt(z.taker*100,1)+'%');
 const arr=[...long.map(k=>'LONG · '+E.names[k]),...short.map(k=>'SHORT · '+E.names[k])];
 if(dataset.source==='live'&&g!=='후보 확인')notice('signals',g+' — 현재 진입 후보 확인 보류. '+(arr.length?'확정봉 연구 셋업: '+arr.join(' / '):''),'warn');
 else if(arr.length)notice('signals',(dataset.source==='live'?'확정봉 셋업 후보: ':'참고 셋업: ')+arr.join(' / '),'ok');
 else notice('signals','현재 완성된 셋업 없음'+(z.watchLong||(dataset.market==='Perp'&&z.watchShort)?' · 박스 돌파 임박':''),'');
 let data=metric('ATR(5m)',fmt(z.atr,5))+metric('RSI(14)',fmt(z.rsi,1))+metric('최근 12봉 CVD 변화',fmt(z.delta12,0))+metric('현재 스프레드',quote?fmt(quote.spread,2)+' bps':'—');
 if(dataset.market==='Perp')data+=metric('Mark Price',fmt(ctx.mark,5))+metric('Funding Rate',fmt(ctx.funding,4)+'%')+metric('Open Interest',fmt(ctx.oi,2))+metric('OI 30분 변화',fmt(ctx.oi30,2)+'%');
 $('context').innerHTML=data;
 $('contextNote').textContent=(dataset.market==='Perp'?'다음 펀딩: '+KST(ctx.next)+' · OI 표본: '+KST(ctx.oiTime)+'. ':'')+(ctx.errors||[]).join(' / ');
 renderRisk();drawChart();
}
function renderRisk(){
 if(!analysis||!dataset)return;
 const z=analysis.x.at(-1),side=Number($('side').value),p=E.plan(z,side,cfg);
 if(!p){notice('risk','구조적 손절 거리 또는 ATR 조건 미충족 — 수량 계산 보류.','warn');return}
 const r=E.quoteRisk(p.entry,p.stop,p.target,side,cfg),budget=Number($('budget').value),equity=Number($('equity').value);
 let html=metric('기준 종가',fmt(p.entry,5))+metric('참고 손절',fmt(p.stop,5))+metric('비용 전 목표',fmt(p.target,5))+metric('비용 반영 손익비',r.loss>0?fmt(r.reward/r.loss,2)+' R':'—');
 if(budget>0&&r.loss>0&&F(budget)&&!(equity>0&&budget>=equity)){let qty=budget/r.loss;if(dataset.market==='Spot'){if(!(equity>0)){qty=NaN}else qty=Math.min(qty,equity/(r.entry*(1+cfg.fee/10000)))}
  html+=metric('이론상 수량 상한',fmt(qty,6))+metric('명목 노출 (USDT)',fmt(qty*r.entry,2))+metric('명목액/총 자금',equity>0?fmt(qty*r.entry/equity,2)+'x':'—')}
 $('risk').className='notice';$('risk').innerHTML='<div class="grid">'+html+'</div><div class="small">손절 거리 '+fmt(p.distancePct,3)+'% · '+fmt(p.distanceATR,2)+' ATR. '+(budget>=equity&&equity>0&&budget>0?'입력 손실 한도가 총자금 이상입니다. 재검토하세요.':'')+(dataset.market==='Spot'&&budget>0&&!(equity>0)?'현물 수량 계산에는 사용 가능 총자금도 입력하세요.':'')+'</div>';
}
function drawChart(){
 const canvas=$('chart'),W=canvas.clientWidth,H=canvas.clientHeight;if(W<20||H<20)return;
 const ratio=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(W*ratio);canvas.height=Math.round(H*ratio);const c=canvas.getContext('2d');c.scale(ratio,ratio);c.fillStyle='#0a1320';c.fillRect(0,0,W,H);c.font='11px system-ui';c.fillStyle='#94a6bf';
 if(!analysis){c.textAlign='center';c.fillText('확정봉 데이터를 불러오세요',W/2,H/2);return}
 const p=(tf==='5m'?analysis.x:analysis.t).slice(-150),valid=p.filter(r=>F(r.c));if(!valid.length)return;
 const left=9,right=W<500?65:82,top=15,bottom=25,plotW=W-left-right,priceH=(H-bottom)*.65,volY=priceH+17,volH=(H-bottom)*.13,cvdY=volY+volH+12,cvdH=H-bottom-cvdY;
 let lo=Math.min(...valid.map(v=>v.l)),hi=Math.max(...valid.map(v=>v.h));for(const r of valid){for(const k of ['e9','e21','e50',...(tf==='5m'?['pivotHigh','pivotLow']:['e3'])])if(F(r[k])){lo=Math.min(lo,r[k]);hi=Math.max(hi,r[k])}}
 const pad=(hi-lo||hi*.005)*.07;lo-=pad;hi+=pad;
 const xx=i=>left+(i+.5)*plotW/p.length,yy=v=>top+(hi-v)/(hi-lo)*(priceH-top);
 c.textAlign='left';c.lineWidth=1;
 for(let i=0;i<=5;i++){const y=top+(priceH-top)*i/5;c.strokeStyle='#213047';c.beginPath();c.moveTo(left,y);c.lineTo(W-right,y);c.stroke();c.fillStyle='#8fa3bb';c.fillText(fmt(hi-(hi-lo)*i/5,hi<1?5:2),W-right+5,y+4)}
 const bw=Math.max(1,Math.min(10,plotW/p.length*.66));
 for(let i=0;i<p.length;i++){const r=p[i];if(!F(r.c))continue;c.strokeStyle=c.fillStyle=r.c>=r.o?'#38d6a5':'#f16f81';c.beginPath();c.moveTo(xx(i),yy(r.h));c.lineTo(xx(i),yy(r.l));c.stroke();c.fillRect(xx(i)-bw/2,Math.min(yy(r.o),yy(r.c)),bw,Math.max(1,Math.abs(yy(r.o)-yy(r.c))));
  if((tf==='5m'&&(r.long?.length||(dataset.market==='Perp'&&r.short?.length)))||(tf==='15m'&&(r.cross===1||(dataset.market==='Perp'&&r.cross===-1)))){const l=tf==='15m'?r.cross===1:r.long.length>0,y=yy(l?r.l:r.h)+(l?7:-7);c.fillStyle=l?'#38d6a5':'#f16f81';c.beginPath();c.moveTo(xx(i),y+(l?-5:5));c.lineTo(xx(i)-4,y+(l?3:-3));c.lineTo(xx(i)+4,y+(l?3:-3));c.fill()}
 }
 function path(k,color,yfn,dash=[]){c.strokeStyle=color;c.lineWidth=1.4;c.setLineDash(dash);c.beginPath();let started=false;for(let i=0;i<p.length;i++){const v=p[i][k];if(!F(v)){started=false;continue}const x=xx(i),y=yfn(v);if(!started){c.moveTo(x,y);started=true}else c.lineTo(x,y)}c.stroke();c.setLineDash([])}
 path('e9','#f0ba65',yy);path('e21','#76b7ff',yy);path('e50','#b39afc',yy);if(tf==='15m')path('e3','#f6a4d0',yy);if(tf==='5m'){path('pivotHigh','#7e92a8',yy,[4,4]);path('pivotLow','#7e92a8',yy,[4,4])}
 const vmax=Math.max(1,...valid.map(r=>r.v));for(let i=0;i<p.length;i++){const r=p[i];if(!F(r.v))continue;const h=volH*r.v/vmax;c.fillStyle=r.c>=r.o?'#277b69':'#783c4d';c.fillRect(xx(i)-bw/2,volY+volH-h,bw,h)}
 const cv=p.map(r=>r.cvd).filter(F);if(cv.length){let min=Math.min(...cv),max=Math.max(...cv);if(max===min)max=min+1;path('cvd','#38bda8',v=>cvdY+(max-v)/(max-min)*cvdH)}
 c.fillStyle='#94a6bf';c.fillText('VOL',W-right+5,volY+9);c.fillText('CVD',W-right+5,cvdY+9);const step=Math.max(1,Math.floor(p.length/(W<500?3:6)));
 c.textAlign='center';for(let i=0;i<p.length;i+=step){let s=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(p[i].t));c.fillText(s,xx(i)+17,H-6)}
}
function table(id,headers,rows,symbolCol=null){
 if(!rows.length){$(id).innerHTML='<div class="empty">표시할 결과 없음</div>';return}
 $(id).innerHTML='<table><thead><tr>'+headers.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr'+(symbolCol!==null?' data-symbol="'+esc(r[symbolCol])+'"':'')+'>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 if(symbolCol!==null)$(id).querySelectorAll('[data-symbol]').forEach(el=>el.onclick=()=>{$('symbol').value=el.dataset.symbol;setTab('detail');detail()})
}
function download(name,headers,rows){
 const v=x=>'"'+String(x??'').replace(/"/g,'""')+'"';
 const blob=new Blob(['\ufeff'+[headers,...rows].map(r=>r.map(v).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),500)
}
function renderScan(){
 const list=$('onlyCandidates').checked?scanRows.filter(r=>r.long||r.short):scanRows;
 $('scanMetrics').innerHTML=metric('조회 종목',scanRows.length)+metric('셋업 후보',scanRows.filter(r=>r.long||r.short).length)+metric('호가 통과',scanRows.filter(r=>r.status==='후보 확인').length)+metric('지연/오류',scanRows.filter(r=>r.status!=='후보 확인'&&r.status!=='관망').length);
 table('scanTable',['종목','LONG','SHORT','15m 방향','임박','상태','가격','거래량 배수','손절(%)','스프레드 bps','봉 종료'],list.map(r=>[r.symbol,r.long||'',r.short||'',r.trend||'',r.watch||'',r.status,fmt(r.price,5),fmt(r.vol,2),fmt(r.stopPct,3),fmt(r.spread,2),KST(r.t)]),0)
}
async function scan(){
 if(frozen()||busy)return;if(mode()!=='live'){$('scanStatus').textContent='시장 스캔에는 Binance 공개 API 모드가 필요합니다.';return}
 setBusy(true);scanRows=[];renderScan();$('scanProgress').classList.remove('hidden');$('scanProgress').value=0;
 try{
  const m=market(),u=await getUniverse(m),manual=$('custom').value.toUpperCase().split(/[\s,]+/).filter(Boolean),allowed=new Set(u.map(r=>r.symbol));
  const list=manual.length?[...new Set(manual)].filter(s=>allowed.has(s)).slice(0,30):u.filter(r=>r.volume>=Math.max(0,Number($('turnover').value))*1e6).slice(0,Number($('scanCount').value)).map(r=>r.symbol);
  if(!list.length)throw Error('조건에 맞는 상장 종목 없음');const cutoff=await serverClock(m);
  for(let i=0;i<list.length;i++){if(frozen())break;
   const s=list[i];$('scanStatus').textContent=(i+1)+'/'+list.length+' · '+s;
   try{
    const rows=await candles(m,s,cutoff,600),z=E.signals(rows,cfg).x.at(-1),long=z.long,sh=m==='Perp'?z.short:[],candidate=long.length||sh.length;
    let book=null,err='';if(candidate)try{book=await getBook(m,s)}catch(e){err=e.message;if(critical(e))throw e}
    const g=candidate?gate(z,{source:'live',cutoff},book):z.t===cutoff?'관망':'데이터 지연';
    const p=candidate?E.plan(z,long.length?1:-1,cfg):null;
    scanRows.push({symbol:s,long:long.map(k=>E.names[k]).join(' / '),short:sh.map(k=>E.names[k]).join(' / '),trend:z.trend===1?'LONG':z.trend===-1?'SHORT':'중립',watch:z.watchLong?'LONG':z.watchShort&&m==='Perp'?'SHORT':'',status:err||g,price:z.c,vol:z.volRatio,stopPct:p?.distancePct,spread:book?.spread,t:z.t})
   }catch(e){scanRows.push({symbol:s,status:e.message});if(critical(e)){$('scanStatus').textContent=e.message+' · 스캔 중단';renderScan();return}}
   $('scanProgress').value=(i+1)/list.length;renderScan();
  }$('scanStatus').textContent='스캔 완료 · '+KST(Date.now())+' · 스냅샷';status('직접 API 연결 정상','good')
 }catch(e){$('scanStatus').textContent=e.message;status('스캔 실패','bad')}
 finally{setBusy(false);$('symbol').disabled=mode()!=='live';$('scanProgress').classList.add('hidden')}
}
async function runBT(){
 if(frozen()||busy)return;setBusy(true);$('btStatus').textContent='과거 확정봉 수집 및 전략 검증 중…';$('tradesWrap').classList.add('hidden');btRows=[];btTrades=[];$('btTable').innerHTML='<div class="empty">계산 중…</div>';
 try{
  const days=Number($('days').value),d=await loadData(days*288+180),res=E.signals(d.rows,cfg);
  const test=d.source==='live'?res.x.slice(180):res.x;
  if(!test.length)throw Error('검증에 사용할 데이터 부족');
  for(const key of E.keys)for(const side of (d.market==='Perp'?[1,-1]:[1])){
   const v=E.backtest(test,key,side,cfg);btRows.push({key,setup:E.names[key],side:side===1?'LONG':'SHORT',...v});btTrades.push(...v.trades)
  }
  $('btStatus').textContent=d.symbol+' · '+KST(test[0].t)+' ~ '+KST(test.at(-1).t)+(d.source==='demo'?' · 가상 데이터':d.source==='csv'?' · 과거 CSV':'');
  table('btTable',['전략','방향','거래','승률 %','평균 R','합계 R','R 낙폭','PF','거절','누락','미청산'],btRows.map(v=>[v.setup,v.side,v.n,fmt(v.win,1),fmt(v.avg,2),fmt(v.total,2),fmt(v.mdd,2),fmt(v.pf,2),v.rejected,v.missing,v.pending]));
  if(btTrades.length){$('tradesWrap').classList.remove('hidden');table('tradeTable',['전략','방향','신호','진입가','손절','목표','청산가','사유','R'],btTrades.slice(-200).map(t=>[t.setup,t.side,KST(t.signal),fmt(t.entry,5),fmt(t.stop,5),fmt(t.target,5),fmt(t.exit,5),t.reason,fmt(t.R,2)]))}
 }catch(e){$('btStatus').textContent=e.message;$('btTable').innerHTML='<div class="empty">검증 실패</div>'}finally{setBusy(false);$('symbol').disabled=mode()!=='live'}
}
const specs=[['box','박스 5분봉 개수',6,24,2],['contraction','수축 후반/전반 최대',.4,1,.05],['minVol','최소 거래량 배수',1,3,.1],['minTaker','방향 Taker 비중 (0~1)',.5,.7,.01],['impulse','15m 선행 변화 (ATR)',0,4,.25],['maxExtension','피벗/호가 이격 최대 ATR',.2,1.5,.05],['maxEma','EMA21 최대 이격 ATR',.5,4,.25],['minStop','최소 손절 ATR',.1,1,.05],['maxStop','최대 손절 ATR',1,4,.25],['maxPct','최대 손절 가격변동 %',.2,5,.1],['rr','목표 R',1,4,.25],['fee','편도 수수료 bps',0,100,.5],['slip','편도 슬리피지 bps',0,100,.5],['hold','최대 보유 5분봉',6,96,1],['spread','최대 스프레드 bps',1,30,1]];
function showCfg(){
 $('settings').innerHTML=specs.map(([k,l,min,max,step])=>'<div><label for="cfg_'+k+'">'+esc(l)+'</label><input type="number" id="cfg_'+k+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+cfg[k]+'"></div>').join('')+'<label class="checkbox"><input type="checkbox" id="cfg_flow" '+(cfg.useFlow?'checked':'')+'>Taker 방향 필터 사용</label>';
}
function applyCfg(){
 const next={...cfg};for(const [k,l,min,max] of specs){const el=$('cfg_'+k),n=Number(el.value);if(!el.value||!F(n)||n<min||n>max){$('cfgStatus').textContent=l+' 설정 범위를 확인하세요.';return}next[k]=n}
 if(!Number.isInteger(next.box)||next.box%2||!Number.isInteger(next.hold)||next.minStop>next.maxStop){$('cfgStatus').textContent='박스 기간은 짝수, 보유봉은 정수, 최소 손절은 최대 이하여야 합니다.';return}
 next.useFlow=$('cfg_flow').checked;cfg=next;$('cfgStatus').textContent='적용됨 · 다시 조회하면 새 조건으로 분석합니다.';clearOutputs();
}
$('connect').onclick=()=>{setTab('detail');detail()};$('diagnose').onclick=diagnose;
for(const b of document.querySelectorAll('[data-tab]'))b.onclick=()=>setTab(b.dataset.tab);
$('market').onchange=updateSource;$('source').onchange=updateSource;$('symbol').onchange=()=>{clearOutputs();$('assetTitle').textContent=symbol()};$('file').onchange=()=>clearOutputs();
$('tf5').onclick=()=>{tf='5m';$('tf5').classList.add('activeTf');$('tf15').classList.remove('activeTf');drawChart()};
$('tf15').onclick=()=>{tf='15m';$('tf15').classList.add('activeTf');$('tf5').classList.remove('activeTf');drawChart()};
$('scanBtn').onclick=scan;$('onlyCandidates').onchange=renderScan;$('btBtn').onclick=runBT;
for(const k of ['side','budget','equity'])$(k).oninput=renderRisk;
$('downloadData').onclick=()=>{if(!analysis)return;download('crypto_5m.csv',['End','Open','High','Low','Close','Volume','QuoteVolume','TakerBuyQuote','EMA3','EMA9','EMA21','EMA50','ATR','Trend15','Long','Short'],analysis.x.filter(r=>F(r.c)).map(r=>[new Date(r.t).toISOString(),r.o,r.h,r.l,r.c,r.v,F(r.q)?r.q:'',F(r.b)?r.b:'',F(r.e3)?r.e3:'',F(r.e9)?r.e9:'',F(r.e21)?r.e21:'',F(r.e50)?r.e50:'',F(r.atr)?r.atr:'',r.trend,r.long.join('|'),dataset.market==='Perp'?r.short.join('|'):'']))};
$('downloadScan').onclick=()=>{if(!scanRows.length)return;download('crypto_scan.csv',['Symbol','Long','Short','Trend','Watch','Status','Price','VolumeRatio','StopPct','SpreadBps','End'],scanRows.map(r=>[r.symbol,r.long,r.short,r.trend,r.watch,r.status,r.price,r.vol,r.stopPct,r.spread,F(r.t)?new Date(r.t).toISOString():'']))};
$('downloadBT').onclick=()=>{if(!btTrades.length)return;download('crypto_trades.csv',['Setup','Side','Signal','EntryTime','ExitTime','Entry','Stop','Target','Exit','Reason','PnLPercent','R'],btTrades.map(t=>[t.setup,t.side,new Date(t.signal).toISOString(),new Date(t.entryTime).toISOString(),new Date(t.exitTime).toISOString(),t.entry,t.stop,t.target,t.exit,t.reason,t.pct,t.R]))};
$('applyCfg').onclick=applyCfg;$('resetCfg').onclick=()=>{cfg={...E.defaults};showCfg();clearOutputs();$('cfgStatus').textContent='기본 설정 복원됨'};
new ResizeObserver(()=>requestAnimationFrame(drawChart)).observe($('chart'));
autoTimer=setInterval(()=>{if($('auto').checked&&!document.hidden&&tab==='detail'&&mode()==='live'&&!busy)detail()},30000);
/*LOGIC*/
function legacyVisible(){
 const soxl=market()==='Perp'&&symbol()==='SOXLUSDT'&&mode()==='live';
 $('legacy').hidden=soxl;$('desk').hidden=!soxl;
}
for(const id of ['symbol','market','source'])$(id).addEventListener('change',legacyVisible);
legacyVisible();showCfg();drawChart();
})();
