import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { chainKg, shipmentCo2, emissions, legKm } from '../../src/kernel/carbon';
const now=Date.now(); const ships:any[]=[];
for (let i=0;i<150;i++){ const {id,plan,createdAt}=makePlan(i,5,now,60); const s=project([creationEvent(id,plan,createdAt),...script(id,plan,[])].sort((a,b)=>a.recordedAt-b.recordedAt), now).get(id); if(s) ships.push(s); }
console.log('sea km CNSHA-INNSA', Math.round(legKm('ocean','CNSHA','INNSA')), 'INNSA-NLRTM', Math.round(legKm('ocean','INNSA','NLRTM')), 'air MAA-FRA', Math.round(legKm('air','MAA','FRA')), 'road INNSA-GGN', Math.round(legKm('road','INNSA','GGN')));
const seen=new Set(); for (const s of ships){ const k=s.plan.sim.profile; if(seen.has(k)) continue; seen.add(k); const c=shipmentCo2(s); console.log(k.padEnd(14), (s.plan.weightKg/1000).toFixed(1)+'t', chainKg(c)+' kg', c.intensity+' g/tkm', c.legs.map((l:any)=>`${l.mode}:${l.km}km:${l.kg}kg`).join(' ')); }
const e = emissions(ships, {from: now-90*864e5, to: now}); console.log(e.shipments, e.estimatedKg, e.measuredKg, e.intensity, JSON.stringify(e.byMode), JSON.stringify(e.byClient));
