import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { sampleJson, setSampleProvider } from '../../src/kernel/ai';
import { gradeLeadRoomReply, gradeRoomNotice } from '../../src/kernel/airoomleadbench';
import { buildPanel, resetPanel } from '../../src/kernel/panel';
import { ObsIndex, computeRadar } from '../../src/kernel/radar';
import { fitSteps, DEFAULT_COST } from '../../src/kernel/twin';
import { convene, type Msg } from '../../src/kernel/ops';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { ShipmentState } from '../../src/kernel/types';

const golden = JSON.parse(readFileSync('tests/fixtures/ai/ops-lead-comms-goldens.json', 'utf8'));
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
const seen = new Set<string>();
const failures: string[] = [];
const original = (globalThis as { window?: unknown }).window;
Object.assign(globalThis, { window: {} });
setSampleProvider(async () => ({ json: async (prompt: string) => {
  if (prompt.includes('YOUR TASK: Open the incident')) {
    seen.add('opening');
    failures.push(...gradeLeadRoomReply('opening', golden.opening, prompt));
    if (!gradeLeadRoomReply('opening', { ...golden.opening, assessment: golden.inventedRef }, prompt).includes('unknown reference')) failures.push('opening accepted invented reference');
    return golden.opening;
  }
  if (prompt.includes('Close the incident meeting')) {
    seen.add('closing');
    failures.push(...gradeLeadRoomReply('closing', golden.closing, prompt));
    if (!gradeLeadRoomReply('closing', { ...golden.closing, summary: golden.inventedRef }, prompt).includes('unknown reference')) failures.push('closing accepted invented reference');
    return golden.closing;
  }
  if (prompt.includes('Write one advance notice per client')) {
    seen.add('comms');
    const list = prompt.match(/Clients: ([^\n]+)/)?.[1] ?? '';
    const clients = [...list.matchAll(/(?:^|; )([^ =;]+) = ([^;]+)/g)];
    const code = clients[0]?.[1] ?? '';
    const clientName = clients[0]?.[2] ?? '';
    const line = prompt.split('\n').find(l => l.includes(`(${clientName}):`)) ?? '';
    const ref = line.match(/4PL-TEST-\d+/)?.[0] ?? '';
    const reply = { say: golden.notice.say, notices: [{ client: code, subject: golden.notice.subject, body: `${ref}: ${golden.notice.body}` }] };
    failures.push(...gradeRoomNotice(reply, prompt, clients.map(c => c[1])));
    if (clients.length > 1) {
      const other = prompt.split('\n').find(l => l.includes(`(${clients[1][2]}):`))?.match(/4PL-TEST-\d+/)?.[0];
      if (other && !gradeRoomNotice({ notices: [{ ...reply.notices[0], body: other }] }, prompt, clients.map(c => c[1])).includes('wrong client shipment')) failures.push('notice accepted another client shipment');
    }
    if (!gradeRoomNotice({ notices: [{ ...reply.notices[0], body: golden.inventedRef }] }, prompt, clients.map(c => c[1])).includes('unknown reference')) failures.push('notice accepted invented reference');
    if (!gradeRoomNotice({ notices: [{ ...reply.notices[0], body: 'The margin is INR 100.' }] }, prompt, clients.map(c => c[1])).includes('financial detail')) failures.push('notice accepted internal financial details');
    return reply;
  }
  if (prompt.includes('The desks propose')) return { say: 'Review the proposals.', approve: [], cut: [] };
  return { say: 'No paid move selected.', pick: [], skip: [] };
} }));
try {
  const plan = await convene({ ...ctx, ask: (prompt, signal) => sampleJson(prompt, { signal, cache: false }) }, () => {});
  ok('lead opening, closing and client notice goldens pass through the room gateway', ['opening', 'closing', 'comms'].every(x => seen.has(x)), [...seen].join(','));
  ok('code graders reject invented references and internal client financial details', failures.length === 0, failures.join('; '));
  ok('stand-in lead and client notice reach the plan', plan.summary === golden.closing.summary && plan.notices.some(n => n.body.includes(golden.notice.body) && /4PL-TEST-\d+/.test(n.body)));
} finally { setSampleProvider(null); Object.assign(globalThis, { window: original }); }
const messages: Msg[] = [];
const rules = await convene({ ...ctx, ask: null }, m => messages.push(m));
ok('without AI the twin supplies the opening facts and the plan supplies a summary', rules.mode === 'rules' && messages.some(m => m.agent === 'twin' && !!m.text) && !!rules.summary);
ok('without AI client notices are drafted by rule without internal financial figures', rules.notices.length > 0 && messages.some(m => m.agent === 'comms' && m.byRule) && rules.notices.every(n => !/\b(margin|profit|revenue|cost)\b|₹|\bINR\b/i.test(`${n.subject} ${n.body}`)));
W.overlays = [];
done();
