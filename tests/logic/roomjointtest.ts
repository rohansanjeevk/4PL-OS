// The ops room's own plans on made-up networks (#1592): what the moves are said to save is what the twin forecasts for the plan, and
// a plan never costs more than it avoids, whoever chose the moves, unless it says that it protects a premium client.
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
import { savingOf } from '../../src/kernel/jointmoves';
import { candidatesFor, type LeverKind } from '../../src/kernel/mitigate';
import { decisionEvents, type PlanState } from '../../src/kernel/ops';

let plans = 0, shared = 0, pairs = 0, pairsChecked = 0;
const wrong: string[] = [];
for (const SEED of [202, 303]) {
const now = Date.now(), H = 3600_000, D = 24 * H;
W.overlays = [{ id: 'simulated-strike', kind: 'Port strike', loc: 'INNSA', start: now - 2 * H, end: now + 5 * D, magnitudeH: 110, createdAt: now - 2 * H }];
resetPanel();
const panel = await buildPanel(now);
const own = new Map<string, ShipmentState>();
for (let i = 0; i < 140; i++) {
  const { id, plan, createdAt } = makePlan(i, SEED, now);
  plan.ref = `4PL-TEST-${i}`;
  const s = project([creationEvent(id, plan, createdAt), ...script(id, plan, [], W, [])].filter(e => e.recordedAt <= now), now).get(id);
  if (s) own.set(id, s);
}
const radar = computeRadar(new ObsIndex([...panel.ships, ...own.values()]), [...own.values()], now);
const incident = radar.incidents.find(i => i.loc === 'INNSA') ?? radar.incidents[0];
const model = fitSteps([...panel.ships, ...own.values()], now);
const ctx = { incident, incidents: radar.incidents, own, exceptions: [], model, cost: DEFAULT_COST, budgetInr: 1_000_000, me: 'u' };

  // Claude as a person who wants every move on the table
  const all = async (prompt: string) => {
    const ids = [...prompt.matchAll(/^- (a\d+) \|/gm)].map((m) => m[1]);
    return prompt.includes('The desks propose:') ? { say: 'All.', approve: ids } : prompt.includes('priority-discharge') || prompt.includes('priority-customs') ? { say: 'All.', pick: ids } : { summary: 'Order the moves.', notices: [], watch: [] };
  };
  for (const inc of radar.incidents.filter((i) => i.affected.length))
    for (const ask of [null, all]) {
      const p = await convene({ ...ctx, incident: inc, ask } as Parameters<typeof convene>[0], () => {});
      plans++;
      const said = savingOf(p.actions), forecast = p.forecast.exposureBase - p.forecast.exposurePlan;
      const loss = p.forecast.costInr - forecast;
      const who = `${SEED} ${inc.title} ${ask ? 'all' : 'rules'}`;
      if (Math.abs(said - forecast) > p.actions.length + 1) wrong.push(`${who}: moves say ${said}, the forecast ${forecast}`);
      if (loss > p.actions.length + 1 && !(p.actions.some((a) => a.protects) && /more than it avoids, to protect/.test(p.summary))) wrong.push(`${who}: loses ${loss} and does not say so`);
      if (p.actions.some((a) => a.avoidedInr < a.costInr && !a.protects)) wrong.push(`${who}: a move costs more than it adds`);
      const many = new Map<string, number>();
      for (const a of p.candidates ?? []) many.set(a.sid, (many.get(a.sid) ?? 0) + 1);
      shared += [...many.values()].filter((v) => v > 1).length;
      pairs += p.sets?.length ?? 0;
    }
  // the Checker reads a pair again before the room orders it alone: a fault in the first takes the second with it
  const ship = [...own.values()].find((x) => !x.actualDelivery && candidatesFor(x).length > 1);
  if (ship) {
    const [one, two] = candidatesFor(ship);
    const pair = (over: number) => ({ id: 'P', ref: 'P', incidentTitle: 'x', budgetInr: 1e6, exceptions: [], resources: [], forecast: { exposureBase: 1e6, exposurePlan: 0, costInr: one.costInr + two.costInr }, actions: [{ ...one, costInr: one.costInr + over, avoidedInr: 9e5, pBase: 0.9, pPlan: 0.2, savedH: 9, by: 'customs', reason: '' }, { ...two, avoidedInr: 1e5, pBase: 0.2, pPlan: 0, savedH: 9, by: 'carrier', reason: '', onTop: { after: [one.id], aloneInr: 9e5 } }] }) as unknown as PlanState;
    const alone = { limits: { level: 2, perActionInr: 1e6, perIncidentInr: 1e6, perDayInr: 1e6 }, earned: new Set<LeverKind>([one.kind, two.kind]), spentInr: 0, sharedLeftInr: Infinity } as unknown as Parameters<typeof decisionEvents>[7];
    const moved = (over: number) => decisionEvents(pair(over), [one.id, two.id], own, [], 'u', true, now, alone).events.filter((e) => e.type === 'MITIGATION').length;
    const sound = moved(0), faulty = moved(500);
    if (sound !== 2 || faulty !== 0) wrong.push(`${SEED}: a sound pair orders ${sound}, one whose first move is priced wrong ${faulty}`);
    pairsChecked++;
  }
  W.overlays = [];
}
ok('a pair whose first move has a fault is left to a person whole', pairsChecked > 0, String(pairsChecked));
ok('the networks have shipments with more than one move open, priced together', shared > 0 && pairs > 0, `${plans} plans, ${shared} shipments, ${pairs} sets`);
ok('every plan saves what its moves say, and none loses money unsaid', !wrong.length, wrong.join('; '));
done();
