/* Browser-only pure strategy engine. UTC timestamp is the candle END. */
const Engine=(()=>{
 const M5=300000,M15=900000,keys=['Pullback','Breakout','Continuation','Cross39'],names={Pullback:'눌림목 재개',Breakout:'수축 돌파',Continuation:'추세 지속',Cross39:'EMA 3/9 교차'};
 const defaults={box:12,contraction:.90,minVol:1.3,minTaker:.53,useFlow:true,maxExtension:.65,maxEma:2,minStop:.45,maxStop:2.5,maxPct:1.2,impulse:1,rr:2,fee:5,slip:3,hold:24,spread:5};
 const finite=Number.isFinite;
 const empty=t=>({t,o:NaN,h:NaN,l:NaN,c:NaN,v:NaN,q:NaN,b:NaN});
 function regularize(rows,asof=Infinity){
  const m=new Map();
  for(const r of rows){
   const t=Number(r.t), o=Number(r.o),h=Number(r.h),l=Number(r.l),c=Number(r.c),v=Number(r.v);
   if(!finite(t)||t%M5||t>asof||![o,h,l,c,v].every(finite)||Math.min(o,h,l,c)<=0||v<0||h<Math.max(o,l,c)||l>Math.min(o,h,c))continue;
   let q=r.q===null||r.q===''||r.q===undefined?NaN:Number(r.q),b=r.b===null||r.b===''||r.b===undefined?NaN:Number(r.b);
   if(q<0)q=NaN;if(b<0||b>q||!finite(q))b=NaN;
   m.set(t,{t,o,h,l,c,v,q,b});
  }
  if(!m.size)return [];
  const times=[...m.keys()].sort((a,b)=>a-b),a=times[0],z=times.at(-1);
  if((z-a)/M5>100000)throw Error('데이터 범위가 너무 큽니다 (최대 100,000봉).');
  const out=[];for(let t=a;t<=z;t+=M5)out.push(m.get(t)||empty(t));return out;
 }
 function parseKlines(raw,asof){
  return regularize(raw.filter(r=>Array.isArray(r)&&Number(r[0])%M5===0&&Number(r[6])+1-Number(r[0])===M5)
   .map(r=>({t:Number(r[6])+1,o:r[1],h:r[2],l:r[3],c:r[4],v:r[5],q:r[7],b:r[10]})),asof);
 }
 function aggregate15(rows){
  if(!rows.length)return [];
  const map=new Map();
  for(const r of rows){const t=Math.ceil(r.t/M15)*M15;if(!map.has(t))map.set(t,[]);map.get(t).push(r)}
  const out=[];
  for(const [t,a] of map){
   if(t>rows.at(-1).t)continue;
   if(a.length!==3||a[0].t!==t-2*M5||a[1].t!==t-M5||a[2].t!==t||a.some(r=>!finite(r.c))){out.push(empty(t));continue}
   const sum=k=>a.every(r=>finite(r[k]))?a.reduce((s,r)=>s+r[k],0):NaN;
   out.push({t,o:a[0].o,h:Math.max(...a.map(r=>r.h)),l:Math.min(...a.map(r=>r.l)),c:a[2].c,v:sum('v'),q:sum('q'),b:sum('b')});
  }return out;
 }
 function roll(a,i,n,op,shift=0){
  const end=i-shift+1,start=end-n;if(start<0||end>a.length)return NaN;
  const r=a.slice(start,end);if(!r.every(finite))return NaN;
  if(op==='max')return Math.max(...r);if(op==='min')return Math.min(...r);
  return r.reduce((s,v)=>s+v,0)/n;
 }
 function ewm(a,n,alpha=2/(n+1)){
  // reset after gaps, conservatively require full warm-up
  let v=NaN,count=0;return a.map(x=>{if(!finite(x)){v=NaN;count=0;return NaN}
   v=finite(v)?alpha*x+(1-alpha)*v:x;count++;return count>=n?v:NaN});
 }
 function indicators(rows){
  const c=rows.map(r=>r.c),h=rows.map(r=>r.h),l=rows.map(r=>r.l),v=rows.map(r=>r.v);
  const e={};for(const n of [3,9,21,50])e[n]=ewm(c,n);
  const tr=rows.map((r,i)=>finite(r.c)?Math.max(r.h-r.l,i&&finite(c[i-1])?Math.abs(r.h-c[i-1]):0,i&&finite(c[i-1])?Math.abs(r.l-c[i-1]):0):NaN);
  const atr=ewm(tr,14,1/14),delta=c.map((p,i)=>i&&finite(p)&&finite(c[i-1])?p-c[i-1]:NaN);
  const up=ewm(delta.map(x=>finite(x)?Math.max(x,0):NaN),14,1/14),dn=ewm(delta.map(x=>finite(x)?Math.max(-x,0):NaN),14,1/14);
  const dq=rows.map(r=>finite(r.q)&&finite(r.b)?2*r.b-r.q:NaN);
  let cumulative=0,valid=0;
  return rows.map((r,i)=>{
   valid=finite(r.c)?valid+1:0;
   if(finite(dq[i]))cumulative+=dq[i];else cumulative=0;
   return {...r,e3:e[3][i],e9:e[9][i],e21:e[21][i],e50:e[50][i],atr:atr[i],rsi:finite(up[i])&&finite(dn[i])?(dn[i]===0?(up[i]===0?50:100):100-100/(1+up[i]/dn[i])):NaN,
    volRatio:v[i]/roll(v,i,20,'mean',1),taker:r.q>0?r.b/r.q:NaN,cvd:finite(dq[i])?cumulative:NaN,delta12:roll(dq,i,12,'mean')*12,valid50:valid>=50};
  });
 }
 function plan(r,side,cfg=defaults){
  const entry=r.c,stop=side===1?r.stopLong:r.stopShort,dist=side*(entry-stop),atr=r.atr;
  if(![entry,stop,dist,atr].every(finite)||entry<=0||stop<=0||dist<=0||atr<=0||dist/atr<cfg.minStop||dist/atr>cfg.maxStop||100*dist/entry>cfg.maxPct)return null;
  const target=entry+side*cfg.rr*dist;if(target<=0)return null;
  return {entry,stop,target,distancePct:100*dist/entry,distanceATR:dist/atr};
 }
 function signals(rows,cfg=defaults){
  const t=indicators(aggregate15(rows));
  for(let i=0;i<t.length;i++){
   const r=t[i],prior=t[i-3],prev=t[i-1],p6=t[i-6];
   r.trend=r.valid50&&prior?(r.c>r.e21&&r.e9>r.e21&&r.e21>r.e50&&r.e21>prior.e21?1:r.c<r.e21&&r.e9<r.e21&&r.e21<r.e50&&r.e21<prior.e21?-1:0):0;
   r.impulse=p6?(r.c-p6.c)/r.atr:NaN;
   const gap=r.e3-r.e9,pg=prev?prev.e3-prev.e9:NaN;
   r.cross=r.valid50?(gap>0&&pg<=0?1:gap<0&&pg>=0?-1:0):0;
  }
  const map=new Map(t.map(r=>[r.t,r])),x=indicators(rows),H=x.map(r=>r.h),L=x.map(r=>r.l),k=Math.floor(cfg.box/2);
  for(let i=0;i<x.length;i++){
   const r=x[i],pr=x[i-1],t15=Math.floor(r.t/M15)*M15,top=map.get(t15);
   r.trend=top?.trend||0;r.impulse=top?.impulse??NaN;r.crossEvent=r.t===t15?(top?.cross||0):0;r.t15=top?.t??null;
   r.pivotHigh=roll(H,i,cfg.box,'max',1);r.pivotLow=roll(L,i,cfg.box,'min',1);
   const old=roll(H,i,cfg.box-k,'max',k+1)-roll(L,i,cfg.box-k,'min',k+1),recent=roll(H,i,k,'max',1)-roll(L,i,k,'min',1);
   r.contraction=old>0&&recent<=cfg.contraction*old;
   r.stopLong=roll(L,i,4,'min')-.1*r.atr;r.stopShort=roll(H,i,4,'max')+.1*r.atr;
   r.volumeOK=r.volRatio>=cfg.minVol;r.long=[];r.short=[];r.watchLong=false;r.watchShort=false;
   for(const side of [1,-1]){
    const long=side===1,aligned=r.trend===side,impulse=side*r.impulse>=cfg.impulse;
    const flow=!cfg.useFlow||(long?r.taker>=cfg.minTaker:r.taker<=1-cfg.minTaker);
    const chase=side*(r.c-r.e21)>cfg.maxEma*r.atr;
    const common=r.valid50&&r.volumeOK&&flow&&!!plan(r,side,cfg)&&!chase;
    const prev3=x.slice(Math.max(0,i-3),i);
    const mn=a=>a.length===3&&a.every(finite)?Math.min(...a):NaN;
    const touch=mn(prev3.map(p=>long?p.l-p.e21:p.e21-p.h))<=.2*r.atr;
    const shallow=mn(prev3.map(p=>long?p.l-p.e9:p.e9-p.h))<=.15*r.atr;
    const holds=mn(prev3.map(p=>side*(p.c-p.e21)))>0;
    const priorBeyond=!!pr&&side*(pr.c-pr.e9)<=0;
    const reclaim=!!pr&&side*(r.c-r.e9)>0&&side*(r.c-(long?pr.h:pr.l))>0;
    const pivot=long?r.pivotHigh:r.pivotLow,ext=side*(r.c-pivot);
    const breaks=!!pr&&ext>0&&ext<=cfg.maxExtension*r.atr&&side*(pr.c-pivot)<=0;
    const micro=long?roll(H,i,3,'max',1):roll(L,i,3,'min',1);
    const microBreak=side*(r.c-micro)>0&&side*(r.c-micro)<=cfg.maxExtension*r.atr;
    const bull=side*(r.c-r.o)>0,arr=long?r.long:r.short;
    r[long?'watchLong':'watchShort']=aligned&&impulse&&r.contraction&&-ext>=0&&-ext<=cfg.maxExtension*r.atr;
    if(common&&aligned&&touch&&priorBeyond&&reclaim&&bull)arr.push('Pullback');
    if(common&&aligned&&impulse&&r.contraction&&breaks&&bull)arr.push('Breakout');
    if(common&&aligned&&impulse&&shallow&&holds&&microBreak&&bull&&!touch)arr.push('Continuation');
    if(common&&r.crossEvent===side&&bull)arr.push('Cross39');
   }
  }
  return {x,t};
 }
 function quoteRisk(entry,stop,target,side,cfg){
  const f=cfg.fee/10000,s=cfg.slip/10000,e=entry*(1+side*s),sl=stop*(1-side*s),tp=target*(1-side*s);
  return {loss:side*(e-sl)+f*(e+sl),reward:side*(tp-e)-f*(e+tp),entry:e};
 }
 function backtest(x,key,side,cfg=defaults){
  let i=0,rejected=0,missing=0,pending=0;const trades=[],f=cfg.fee/10000,s=cfg.slip/10000;
  while(i<x.length-1){
   const r=x[i],arr=side===1?r.long:r.short;if(!arr.includes(key)){i++;continue}
   const p=plan(r,side,cfg);if(!p){i++;continue}
   const j=i+1,raw=x[j].o;if(!finite(raw)){missing++;i++;continue}
   const e=raw*(1+side*s),stop=p.stop,d=side*(e-stop);
   if(d<=0||d/r.atr<cfg.minStop||d/r.atr>cfg.maxStop||100*d/e>cfg.maxPct||side*(e-p.entry)>cfg.maxExtension*r.atr){rejected++;i++;continue}
   const target=e+side*cfg.rr*d;if(target<=0){rejected++;i++;continue}
   const sf=stop*(1-side*s),risk=side*(e-sf)+f*(e+sf);
   let exit=-1,fill=NaN,reason='';
   for(let a=j;a<Math.min(x.length,j+cfg.hold);a++){
    const b=x[a];if(![b.o,b.h,b.l,b.c].every(finite)){missing++;exit=a;reason='missing';break}
    if(side*(b.o-stop)<=0){fill=b.o;reason='갭 손절'}
    else if(side===1?b.l<=stop:b.h>=stop){fill=stop;reason='손절'}
    else if(side===1?b.h>=target:b.l<=target){fill=target;reason='목표'}
    else if(a===j+cfg.hold-1){fill=b.c;reason='시간 청산'}
    if(reason){exit=a;break}
   }
   if(exit<0){pending++;break}
   if(reason!=='missing'){
    const price=fill*(1-side*s),pnl=side*(price-e)-f*(e+price);
    trades.push({signal:r.t,entryTime:x[j].t-M5,exitTime:x[exit].t,side:side===1?'LONG':'SHORT',setup:names[key],entry:e,stop,target,exit:price,reason,pct:100*pnl/e,R:pnl/risk});
   }i=Math.max(exit,j);
  }
  const rs=trades.map(t=>t.R),sum=rs.reduce((a,b)=>a+b,0),wins=rs.filter(x=>x>0),loss=-rs.filter(x=>x<0).reduce((a,b)=>a+b,0);let eq=0,peak=0,mdd=0;
  for(const r of rs){eq+=r;peak=Math.max(peak,eq);mdd=Math.min(mdd,eq-peak)}
  return {trades,n:rs.length,win:rs.length?100*wins.length/rs.length:NaN,avg:rs.length?sum/rs.length:NaN,total:rs.length?sum:NaN,mdd:rs.length?mdd:NaN,pf:loss>0?wins.reduce((a,b)=>a+b,0)/loss:NaN,rejected,missing,pending};
 }
 function demo(){
  let seed=9123;const rng=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296};
  const out=[];let c=100;for(let i=0;i<1500;i++){const o=c;c=o*Math.exp((rng()-.48)*.006+Math.sin(i/50)*.0005);let v=1000+rng()*2000,q=v*c;
   out.push({t:Date.UTC(2025,0,1)+i*M5,o,h:Math.max(o,c)*(1+rng()*.0015),l:Math.min(o,c)*(1-rng()*.0015),c,v,q,b:q*(.4+rng()*.2)})}return regularize(out);
 }
 return {M5,M15,keys,names,defaults,regularize,parseKlines,aggregate15,indicators,signals,plan,quoteRisk,backtest,demo};
})();
if(typeof module!=='undefined')module.exports=Engine;
