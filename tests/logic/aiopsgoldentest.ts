import './_clock'; // the room needs a move worth making, which depends on the sample world's date
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { sampleJson, setSampleProvider } from '../../src/kernel/ai';
import { gradeOpsDesk } from '../../src/kernel/aiopsbench';
import { buildPanel, resetPanel } from '../../src/kernel/panel';
import { ObsIndex, computeRadar } from '../../src/kernel/radar';
import { fitSteps, DEFAULT_COST } from '../../src/kernel/twin';
import { convene, type Msg } from '../../src/kernel/ops';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { ShipmentState } from '../../src/kernel/types';

const golden = JSON.parse(readFileSync('tests/fixtures/ai/ops-desk-goldens.json', 'utf8'));
const now = Date.now(), H = 3600_000, D = 24 * H;
W.overlays = [{ id: 'simulated-strike', kind: 'Port strike', loc: 'INNSA', start: now - 2 * H, end: now + 5 * D, magnitudeH: 110, createdAt: now - 2 * H }];
resetPanel();
const panel = await buildPanel(now);
const own = new Map<string, ShipmentState>();
for (let i = 0; i < 140; i++) {
  const { id, plan, createdAt } = makePlan(i, 777, now);
  plan.ref = `4PL-TEST-${i}`;
  const s = project([creationEvent(id, plan, createdAt), ...script(id, plan, [], W, [])].filter(e => e.recordedAt <= now), now).get(id);
  if (s) own.set(id, s);
}
const radar = computeRadar(new ObsIndex([...panel.ships, ...own.values()]), [...own.values()], now);
const incident = radar.incidents.find(i => i.loc === 'INNSA') ?? radar.incidents[0];
const model = fitSteps([...panel.ships, ...own.values()], now);
const ctx = { incident, incidents: radar.incidents, own, exceptions: [], model, cost: DEFAULT_COST, budgetInr: 1_000_000, me: 'u' };
const messages: Msg[] = [];
const seen = new Set<string>();
const failures: string[] = [];
const original = (globalThis as { window?: unknown }).window;
Object.assign(globalThis, { window: {} });
setSampleProvider(async () => ({ json: async (prompt: string) => {
  const board = [...prompt.matchAll(/^- (a\d+) \| ([^\n]*)/gm)];
  const ids = board.map(m => m[1]);
  const role = prompt.includes('priority-discharge') ? 'carrier' : prompt.includes('priority-customs') ? 'customs' : prompt.includes('The desks propose:') ? 'finance' : null;
  if (!role) return prompt.includes('Open the incident') ? { assessment: 'Review the incident.', priorities: [] } : { notices: [], summary: 'Review the plan.', watch: [] };
  seen.add(role);
  const deskIds = role === 'finance' ? ids : board.filter(m => role === 'customs' ? m[2].includes('Priority customs clearance') : /Priority discharge|Express final leg/.test(m[2])).map(m => m[1]);
  const proposed = role === 'finance' ? [...(prompt.match(/The desks propose: ([^\n]*)/)?.[1] ?? '').matchAll(/\b(a\d+) \(/g)].map(m => m[1]) : [];
  const reply = role === 'finance' ? { ...golden.finance, approve: proposed, cut: [] } : { ...golden[role], pick: deskIds, skip: [] };
  failures.push(...gradeOpsDesk(role, reply, deskIds, proposed));
  const bad = role === 'finance' ? { ...reply, approve: [golden.unknownId] } : { ...reply, pick: [golden.unknownId] };
  if (!gradeOpsDesk(role, bad, deskIds, proposed).includes('unknown choice')) failures.push(`did not reject unknown ${role} choice`);
  return reply;
} }));
try {
  const plan = await convene({ ...ctx, ask: (prompt, signal) => sampleJson(prompt, { signal, cache: false }) }, m => messages.push(m));
  ok('carrier, customs and finance goldens use the real room gateway', ['carrier', 'customs', 'finance'].every(x => seen.has(x)), [...seen].join(','));
  ok('each desk grader accepts board choices and rejects invented IDs', failures.length === 0, failures.join('; '));
  ok('the room keeps chosen moves inside the board and budget', plan.actions.length > 0 && plan.actions.every(a => plan.candidates?.some(c => c.id === a.id)) && plan.actions.reduce((n, a) => n + a.costInr, 0) <= ctx.budgetInr);
} finally { setSampleProvider(null); Object.assign(globalThis, { window: original }); }
const ruleMessages: Msg[] = [];
const rules = await convene({ ...ctx, ask: null }, m => ruleMessages.push(m));
ok('without AI the carrier and customs rules still answer', ['carrier', 'customs'].every(agent => ruleMessages.some(m => m.agent === agent && m.byRule)));
ok('without AI finance still enforces the budget in code', rules.actions.reduce((n, a) => n + a.costInr, 0) <= ctx.budgetInr && rules.mode === 'rules');
W.overlays = [];
done();
