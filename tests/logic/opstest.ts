import { buildPanel, resetPanel } from '../../src/kernel/panel';
import { ObsIndex, computeRadar } from '../../src/kernel/radar';
import { fitSteps } from '../../src/kernel/twin';
import { convene, withinLimits, DEFAULT_LIMITS } from '../../src/kernel/ops';
import { DEFAULT_COST } from '../../src/kernel/twin';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { MODE_SLA } from '../../src/kernel/sla';
import { primaryMode } from '../../src/kernel/analytics';
(async () => {
const D=864e5, H=36e5; const now = Date.now();
W.overlays = [{ id:'t1', kind:'Port strike', loc:'INNSA', start: now - 2*H, end: now+5*D, magnitudeH:110, createdAt: now - 2*H }]; resetPanel();
const p = await buildPanel(now);
const plans:any[]=[]; for (let i=0;i<140;i++){ const {id,plan,createdAt}=makePlan(i,777,now); plan.ref='R'+i; plans.push({id,plan,createdAt}); }
const evsOf = (x:any, mit:any[]) => [creationEvent(x.id,x.plan,x.createdAt),...script(x.id,x.plan,[],W,mit)].sort((a,b)=>a.recordedAt-b.recordedAt);
const own = new Map<string, any>(); for (const x of plans){ const s=project(evsOf(x,[]).filter(e=>e.recordedAt<=now), now).get(x.id); if(s) own.set(x.id,s); }
const ix = new ObsIndex([...p.ships, ...own.values()]);
const radar = computeRadar(ix, [...own.values()], now);
console.log('incidents', radar.incidents.map(i=>`${i.title} (${i.affected.length})`));
const inc = radar.incidents.find(i=>i.loc==='INNSA') ?? radar.incidents[0];
const M = fitSteps([...p.ships, ...own.values()], now);
const plan = await convene({ incident: inc, incidents: radar.incidents, own, exceptions: [], model: M, cost: DEFAULT_COST, budgetInr: 80000, me:'u', ask: null }, m=>console.log(`  [${m.agent}] ${m.text.slice(0,220)}${m.picks?` picks ${m.picks.length}`:''}`));
console.log('plan', plan.ref, 'options', plan.options, 'actions', plan.actions.length, plan.forecast, 'notices', plan.notices.length, 'auto', withinLimits(plan, {...DEFAULT_LIMITS, level:2, perActionInr: 15000, perDayInr: 60000}, new Set(plan.actions.map((a) => a.kind)), 0, Infinity).length);
for (const a of plan.actions) console.log('   ', a.ref, a.kind, a.where, 'cost', a.costInr, 'p', a.pBase.toFixed(2), '->', a.pPlan.toFixed(2), 'saved', a.savedH, 'avoid', a.avoidedInr);
// truth: final delays with and without the plan's levers
let lateB=0, lateP=0, dB=0, dP=0;
for (const x of plan.perShip) { const pl = plans.find(q=>q.id===x.sid)!; const mit = plan.actions.filter(a=>a.sid===x.sid).map(a=>({kind:a.kind, legSeq:a.legSeq, at: now, id:'m'+a.id}));
  const fb = project(evsOf(pl,[]), now+400*D).get(pl.id)!; const fp = project(evsOf(pl,mit), now+400*D).get(pl.id)!; const thr=MODE_SLA[primaryMode(fb)].etaDriftH;
  if(!fb.actualDelivery||!fp.actualDelivery) continue; const b=(fb.actualDelivery!-fb.plannedEta)/H, q=(fp.actualDelivery!-fp.plannedEta)/H; if(b>thr)lateB++; if(q>thr)lateP++; dB+=Math.max(0,b-thr)/24; dP+=Math.max(0,q-thr)/24; }
console.log(`truth for these ${plan.perShip.length} shipments: late ${lateB} -> ${lateP}; late-days ${dB.toFixed(1)} -> ${dP.toFixed(1)} | twin said late ${plan.forecast.lateBase} -> ${plan.forecast.latePlan}`);
})();
