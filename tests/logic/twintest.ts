import { buildPanel, resetPanel } from '../../src/kernel/panel';
import { ObsIndex, computeRadar } from '../../src/kernel/radar';
import { fitSteps, runTwin, calibrate } from '../../src/kernel/twin';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { MODE_SLA } from '../../src/kernel/sla';
import { primaryMode } from '../../src/kernel/analytics';
(async () => {
const D=864e5, H=36e5;
for (const off of [0, 30, 75]) {
  const now = Date.now() - off*D;
  W.overlays = []; resetPanel();
  const p = await buildPanel(now);
  // calibration
  for (const back of [10, 21]) {
    const T0 = now - back*D; const then = (await buildPanel(T0)).ships;
    const inc = computeRadar(new ObsIndex(then), [], T0, false).incidents;
    for (const sp of [] as number[]) { const c = calibrate(then, new Map(p.ships.map(s=>[s.id,s])), T0, inc, back, sp); console.log(`  spread ${sp}: brier ${c.brier.toFixed(3)} skill ${(c.skill*100).toFixed(0)}% P50err ${c.etaErrH.toFixed(1)} cover90 ${(c.coverage90*100).toFixed(0)}% | `+c.buckets.map(b=>`${(b.predicted*100).toFixed(0)}/${(b.actual*100).toFixed(0)}`).join(' ')); }
    const t0=Date.now(); const c = calibrate(then, new Map(p.ships.map(s=>[s.id,s])), T0, inc, back);
    console.log(`now-${off}d calib@-${back}d n=${c.n} base ${(c.baseRate*100).toFixed(0)}% brier ${c.brier.toFixed(3)} naive ${c.brierNaive.toFixed(3)} skill ${(c.skill*100).toFixed(0)}% | P50 err ${c.etaErrH.toFixed(1)}h builtin ${c.etaErrBuiltinH.toFixed(1)}h | P90 cover ${(c.coverage90*100).toFixed(0)}% | ${Date.now()-t0}ms`);
    console.log('   ', c.buckets.map(b=>`${(b.lo*100).toFixed(0)}-${(b.hi*100).toFixed(0)}: pred ${(b.predicted*100).toFixed(0)} act ${(b.actual*100).toFixed(0)} n${b.n}`).join(' | '));
  }
  // scenario vs truth: own shipments
  const plans:any[]=[]; for (let i=0;i<100;i++){ const {id,plan,createdAt}=makePlan(i,4242+off,now); plan.ref='R'+i; plans.push({id,plan,createdAt}); }
  const state = (ov:any[]) => { W.overlays = ov; const m = new Map(); for (const x of plans){ const evs=[creationEvent(x.id,x.plan,x.createdAt),...script(x.id,x.plan,[],W)]; m.set(x.id, {known: project(evs.filter(e=>e.recordedAt<=now).sort((a,b)=>a.recordedAt-b.recordedAt), now).get(x.id), full: project(evs.sort((a,b)=>a.recordedAt-b.recordedAt), now+400*D).get(x.id)}); } W.overlays=[]; return m; };
  const base = state([]);
  const own = [...base.values()].map((x:any)=>x.known).filter(Boolean);
  const M = fitSteps([...p.ships, ...own], now);
  const inc = computeRadar(new ObsIndex([...p.ships, ...own]), own, now, true, false).incidents;
  for (const sc of [ {kind:'Port strike', loc:'NLRTM', start: now, end: now+5*D, magnitudeH:110}, {kind:'Customs system outage', loc:'INNSA', start: now+2*D, end: now+5*D, magnitudeH:60}, {kind:'Port strike', loc:'INNSA', start: now+3*D, end: now+8*D, magnitudeH:110} ] as any[]) {
    const r = runTwin(M, own, now, sc, inc, 400);
    const truthS = state([{...sc, id:'x', createdAt: now}]);
    const lateOf = (m:Map<string,any>) => [...m.values()].filter((x:any)=>x.known && !x.known.actualDelivery && x.full?.actualDelivery && (x.full.actualDelivery-x.full.plannedEta)/H > MODE_SLA[primaryMode(x.full)].etaDriftH).length;
    console.log(`  ${sc.kind}@${sc.loc}: twin late ${r.expBase.toFixed(1)} -> ${r.expScen.toFixed(1)} (+${(r.expScen-r.expBase).toFixed(1)}), hit ${r.ships.filter(s=>s.hit).length}, days +${(r.lateDaysScen-r.lateDaysBase).toFixed(1)} | truth late ${lateOf(base)} -> ${lateOf(truthS)} (+${lateOf(truthS)-lateOf(base)}) | live ${r.ships.length} | ${r.ms}ms`);
  }
}
})();
