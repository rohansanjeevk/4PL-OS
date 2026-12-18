import { sampleOrders, buildEquipment, rankLeg, scorecards, projectOrders, tenderEvent, simResponse, fmtMoney } from '../../src/kernel/orders';
import { lanesFor } from '../../src/kernel/lanes';
const now=Date.now();
const os = sampleOrders(12, now, 42);
for (const o of os.slice(0,6)) { const lane=lanesFor(o.origin,o.destination)[0]; const eq=buildEquipment(lane.id,o.weightKg,o.volumeCbm); console.log(o.ref,o.clientId,lane.id,o.weightKg+'kg',o.volumeCbm+'cbm',eq.label, Math.round(eq.utilVol*100)+'%'); }
const evs:any[] = os.map((o,i)=>({id:'e'+i,aggregateId:o.id,shipmentId:o.id,type:'ORDER_CREATED',order:o,occurredAt:now,recordedAt:now,source:'sim',actor:'x'}));
const o=os[0]; const lane=lanesFor(o.origin,o.destination)[0];
evs.push({id:'lp',aggregateId:'L1',shipmentId:'L1',type:'LOAD_PLANNED',load:{id:'L1',ref:'LD-1',clientId:o.clientId,orderIds:[o.id],laneId:lane.id,equipment:buildEquipment(lane.id,o.weightKg,o.volumeCbm),startAt:now+7200000,simulated:true,autopilot:true},occurredAt:now,recordedAt:now,source:'manual',actor:'x'});
let p = projectOrders(evs, new Map(), now); const cards=scorecards([], p.tenders);
const load=p.loads.get('L1')!;
for (const leg of load.legs){ const r=rankLeg(load,leg.seq,load.weightKg,load.volumeCbm,cards); console.log('leg',leg.seq,leg.mode, r.map(x=>`${x.rank}.${x.partyId} ${fmtMoney(x.rate,x.ccy)} s=${x.score.toFixed(3)}`).join(' | ')); const te=tenderEvent(load,leg.seq,r[0],'x'); evs.push(te); }
p = projectOrders(evs, new Map(), now);
for (const t of p.tenders){ console.log('tender',t.partyId, JSON.stringify(simResponse(t, p.loads.get('L1')!.legs.find(l=>l.seq===t.legSeq)!.mode))?.slice(0,90)); }
console.log('status', p.loads.get('L1')!.status, p.orders.get(o.id)!.status);
