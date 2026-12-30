// #1472: the Process map tab's hub cards ran three projections that sorted
// the whole event log before reading only their own event types (~150 ms
// each at 10,000 shipments). They now filter first. Hashes below were
// captured from the old code on this seeded log (2,000 shipments, 180 days,
// seed 1472) with planted relevant events, including same-millisecond ties
// whose order decides the result.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { projectMasterGovernance } from '../../src/kernel/masterdata';
import { projectCapa } from '../../src/kernel/capa';
import { projectContractLife } from '../../src/kernel/contractlife';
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
const plant = [
  { id: 'z9', type: 'MASTER_OWNER_SET', actor: 'a', recordedAt: t, domain: 'client', owner: 'First' },
  { id: 'a1', type: 'MASTER_OWNER_SET', actor: 'a', recordedAt: t, domain: 'client', owner: 'Second' },
  { id: 'm2', type: 'REF_CLIENT_SET', actor: 'person', recordedAt: t + 1, client: { name: 'Acme' } },
  { id: 'm3', type: 'REF_CLIENT_SET', actor: 'sim', recordedAt: t + 2, client: { name: 'SimCo' } },
  { id: 'c2', type: 'CAPA_ACTION_ADDED', actor: 'a', recordedAt: t, caseId: 'case1', action: { id: 'act1', text: 'Fix it', owner: 'Jo', dueAt: t + 1000, kind: 'corrective' } },
  { id: 'c1', type: 'CAPA_OPENED', actor: 'a', recordedAt: t, caseId: 'case1', title: 'Late trucks', sourceRef: 'EX-1', sourceKind: 'exception' },
  { id: 'k2', type: 'CLIENT_CONTRACT_SET', actor: 'a', recordedAt: t, clientId: 'cl1', terms: { ref: 'R1' } },
  { id: 'k1', type: 'CLIENT_CONTRACT_SET', actor: 'a', recordedAt: t, clientId: 'cl1', terms: null },
] as unknown as KernelEvent[];
const all = [...events, ...plant];
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (x instanceof Map ? [...x] : x instanceof Set ? [...x] : x));
ok('governance figures unchanged', hash(ser(projectMasterGovernance(all))) === 'af4df51e');
ok('capa figures unchanged', hash(ser(projectCapa(all))) === '5c16017b');
ok('contract life figures unchanged', hash(ser(projectContractLife(all))) === '711acb7a');
done();
