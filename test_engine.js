const assert=require('node:assert/strict'),E=require('./engine.js');
function fixture(n=900){
 let c=100;const rows=[];
 for(let i=0;i<n;i++){let o=c;c=o*(1+Math.sin(i/17)*.0015+.0002);const v=900+100*Math.sin(i/7);rows.push({t:Date.UTC(2025,0,1,0,5)+i*E.M5,o,h:Math.max(o,c)*1.001,l:Math.min(o,c)*.999,c,v,q:c*v,b:c*v*.55})}
 return E.regularize(rows)
}
function run(name,fn){fn();console.log('PASS',name)}
run('closed candle endpoint parsing',()=>{const row=t=>[t,100,102,99,101,5,t+299999,500,10,3,300,0];const d=E.parseKlines([row(0),row(300000),row(600000)],600000);assert.equal(d.length,2);assert.equal(d.at(-1).t,600000);assert.equal(d.at(-1).b,300)});
run('15m aggregation',()=>{const d=fixture(8),t=E.aggregate15(d);assert.equal(t.length,2);assert.equal(t[0].c,d[2].c)});
run('missing candles not interpolated',()=>{const d=fixture(12);d.splice(1,1);const x=E.regularize(d);assert.ok(Number.isNaN(x[1].c));assert.ok(Number.isNaN(E.aggregate15(x)[0].c))});
run('future rows not used',()=>{const d=fixture(),x=E.signals(d).x,y=E.signals(d.slice(0,-2)).x;for(let i=0;i<y.length;i++){for(const k of ['trend','impulse','crossEvent','pivotHigh','pivotLow','long','short','stopLong'])assert.deepEqual(x[i][k],y[i][k]);assert.ok(x[i].t15===null||x[i].t15<=x[i].t)}});
run('EMA3/9 crossover on completed 15m only',()=>{const x=E.signals(fixture()).x;for(const r of x.filter(r=>r.crossEvent))assert.equal(r.t%E.M15,0)});
run('missing taker filter rejects',()=>{const d=fixture().map(r=>({...r,b:NaN}));assert.ok(E.signals(d).x.every(r=>!r.long.length&&!r.short.length))});
run('cost-adjusted risk',()=>{const p=E.quoteRisk(100,99,102,1,E.defaults);assert.ok(p.loss>1&&p.reward<2);const q=E.quoteRisk(100,101,98,-1,E.defaults);assert.ok(q.loss>1&&q.reward<2)});
run('next-open and conservative two-touch test',()=>{const x=E.signals(fixture()).x;for(const r of x)r.long=[];const i=300;Object.assign(x[i],{c:100,atr:1,stopLong:99,long:['Pullback']});Object.assign(x[i+1],{o:100.2,h:104,l:98,c:101});const t=E.backtest(x,'Pullback',1,{...E.defaults,fee:0,slip:0,maxPct:3,maxStop:4}).trades;assert.equal(t.length,1);assert.equal(t[0].entry,100.2);assert.equal(t[0].reason,'손절');assert.equal(t[0].R,-1)});
run('short stop gap',()=>{const x=E.signals(fixture()).x;for(const r of x)r.short=[];const i=300;Object.assign(x[i],{c:100,atr:1,stopShort:101,short:['Pullback']});Object.assign(x[i+1],{o:100,h:100.5,l:99.5,c:100});Object.assign(x[i+2],{o:103,h:104,l:102,c:103});const t=E.backtest(x,'Pullback',-1,{...E.defaults,fee:0,slip:0,maxPct:3}).trades;assert.equal(t[0].reason,'갭 손절');assert.equal(t[0].R,-3)});
run('missing trade excluded',()=>{const x=E.signals(fixture()).x;for(const r of x)r.long=[];const i=300;Object.assign(x[i],{c:100,atr:1,stopLong:99,long:['Breakout']});Object.assign(x[i+1],{o:100,h:100.5,l:99.5,c:100});Object.assign(x[i+2],{o:NaN,h:NaN,l:NaN,c:NaN});const t=E.backtest(x,'Breakout',1,{...E.defaults,fee:0,slip:0});assert.equal(t.trades.length,0);assert.equal(t.missing,1)});
run('independent EMA cross before 50 hourly bars',()=>{
 const opt={...E.defaults,minVol:1,useFlow:false,maxPct:5,maxStop:4,maxEma:4};
 const result=E.signals(E.demo().slice(0,250),opt);
 assert(result.x.some(r=>r.long.includes('Cross39')&&r.trend!==1&&r.t%E.M15===0));
 assert.deepEqual(E.keys,['Pullback','Breakout','Continuation','Cross39']);
})
