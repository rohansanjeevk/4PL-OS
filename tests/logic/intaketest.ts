import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { sampleFile, parseCsv, TEMPLATES, buildIndex, resolve, postable, parseWhen } from '../../src/kernel/intake';
const now = Date.now(); const evs:any[]=[];
for (let i=0;i<100;i++){ const {id,plan,createdAt}=makePlan(i,777,now); plan.ref='4PL-T-'+i; const c=creationEvent(id,plan,createdAt); const f=project([c],now).get(id)!; evs.push(c,...dueEvents(f,new Set(),now)); }
const m = project(evs, now); const list=[...m.values()]; const idx=buildIndex(list);
for (const kind of ['dcsa','fsu','road'] as const){
  const f = sampleFile(kind, list, now); const rows=parseCsv(f.text); const h=rows[0];
  const t = TEMPLATES.find(x=>x.detect(h)); 
  const objs=rows.slice(1).map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]??''])));
  const c = objs.map((o,i)=>resolve(t!.toCandidate(o,i+1), idx, m));
  console.log(kind, 'tpl', t?.id, 'rows', c.length, 'ok', c.filter(postable).length, 'errs', c.filter(x=>x.errors.length).map(x=>x.errors[0]).join(' | '));
}
console.log(new Date(parseWhen('13-12-2026','Asia/Kolkata','14:30')!).toISOString(), new Date(parseWhen('2026-12-13T09:00','Europe/Berlin')!).toISOString(), new Date(parseWhen('13-Dec-2026 10:00','Asia/Dubai')!).toISOString());
