import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { buildBench, split, SEED, TEST_CAP, pairedConfidence } from '../../src/kernel/evolve';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
(async () => {
const W = new World(DEFAULT_WORLD); const D=864e5, H=36e5;
const now = Math.floor(Date.now()/D)*D; const days=365, n=days*25;
let t0=Date.now(); const all=new Map(), evBy=new Map(); let ev=0;
for (let i=0;i<n;i++){ const {id,plan,createdAt}=makePlan(i, 2026*31+7, now, days); const evs=[creationEvent(id,plan,createdAt),...script(id,plan,[],W)].sort((a,b)=>a.recordedAt-b.recordedAt); const st=project(evs,now).get(id); if(st){all.set(id,st);evBy.set(id,evs);ev+=evs.length;} }
const agg:any={}; for (const st of all.values()){ let prev=0; for (const l of st.legs) for (const m of l.milestones){ if(m.act==null) continue; const d=(m.act-m.plannedAt)/H; const k=l.mode+':'+m.code; agg[k]=agg[k]||[0,0,0]; agg[k][0]++; agg[k][1]+=d-prev; if(d-prev>48) agg[k][2]++; prev=d; } }
for (const k of Object.keys(agg)) console.log(k, (agg[k][1]/agg[k][0]).toFixed(1), 'big', (agg[k][2]/agg[k][0]*100).toFixed(1)+'%');
console.log('gen', n, 'events', ev, 'ms', Date.now()-t0);
t0=Date.now();
const ds = await buildBench(evBy, all, now, {source:'world', label:'w', max:20000, maxSnaps:6});
console.log('bench eta', ds.eta.length, 'rule', ds.rule.length, 'late', ds.rule.filter(r=>r.late).length, 'ms', Date.now()-t0);
const fn=(c:string)=>new Function(c+'; return predictDelayH;')();
const {test}=split(ds.eta, TEST_CAP.eta);
const errs=(c:string)=>{const f=fn(c); return test.map(i=>Math.abs(f(i.f)-i.target));};
const mean=(a:number[])=>a.reduce((x,y)=>x+y,0)/a.length;
const base=errs(SEED.eta.code); console.log('seed MAE', mean(base).toFixed(2), 'n', test.length);
const cands = {
 lane: 'function predictDelayH(f){ return f.carriedDelayH*0.85 + 0.35*Math.max(0,f.laneStats.medianH)*(1-f.fractionDone); }',
 smart: `function predictDelayH(f){ var add=0; for (var i=0;i<f.route.length;i++){ var r=f.route[i]; if ((r.code==='ARRIVED'||r.code==='CUSTOMS_CLEARED'||r.code==='DEPARTED') && r.inH>0 && r.net7dH!=null && r.netN>=3) add += 0.5*Math.max(0, r.net7dH); } var w=Math.min(1,f.laneStats.n/12); return f.carriedDelayH*0.85 + add + 0.25*w*Math.max(0,f.laneStats.medianH)*(1-f.fractionDone); }`,
 net: `function predictDelayH(f){ var add=0; for (var i=0;i<f.route.length;i++){ var r=f.route[i]; if (r.net7dH!=null && r.netN>=3) add += Math.max(0, r.net7dH); } return f.carriedDelayH + 0.7*add; }`,
 netCarrier: `function predictDelayH(f){ var add=0; for (var i=0;i<f.route.length;i++){ var r=f.route[i]; if (r.net7dH!=null && r.netN>=3) add += Math.max(0, r.net7dH); } var c = f.carrierRecent14d.addedH!=null? f.carrierRecent14d.addedH:0; return f.carriedDelayH + 0.7*add + 0.5*Math.max(0,c)*f.route.length*0.2; }`,
};
for (const [k,c] of Object.entries(cands)){ const e=errs(c); console.log(k, mean(e).toFixed(2), 'conf', pairedConfidence(base,e,true).toFixed(3)); }
console.log(JSON.stringify(test[5].f.route));
const byMode:any={}; for (const r of ds.rule){ const m=r.snaps[0]?.f.mode; byMode[m]=byMode[m]||[0,0]; byMode[m][0]++; if(r.late) byMode[m][1]++; } console.log('late by mode', JSON.stringify(byMode));
const sub = ds.eta.filter(i=>i.f.route.some(r=>r.code==='ARRIVED'&&r.mode==='ocean'&&r.net7dH!=null&&r.netN>=3));
const xs = sub.map(i=>i.f.route.find(r=>r.code==='ARRIVED')!.net7dH!), ys=sub.map(i=>i.target - i.f.carriedDelayH);
const mx=mean(xs), my=mean(ys); let sxy=0,sxx=0,syy=0; xs.forEach((x,j)=>{sxy+=(x-mx)*(ys[j]-my);sxx+=(x-mx)**2;syy+=(ys[j]-my)**2}); console.log('corr net7d ARRIVED vs residual', (sxy/Math.sqrt(sxx*syy)).toFixed(3), 'n', sub.length, 'slope', (sxy/sxx).toFixed(2));
console.log('feature bytes', JSON.stringify(test[5].f).length);
})();
;(async()=>{})();
