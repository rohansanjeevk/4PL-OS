import { buildPanel } from '../../src/kernel/panel';
import { ObsIndex, computeRadar, backtest, truthExcess } from '../../src/kernel/radar';
import { LIVE_WORLD } from '../../src/kernel/world';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
(async () => {
const D=864e5;
for (const off of [0, 20, 45, 90, 200]) {
  const now = Date.now() - off*D;
  const p = await buildPanel(now, 120, 30);
  const evs:any[]=[]; for (let i=0;i<100;i++){ const {id,plan,createdAt}=makePlan(i,12345+off,now); plan.ref='R'+i; const c=creationEvent(id,plan,createdAt); const f=project([c],now).get(id)!; evs.push(c,...dueEvents(f,new Set(),now)); }
  const own=[...project(evs, now).values()];
  let t0=Date.now(); const ix = new ObsIndex([...p.ships, ...own]); const tIx=Date.now()-t0;
  t0=Date.now(); const r = computeRadar(ix, own, now); const tR=Date.now()-t0;
  console.log(`\n== now-${off}d panel ${p.ships.length} in ${p.ms}ms index ${tIx}ms radar ${tR}ms keys ${ix.byKey.size} incidents ${r.incidents.length}`);
  for (const i of r.incidents) console.log(' ', i.severity.padEnd(8), i.title, `+${i.excessH}h (normal ${i.normalH}) n=${i.n} est=${i.nEst} z=${i.z}`, `started ${((now-i.startedAt)/D).toFixed(0)}d ago`, `affected ${i.affected.length} unadvised ${i.unadvised} newlyLate ${i.newlyLate}`, i.loc? 'truth '+truthExcess(LIVE_WORLD, i.kind, i.loc, now).toFixed(0):'' , i.party===LIVE_WORLD.decliner()?'(true decliner)':'');
  const active = LIVE_WORLD.shocks(now-10*D, now).filter(s=>s.end>now-2*D && s.start<now);
  console.log('  active shocks:', active.map(s=>`${s.kind}@${s.loc} ${((now-s.start)/D).toFixed(1)}d in, ${s.magnitudeH.toFixed(0)}`).join('; ')||'none');
  t0=Date.now(); const b = await backtest(ix, LIVE_WORLD, now, 60);
  console.log(`  backtest ${Date.now()-t0}ms: caught ${b.caught}/${b.total}, median delay ${b.medianDelayD}d, precision ${b.trueDays}/${b.incidentDays}`);
  for (const s of b.shocks) if (s.trafficked) console.log('    ', s.shock.kind, s.shock.loc, new Date(s.shock.start).toISOString().slice(5,10), ((s.shock.end-s.shock.start)/D).toFixed(1)+'d', s.shock.magnitudeH.toFixed(0), s.trafficked? (s.caught? 'CAUGHT '+s.delayD+'d':'missed'):'(no traffic)');
}
console.log('decliner', LIVE_WORLD.decliner());
})();
