import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
const now = Date.now();
const evs:any[] = [];
for (let i=0;i<100;i++){ const {id,plan,createdAt}=makePlan(i,12345,now); plan.ref='R'+i; const c=creationEvent(id,plan,createdAt); const f=project([c],now).get(id)!; evs.push(c,...dueEvents(f,new Set(),now)); }
const m = project(evs, now);
const st:any={}; for (const s of m.values()) st[s.status]=(st[s.status]||0)+1;
console.log('events',evs.length,'ships',m.size, st);
const ex = deriveExceptions(m, evs, now);
const r:any={}; for (const x of ex) r[x.rule+':'+x.severity]=(r[x.rule+':'+x.severity]||0)+1;
console.log('exceptions',ex.length,r);
const drifts=[...m.values()].map(s=>Math.round(s.driftH)).sort((a,b)=>a-b); console.log('drift',drifts.join(','));
// future: 2 days later
const later = now + 2*86400000; const evs2=[...evs]; const ids=new Set(evs.map(e=>e.id));
for (const s of m.values()) evs2.push(...dueEvents(s, ids, later));
console.log('events after 2d', evs2.length);
