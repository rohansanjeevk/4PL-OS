import { buildPanel, resetPanel } from '../../src/kernel/panel';
import { ObsIndex, computeRadar } from '../../src/kernel/radar';
import { fitSteps, runTwin } from '../../src/kernel/twin';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { MODE_SLA } from '../../src/kernel/sla';
import { primaryMode } from '../../src/kernel/analytics';
(async () => {
const D=864e5, H=36e5;
for (const off of [0, 30]) {
  const now = Date.now() - off*D; W.overlays=[]; resetPanel();
  const p = await buildPanel(now);
  const rows:any[]=[];
  for (let i=0;i<300;i++){ const {id,plan,createdAt}=makePlan(i,4242+off,now); const evs=[creationEvent(id,plan,createdAt),...script(id,plan,[],W)].sort((a,b)=>a.recordedAt-b.recordedAt); const known=project(evs.filter(e=>e.recordedAt<=now),now).get(id); const full=project(evs, now+400*D).get(id); if(known&&!known.actualDelivery&&full?.actualDelivery) rows.push({known,full}); }
  const own = rows.map(r=>r.known);
  const M = fitSteps([...p.ships, ...own], now);
  const r = runTwin(M, own, now, null, [], 300);
  const by:any={};
  for (const x of r.ships){ const row=rows.find(q=>q.known.id===x.sid)!; const m=primaryMode(row.full); const act=(row.full.actualDelivery-row.full.plannedEta)/H; const b=by[m]=by[m]||{n:0,pl:0,tl:0,p50:0,act:0,cur:0, started:0}; b.n++; b.pl+=x.base.pLate; b.tl+= act>MODE_SLA[m].etaDriftH?1:0; b.p50+=x.base.p50; b.act+=act; b.cur+=row.known.driftH; }
  for (const m of Object.keys(by)){ const b=by[m]; console.log(`now-${off}d ${m} n=${b.n} twin late ${(b.pl/b.n*100).toFixed(0)}% truth ${(b.tl/b.n*100).toFixed(0)}% | mean p50 ${(b.p50/b.n).toFixed(1)}h actual ${(b.act/b.n).toFixed(1)}h current drift ${(b.cur/b.n).toFixed(1)}h`); }
  // per-step means: model vs what truly happens next
  const keys=['ocean|ARRIVED','ocean|DEPARTED','ocean|CUSTOMS_CLEARED','ocean|DISCHARGED','ocean|AVAILABLE','ocean|RECEIVED','ocean|LOADED','road|DELIVERED','road|ARRIVED','road|PICKED_UP|handover','air|DEPARTED','air|ARRIVED','air|CUSTOMS_CLEARED','air|AVAILABLE','air|RECEIVED|handover'];
  for (const k of keys){ const a=M.added.get(k); if(a) console.log('   ', k, 'n', a.length, 'mean', (a.reduce((x,y)=>x+y,0)/a.length).toFixed(1), 'alpha', M.absorb.get(k.replace('|handover',''))?.toFixed(2)); }
}
})();
(async () => {
const D=864e5, H=36e5;
const now = Date.now(); W.overlays=[]; resetPanel();
const p = await buildPanel(now);
const M = fitSteps(p.ships, now);
const agg:any={};
for (let i=0;i<400;i++){ const {id,plan,createdAt}=makePlan(i,999,now); const evs=[creationEvent(id,plan,createdAt),...script(id,plan,[],W)].sort((a,b)=>a.recordedAt-b.recordedAt); const known=project(evs.filter(e=>e.recordedAt<=now),now).get(id); const full=project(evs, now+400*D).get(id); if(!known||known.actualDelivery||!full) continue;
  let prev=0; full.legs.forEach((l:any,li:number)=>l.milestones.forEach((m:any,mi:number)=>{ if(m.act==null) return; const d=(m.act-m.plannedAt)/H; const a=d-prev; prev=d; const kl=known.legs[li].milestones[mi]; if(kl.act!=null) return; const hand = li>0&&mi===0; const k=`${l.mode}|${m.code}${hand?'|handover':''}`; const g=agg[k]=agg[k]||{n:0,truth:0,est:0,nEst:0}; g.n++; g.truth+=a; if(kl.est!=null){g.nEst++;} })); }
for (const k of Object.keys(agg)){ const g=agg[k]; const a=M.added.get(k); console.log(k.padEnd(28), 'n', String(g.n).padStart(4), 'true future mean', (g.truth/g.n).toFixed(1).padStart(6), '| model mean', a?(a.reduce((x:number,y:number)=>x+y,0)/a.length).toFixed(1):'-', '| withEst', g.nEst); }
})();
