import { buildPanel, resetPanel } from '../../src/kernel/panel';
import { fitSteps, runTwin, DEFAULT_COST } from '../../src/kernel/twin';
import { candidatesFor } from '../../src/kernel/mitigate';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
(async () => {
const D=864e5, H=36e5; const now = Date.now(); W.overlays=[]; resetPanel();
const p = await buildPanel(now); const M = fitSteps(p.ships, now);
const agg:any={};
for (let i=0;i<500;i++){ const {id,plan,createdAt}=makePlan(i,31337,now); const evs=(mit:any[])=>[creationEvent(id,plan,createdAt),...script(id,plan,[],W,mit)].sort((a,b)=>a.recordedAt-b.recordedAt);
  const s=project(evs([]).filter(e=>e.recordedAt<=now), now).get(id); if(!s||s.actualDelivery) continue;
  const fb=project(evs([]), now+400*D).get(id)!; if(!fb.actualDelivery) continue;
  for (const c of candidatesFor(s)) { const fp=project(evs([{kind:c.kind,legSeq:c.legSeq,at:now,id:'m'}]), now+400*D).get(id)!; if(!fp.actualDelivery) continue;
    const truth=(fb.actualDelivery-fp.actualDelivery)/H; const r=runTwin(M,[s],now,null,[],200,DEFAULT_COST,new Map([[s.id,[{kind:c.kind,legSeq:c.legSeq}]]])).ships[0];
    const g=agg[c.kind]=agg[c.kind]||{n:0,truth:0,twinMean:0}; g.n++; g.truth+=truth; g.twinMean+= (r.base.p50-r.scen.p50); } }
for (const k of Object.keys(agg)) console.log(k, 'n', agg[k].n, 'true hours saved (mean)', (agg[k].truth/agg[k].n).toFixed(1), '| twin median-shift (mean)', (agg[k].twinMean/agg[k].n).toFixed(1));
})();
