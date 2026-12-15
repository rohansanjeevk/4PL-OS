import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { buildDataset, split, SEED } from '../../src/kernel/evolve';
const cands = [
 SEED.eta.code,
 'function predictDelayH(f){ return Math.max(f.carriedDelayH, f.laneStats.medianH*(1-f.fractionDone)); }',
 'function predictDelayH(f){ return f.carriedDelayH + 0.5*Math.max(0,f.laneStats.medianH)*(1-f.fractionDone); }',
 'function predictDelayH(f){ return f.carriedDelayH + 0.3*Math.max(0,f.laneStats.medianH); }',
 'function predictDelayH(f){ return f.carriedDelayH*0.85 + 0.35*Math.max(0,f.laneStats.medianH)*(1-f.fractionDone); }',
];
const fn = (code:string) => new Function(code + `; return predictDelayH;`)();
for (const seed of [11,22,33,44,55]) {
  const now = Date.now(); const evs:any[]=[];
  for (let i=0;i<150;i++){ const {id,plan,createdAt}=makePlan(i,seed,now,60); const c=creationEvent(id,plan,createdAt); const f=project([c],now).get(id)!; evs.push(c,...dueEvents(f,new Set(),now)); }
  evs.sort((a,b)=>a.recordedAt-b.recordedAt);
  const ds = buildDataset(evs, project(evs, now), now); const {test}=split(ds.eta);
  console.log(seed, cands.map(c=>{const f=fn(c); return (test.reduce((a,i)=>a+Math.abs(f(i.f)-i.target),0)/test.length).toFixed(2)}).join('  '));
}
