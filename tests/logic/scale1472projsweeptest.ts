// #1472: filter-before-sort sweep. Profiling every kernel project*
// function outside src/kernel/company/ at 10,000 simulated shipments
// (105,332 events) found three still sorting the whole log before reading
// only their own event types: projectReaderChoice ~169 ms, projectCbam
// ~142 ms, projectClientLife ~120 ms (next slowest was ~10 ms). They now
// filter first (~2-4 ms each). Hashes below were captured from the old
// code on this seeded log (2,000 shipments, 180 days, seed 1472) with
// planted relevant events, including same-millisecond ties whose order
// decides the result.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { projectCbam } from '../../src/kernel/cbam';
import { projectClientLife } from '../../src/kernel/clientlife';
import { projectReaderChoice } from '../../src/kernel/readersetting';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 28, 12);
const events: KernelEvent[] = [];
for (let i = 0; i < 2000; i++) {
  const { id, plan, createdAt } = makePlan(i, 1472, now, 180);
  const created = creationEvent(id, plan, createdAt);
  const fake = project([created], now).get(id)!;
  const due = dueEvents(fake, new Set(), now);
  events.push(created, ...due, ...papersFor(id, plan, due, createdAt, now));
}
const t = now - 86400000;
const line = (id: string, quantity: number) => ({
  id, shipmentRef: 'SHP-1', importer: 'Acme EU', cnCode: '7208 10', quantity, unit: 'tonnes',
  originCountry: 'in', installationId: 'inst1', installationName: 'Plant One',
  exportDate: '2026-11-01', source: 'Shipping bill 1',
});
const plant = [
  // cbam: same-millisecond ties decided by event id (a1 before z9), plus a later removal
  { id: 'z9', type: 'CBAM_LINE_SET', actor: 'a', recordedAt: t, lineId: 'ln1', line: line('ln1', 20) },
  { id: 'a1', type: 'CBAM_LINE_SET', actor: 'a', recordedAt: t, lineId: 'ln1', line: line('ln1', 10) },
  { id: 'b2', type: 'CBAM_ANSWER_SET', actor: 'a', recordedAt: t + 1, answerId: 'an1', answer: { id: 'an1', installationId: 'inst1', periodFrom: '2026-01-01', periodTo: '2026-12-31', directTco2ePerUnit: 1.5, unit: 'tonnes', basis: 'actual', method: 'Metered', source: 'Producer statement', verification: { status: 'not-verified' } } },
  { id: 'b3', type: 'CBAM_LINE_SET', actor: 'a', recordedAt: t + 2, lineId: 'ln2', line: line('ln2', 5) },
  { id: 'b4', type: 'CBAM_LINE_SET', actor: 'a', recordedAt: t + 3, lineId: 'ln2', line: null },
  // client life: same-millisecond stage tie by id, review, change + decision, commitment
  { id: 'z8', type: 'CLIENT_STAGE_SET', actor: 'a', recordedAt: t, clientId: 'cl1', stage: 'run', checklist: ['data-loaded', 'connectors-set', 'rates-loaded', 'users-invited', 'sla-agreed', 'hypercare-rota'] },
  { id: 'a2', type: 'CLIENT_STAGE_SET', actor: 'a', recordedAt: t, clientId: 'cl1', stage: 'design', design: { requirements: 'Req', network: 'Net' } },
  { id: 'd1', type: 'CLIENT_REVIEW_SET', actor: 'a', recordedAt: t + 1, review: { id: 'rv1', clientId: 'cl1', kind: 'qbr', heldAt: t, decisions: ['Keep going'] } },
  { id: 'd2', type: 'CLIENT_CHANGE_SET', actor: 'a', recordedAt: t + 2, change: { id: 'ch1', clientId: 'cl1', title: 'Add lane', impact: 'More volume' } },
  { id: 'd3', type: 'CLIENT_CHANGE_DECIDED', actor: 'a', recordedAt: t + 3, changeId: 'ch1', decision: 'approved' },
  { id: 'd4', type: 'CLIENT_CI_SET', actor: 'a', recordedAt: t + 4, commitment: { id: 'ci1', clientId: 'cl1', title: 'Cut dwell', dueAt: t + 86400000 } },
  // reader choice: same-millisecond tie keeps log order (no id tiebreak), later invalid ignored
  { id: 'r1', type: 'DOC_READER_SET', actor: 'a', recordedAt: t, reader: 'claude' },
  { id: 'r2', type: 'DOC_READER_SET', actor: 'a', recordedAt: t, reader: 'private' },
  { id: 'r3', type: 'DOC_READER_SET', actor: 'a', recordedAt: t + 5, reader: 'claude' },
  { id: 'r4', type: 'DOC_READER_SET', actor: 'a', recordedAt: t + 6, reader: 'bogus' },
] as unknown as KernelEvent[];
const all = [...events, ...plant];
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (x instanceof Map ? [...x] : x instanceof Set ? [...x] : x));
ok('cbam figures unchanged', hash(ser(projectCbam(all))) === '3ac6b3d4');
ok('client life figures unchanged', hash(ser(projectClientLife(all))) === 'b280b1c9');
ok('reader choice unchanged', hash(ser(projectReaderChoice(all))) === 'e26b184f');
done();
