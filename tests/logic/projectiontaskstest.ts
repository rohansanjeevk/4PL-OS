// The heavy projections as worker tasks, called directly: each task is the same projection the main
// thread would run, with plain cloneable arguments and results.
import { ok, done } from './_ok';
import { PROJECTION_TASKS } from '../../src/kernel/work/projectiontasks';
import { deriveExceptions } from '../../src/kernel/rules';
import { accruals, matchInvoices, projectAudit } from '../../src/kernel/audit';
import { scorecards } from '../../src/kernel/orders';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
import { project } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Math.floor(Date.now() / D) * D;
const W = new World({ ...DEFAULT_WORLD, seed: 7 });
const all: KernelEvent[] = [];
for (let i = 0; i < 40; i++) {
  const { id, plan, createdAt } = makePlan(i, 13, now, 90);
  all.push(creationEvent(id, plan, createdAt), ...script(id, plan, [], W));
}
all.sort((a, b) => a.recordedAt - b.recordedAt);
const shipments = project(all, now);
const plain = (v: unknown) => JSON.stringify(v, (_k, x) => (x instanceof Map ? [...x] : x));

ok('the task table holds exactly the three heavy projections',
  Object.keys(PROJECTION_TASKS).sort().join(',') === 'audit,exceptions,scorecards');

const flow = all.filter((e) => e.type.startsWith('EXC_') || e.type === 'AI_DRAFT');
ok('exceptions task equals the direct derivation',
  plain(PROJECTION_TASKS.exceptions(structuredClone(shipments), structuredClone(flow), now, [])) ===
  plain(deriveExceptions(shipments, flow, now, Infinity, [])));

const loads = new Map();
const via = PROJECTION_TASKS.audit(structuredClone(all), structuredClone(shipments), loads, undefined, true);
const p = projectAudit(all, shipments, loads, undefined, true);
const m = matchInvoices(p);
ok('audit task returns the projection and match together',
  plain(via.cards) === plain(p.cards) && plain(via.invoices) === plain(p.invoices) &&
  plain(via.matched.invoices) === plain(m.invoices));
const directAccruals = accruals(shipments, m.contractFor, m.invoices);
ok('audit task accruals equal the direct call', plain(via.accrualRows) === plain(directAccruals));
ok('audit task contracts equal the direct cache once both have priced accruals', plain(via.matched.contracts) === plain(m.contracts));
ok('audit task result survives structuredClone', plain(structuredClone(via)) === plain(via));

ok('scorecards task equals the direct call',
  plain(PROJECTION_TASKS.scorecards(structuredClone([...shipments.values()]), [])) ===
  plain(scorecards(shipments.values(), [])));
ok('empty inputs give empty scorecards', Object.keys(PROJECTION_TASKS.scorecards([], [])).length === 0);

done();
