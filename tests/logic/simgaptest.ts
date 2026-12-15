// The simulator's "carrier never reports this step" gap falls only on an interior step, so every shipment
// is eventually delivered; outcomes of shipments without a two-step gap are unchanged.
import { ok, done } from './_ok';
import { makePlan, script } from '../../src/kernel/sim';

const now = Date.UTC(2026, 11, 16);
let legs2 = 0,
  missingLast = 0,
  missingInterior = 0,
  undelivered = 0;
for (let i = 0; i < 600; i++) {
  const { id, plan } = makePlan(i, 31337, now, 0);
  const evs = script(id, plan, []);
  const acts = new Set(evs.filter((e) => e.type === 'MILESTONE' && e.classifier === 'ACT').map((e) => (e.type === 'MILESTONE' ? `${e.legSeq}|${e.code}` : '')));
  for (const l of plan.legs) {
    if (l.milestones.length === 2) legs2++;
    const last = l.milestones[l.milestones.length - 1];
    if (!acts.has(`${l.seq}|${last.code}`)) missingLast++;
    for (const m of l.milestones.slice(1, -1)) if (!acts.has(`${l.seq}|${m.code}`)) missingInterior++;
  }
  const end = plan.legs[plan.legs.length - 1];
  if (!acts.has(`${end.seq}|${end.milestones[end.milestones.length - 1].code}`)) undelivered++;
}
ok('there are two-step legs in the sample', legs2 > 100, String(legs2));
ok('no leg ever loses its last step', missingLast === 0, String(missingLast));
ok('every simulated shipment is eventually delivered', undelivered === 0, String(undelivered));
ok('interior steps still go unreported sometimes, for the missing-milestone rule', missingInterior > 5, String(missingInterior));
done();
