import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { buildBench, split, SEED } from '../../src/kernel/evolve';
// buildDataset became the async buildBench (it replays history in chunks); this keeps the old call shape.
const buildDataset = (evs: any[], all: Map<string, any>, now: number) => {
  const by = new Map<string, any[]>();
  for (const e of evs) by.set(e.shipmentId, [...(by.get(e.shipmentId) ?? []), e]);
  return buildBench(by, all, now, { source: 'world', label: 'diagnostic', max: 1000 });
};
(async () => {
const now = Date.now();
const evs:any[] = [];
for (let i=0;i<140;i++){ const {id,plan,createdAt}=makePlan(i,777,now,60); plan.ref='R'+i; const c=creationEvent(id,plan,createdAt); const f=project([c],now).get(id)!; evs.push(c,...dueEvents(f,new Set(),now)); }
evs.sort((a,b)=>a.recordedAt-b.recordedAt);
const all = project(evs, now);
const t0=Date.now();
const ds = await buildDataset(evs, all, now);
console.log('delivered', ds.deliveredN, 'eta items', ds.eta.length, 'rule items', ds.rule.length, 'late', ds.rule.filter(r=>r.late).length, 'ms', Date.now()-t0);
const fn = (code:string, name:string) => new Function(code + `; return ${name};`)();
const mae = (code:string) => { const f = fn(code,'predictDelayH'); const {test}=split(ds.eta); return test.reduce((a,i)=>a+Math.abs(f(i.f)-i.target),0)/test.length; };
console.log('seed MAE', mae(SEED.eta.code).toFixed(2));
console.log('zero MAE', mae('function predictDelayH(f){return 0}').toFixed(2));
console.log('blend MAE', mae('function predictDelayH(f){ var est = f.estDelayH!=null?f.estDelayH:f.carriedDelayH; var w = Math.min(1, f.laneStats.n/10); return 0.6*est + 0.4*(w*f.laneStats.medianH) + (f.overdue.length? f.overdue[0].lateH*0.5:0); }').toFixed(2));
const sample = ds.eta.slice(-3).map(i=>({target:i.target, f:i.f}));
console.log(JSON.stringify(sample[0]).slice(0,900));
const f1 = (code:string) => { const w = fn(code,'warn'); const {test}=split(ds.rule); let tp=0,fp=0,fnn=0; for(const it of test){ const fired = it.snaps.some(s=>w(s.f)); if(fired&&it.late)tp++; else if(fired)fp++; else if(it.late)fnn++; } const p=tp/(tp+fp||1), r=tp/(tp+fnn||1); return {tp,fp,fnn,f1:(2*p*r/(p+r||1)).toFixed(3)}; };
console.log('seed rule', f1(SEED.rule.code));
for (const c of [
 'function predictDelayH(f){ return Math.max(f.carriedDelayH, f.laneStats.medianH*(1-f.fractionDone)); }',
 'function predictDelayH(f){ var w=Math.min(1,f.laneStats.n/12); return f.carriedDelayH + w*Math.max(0,f.laneStats.medianH)*(1-f.fractionDone); }',
 'function predictDelayH(f){ var od=f.overdue.length?Math.max.apply(null,f.overdue.map(function(o){return o.lateH})):0; return Math.max(f.carriedDelayH, od); }',
 'function predictDelayH(f){ var od=f.overdue.length?Math.max.apply(null,f.overdue.map(function(o){return o.lateH})):0; var w=Math.min(1,f.laneStats.n/12); return Math.max(f.carriedDelayH, od) + 0.5*w*Math.max(0,f.laneStats.medianH)*(1-f.fractionDone); }',
]) console.log(mae(c).toFixed(2), c.slice(25,90));
})();
