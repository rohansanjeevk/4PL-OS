// Projection worker tasks (#675 slice 4): through the pool (main-thread fallback here, where there is
// no Worker) each task gives the same answer as calling the projection directly, and its arguments and
// result survive structuredClone — the contract a real worker message imposes.
import { ok, done } from './_ok';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { accruals, makeContractFor, matchInvoices, projectAudit } from '../../src/kernel/audit';
import { scorecards } from '../../src/kernel/orders';
import { runProjectionTask, projectionWorkersAvailable } from '../../src/kernel/projectionworkers';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Math.floor(Date.now() / D) * D;
const W = new World({ ...DEFAULT_WORLD, seed: 5 });
const all: KernelEvent[] = [];
for (let i = 0; i < 120; i++) {
  const { id, plan, createdAt } = makePlan(i, 13, now, 90);
  all.push(creationEvent(id, plan, createdAt), ...script(id, plan, [], W));
}
all.sort((a, b) => a.recordedAt - b.recordedAt);
const shipments = project(all, now);
const plain = (v: unknown) => JSON.stringify(v, (_k, x) => (x instanceof Map ? [...x] : x));

ok('no Worker in tests, so the kernel stays synchronous', projectionWorkersAvailable() === false);

const flow = all.filter((e) => e.type.startsWith('EXC_') || e.type === 'AI_DRAFT');
const excVia = await runProjectionTask('exceptions', structuredClone(shipments), structuredClone(flow), now, []);
ok('exceptions through the pool equal the direct call', plain(structuredClone(excVia)) === plain(deriveExceptions(shipments, flow, now, Infinity, [])), `${excVia.length} exceptions`);

const loads = new Map();
const auditVia = await runProjectionTask('audit', structuredClone(all), structuredClone(shipments), loads, undefined, true);
const p = projectAudit(all, shipments, loads, undefined, true);
const m = matchInvoices(p);
ok('audit invoices through the pool equal the direct call', plain(structuredClone(auditVia.matched.invoices)) === plain(m.invoices));
ok('accruals through the pool equal the direct call', plain(auditVia.accrualRows) === plain(accruals(shipments, m.contractFor, m.invoices)), `${auditVia.accrualRows.length} rows`);
// the rebuilt lookup prices a leg the same as the original closure
const s0 = [...shipments.values()].find((s) => s.legs.length)!;
const rebuilt = makeContractFor(shipments, auditVia.cards, auditVia.matched.loadByShipment, auditVia.evidence, auditVia.matched.contracts);
ok('makeContractFor around worker contracts equals contractFor', plain(rebuilt(s0.id, s0.legs[0].seq)) === plain(m.contractFor(s0.id, s0.legs[0].seq)));
ok('makeContractFor is empty for an unknown shipment', rebuilt('nope', 1).source === 'none');

const cardsVia = await runProjectionTask('scorecards', structuredClone([...shipments.values()]), []);
ok('scorecards through the pool equal the direct call', plain(structuredClone(cardsVia)) === plain(scorecards(shipments.values(), [])));
done();
