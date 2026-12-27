// The ops room with model replies (stand-ins shaped like the live run's): the room's text names moves by
// shipment reference, never by the board's ids, and every chosen move carries its own one-line reason.
import './_clock'; // the room needs a move worth making, which depends on the sample world's date
import { ok, done } from './_ok';
import { buildPanel, resetPanel } from '../../src/kernel/panel';
import { ObsIndex, computeRadar } from '../../src/kernel/radar';
import { fitSteps, DEFAULT_COST } from '../../src/kernel/twin';
import { convene } from '../../src/kernel/ops';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { ShipmentState } from '../../src/kernel/types';

const D = 864e5,
  H = 36e5;
const now = Date.now();
W.overlays = [{ id: 't1', kind: 'Port strike', loc: 'INNSA', start: now - 2 * H, end: now + 5 * D, magnitudeH: 110, createdAt: now - 2 * H }];
resetPanel();
const p = await buildPanel(now);
const own = new Map<string, ShipmentState>();
for (let i = 0; i < 140; i++) {
  const { id, plan, createdAt } = makePlan(i, 777, now);
  plan.ref = `4PL-TEST-${i}`;
  const s = project([creationEvent(id, plan, createdAt), ...script(id, plan, [], W, [])].filter((e) => e.recordedAt <= now), now).get(id);
  if (s) own.set(id, s);
}
const radar = computeRadar(new ObsIndex([...p.ships, ...own.values()]), [...own.values()], now);
const inc = radar.incidents.find((i) => i.loc === 'INNSA') ?? radar.incidents[0];
ok('an incident to convene on', !!inc);
const M = fitSteps([...p.ships, ...own.values()], now);
const ask = async (prompt: string) => {
  if (prompt.includes('YOUR TASK: Open the incident')) return { assessment: 'Protect a1 and a2 first; a99 is not on the board.', priorities: ['a1 before the weekend'] };
  if (prompt.includes('priority-customs')) return { say: 'Pick a1, a2 and a3: each clears more exposure than its cost. Total of', pick: ['a1', 'a2', 'a3'], skip: [{ id: 'a4', why: 'a4 does nothing' }] };
  if (prompt.includes('priority-discharge')) return { say: 'Nothing worth it beyond a2.', pick: [], carrierAsk: 'Ask for berth windows for a1.' };
  if (prompt.includes('The desks propose')) return { say: 'Approve a1 and a2.', approve: ['a1', 'a2', 'a3'] };
  return { say: 'Plain notices for a1.', notices: [], summary: 'Move a1 now.', watch: [] };
};
const msgs: string[] = [];
const plan = await convene({ incident: inc, incidents: radar.incidents, own, exceptions: [], model: M, cost: DEFAULT_COST, budgetInr: 80000, me: 'u', ask }, (m) => msgs.push(m.text));
const boardIds = new Set(plan.actions.length ? ['a1', 'a2', 'a3'] : []);
const leaked = msgs.filter((t) => [...boardIds].some((id) => new RegExp(`\\b${id}\\b`).test(t)));
ok('the room chose moves', plan.actions.length > 0, String(plan.actions.length));
ok('no message names a move by its board id', leaked.length === 0, leaked.slice(0, 2).join(' | '));
ok('a move is named by its shipment reference instead', msgs.some((t) => /4PL-TEST-\d+ \(/.test(t)));
ok('an id that is not on the board is left as it was', msgs.some((t) => t.includes('a99')));
ok('each chosen move has its own complete reason with numbers', plan.actions.every((a) => /^(Customs desk|Carrier desk|By rule): avoids ₹[\d,]+ of exposure for ₹[\d,]+; late chance \d+% → \d+%$/.test(a.reason)), plan.actions.map((a) => a.reason).join(' | '));
done();
