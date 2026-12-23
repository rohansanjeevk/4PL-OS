// ML bench, late shipment risk (#936): a row holds only what was known when the shipment is looked at, a shipment past
// its limit and not delivered counts as late, the split is by time with no outcome from the future, the same data
// trains to the same answer, the model finds a pattern that is there and is not called better when there is none.
import { ok, done } from './_ok';
import { bandOf, buildRisk, judgeRisk, lookAt, outcomeOf, rankOpen, reasons, RISK_INPUTS, riskJob, standsOut, MAX_ROWS, type RiskTable } from '../../src/kernel/mlrisk';
import { auc, fitRisk, rngOf, splitByTime } from '../../src/kernel/work/mlforest';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { RISK_FOUND, riskRows } from '../../src/kernel/metrics';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const H = 3600_000;
const D = 24 * H;
const now = Date.UTC(2026, 11, 1);
const asOfProject = (e: KernelEvent[], asOf: number) => [...project(e, now, asOf).values()][0];

// ---- the table, from simulated shipments with their full log ----
const ships: ShipmentState[] = [];
for (let i = 0; i < 260; i++) {
  const { id, plan, createdAt } = makePlan(i, 11, now, 120);
  const c = creationEvent(id, plan, createdAt);
  ships.push(project([c, ...dueEvents(project([c], now).get(id)!, new Set(), now)], now).get(id)!);
}
const t = buildRisk({ ships, now, leadD: 7, project: asOfProject });
ok('the practice book gives enough to train on', t.short === null && t.rows.length > 150, `${t.rows.length} rows, ${t.short}`);
ok('every row has a value for every input', t.rows.every((r) => r.x.length === RISK_INPUTS.length && r.x.every(Number.isFinite)));
ok('rows are in time order', t.rows.every((r, i) => !i || r.at >= t.rows[i - 1].at));
ok('a row is looked at before its outcome is known', t.rows.every((r) => r.at < r.knownAt));
const byId = new Map(ships.map((s) => [s.id, s]));
const from = (r: { sid: string }) => Math.max(byId.get(r.sid)!.createdAt, byId.get(r.sid)!.plannedEta - 7 * D);
ok('a row is looked at within a week of the planned delivery, not before creation', t.rows.every((r) => r.at >= from(r)));
const place = t.rows.map((r) => (r.at - from(r)) / (r.knownAt - from(r)));
ok('the looks are spread over that time, as open shipments are', place.some((p) => p < 0.1) && place.some((p) => p > 0.5), `${Math.min(...place)} to ${Math.max(...place)}`);
// what happens after the look must not change the row: cut each log at that moment and build again
const cut = new Map(t.rows.map((r) => [r.sid, r.at]));
const seen: number[] = [];
buildRisk({ ships, now, leadD: 7, project: (e, asOf) => (seen.push(asOf), asOfProject(e, asOf)) });
const looks = new Set(ships.map((s) => lookAt(s, 7, outcomeOf(s, now)?.knownAt ?? 0)));
ok('the log is only ever read up to the moment of the look', seen.length > 0 && seen.every((x) => looks.has(x)) && [...cut.values()].every((x) => looks.has(x)));
const later = t.rows[t.rows.length - 1];
const flipped = ships.map((s) => (s.id === later.sid ? { ...s, actualDelivery: later.late ? s.plannedEta : s.plannedEta + 60 * D } : s));
const t2 = buildRisk({ ships: flipped, now: now + 90 * D, leadD: 7, project: asOfProject });
ok('changing a shipment’s outcome does not change its own inputs', JSON.stringify(t2.rows.find((r) => r.sid === later.sid)?.x) === JSON.stringify(later.x));

// ---- the outcome ----
const one = (over: Partial<ShipmentState>) => ({ ...ships.find((s) => s.modes.includes('ocean'))!, actualDelivery: undefined, ...over }) as ShipmentState;
const due = now - 10 * D;
ok('past its limit and not delivered counts as late', outcomeOf(one({ plannedEta: due }), now)?.late === true);
ok('not past its limit yet has no outcome', outcomeOf(one({ plannedEta: now + D }), now) === null);
ok('delivered early but not past its limit has no outcome yet either', outcomeOf(one({ plannedEta: now + D, actualDelivery: now - D }), now) === null);
ok('delivered on plan is on time', outcomeOf(one({ plannedEta: due, actualDelivery: due }), now)?.late === false);
ok('an order’s required date decides when there is one', outcomeOf(one({ plannedEta: due, actualDelivery: due }), now, due - D)?.late === true);
const few = buildRisk({ ships: ships.slice(0, 20), now, leadD: 7, project: asOfProject });
ok('too little history says so', !!few.short && /at least 80/.test(few.short));
ok('no more than the newest rows are used', MAX_ROWS === 600 && t.rows.length <= MAX_ROWS);
const scoped = buildRisk({ ships, now, leadD: 7, scope: { mode: 'air' }, project: asOfProject });
ok('a mode narrows the rows', scoped.rows.length > 0 && scoped.rows.length < t.rows.length);

// ---- the split ----
const sp = splitByTime([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [2, 3, 50, 5, 6, 7, 8, 9, 10, 11], 0.3);
ok('the newest rows test and the oldest train', sp.test.join() === '7,8,9' && Math.max(...sp.train) < 7);
ok('a row whose outcome came after the test starts does not train', !sp.train.includes(2));
ok('ranking quality: perfect, reversed and tied', auc([1, 2, 3, 4], [0, 0, 1, 1]) === 1 && auc([4, 3, 2, 1], [0, 0, 1, 1]) === 0 && auc([1, 1, 1, 1], [0, 1, 0, 1]) === 0.5);

// ---- the model, on made-up tables where the truth is known ----
const made = (learnable: boolean): { t: RiskTable; m: Map<string, ShipmentState> } => {
  const r = rngOf(4);
  const m = new Map<string, ShipmentState>();
  const rows = Array.from({ length: 400 }, (_, i) => {
    const x = RISK_INPUTS.map(() => Math.round(r() * 100));
    const p = learnable ? (x[4] > 70 ? 0.9 : 0.1) : 0.35;
    m.set(`s${i}`, { ...ships[0], id: `s${i}` });
    return { sid: `s${i}`, ref: `S${i}`, at: now + i * H, knownAt: now + i * H + 1, late: r() < p, x, simple: x[0] };
  });
  return { t: { rows, open: [{ sid: 'o1', ref: 'O1', dueAt: now, simple: 0, x: RISK_INPUTS.map((_, i) => (i === 4 ? 95 : 50)) }, { sid: 'o2', ref: 'O2', dueAt: now, simple: 0, x: RISK_INPUTS.map((_, i) => (i === 4 ? 5 : 50)) }], finished: 400, late: rows.filter((x) => x.late).length, short: null }, m };
};
const good = made(true);
const [fit, again, noise] = [await fitRisk(riskJob(good.t, 1)), await fitRisk(riskJob(good.t, 1)), await fitRisk(riskJob(made(false).t, 1))];
const c = judgeRisk(good.t, fit, good.m);
ok('the same data and seed give the same answer', JSON.stringify(fit) === JSON.stringify(again));
ok('a pattern that is there is found and called better', c.change.verdict === 'better' && c.model.late > c.simple.late, JSON.stringify([c.model, c.simple]));
ok('the input behind it comes first, with its direction', fit.drivers[0].input === 4 && fit.drivers[0].sign === 1 && fit.drivers[0].weight > 0.7, JSON.stringify(fit.drivers[0]));
ok('the risky open shipment is high and the other is not', bandOf(c, 'model', fit.open[0]) === 'high' && bandOf(c, 'model', fit.open[1]) !== 'high', fit.open.join());
ok('its reason names that input', reasons(good.t, fit, good.t.open[0].x)[0] === RISK_INPUTS[4].more && reasons(good.t, fit, good.t.open[1].x).length === 0);
ok('a reassuring fact is never given as a reason', reasons(good.t, { ...fit, drivers: [{ input: 0, weight: 1, sign: -1 }] }, RISK_INPUTS.map(() => 0)).length === 0);
ok('high means more likely late than not', c.levels.model[0].least >= 0.5 && bandOf(c, 'model', 0.49) !== 'high');
const flat = made(false);
ok('with nothing to learn it is not called better', judgeRisk(flat.t, noise, flat.m).change.verdict !== 'better');
ok('bands cover every held-back shipment once', [c.levels.model, c.levels.simple].every((l) => l.reduce((a, b) => a + b.n, 0) === c.tested) && c.tested === 120);
// which way ranks the open shipments (#1269)
ok('the model ranks them when it is clearly better', c.used === 'model' && rankOpen(good.t, fit, c).every((o, i, l) => !i || l[i - 1].score >= o.score) && rankOpen(good.t, fit, c)[0].score === Math.max(...fit.open));
ok('the simple rule stays in use when it is not', judgeRisk(flat.t, noise, flat.m).used === 'simple');
const backwards = judgeRisk(good.t, { ...fit, test: fit.test.map((p) => ({ ...p, score: 1 - p.score })) }, good.m);
ok('and when the model has it backwards', backwards.change.verdict !== 'better' && backwards.used === 'simple');
const pt: RiskTable = { ...t, open: t.rows.slice(-60).map((r) => ({ sid: r.sid, ref: r.ref, dueAt: r.at, x: r.x, simple: r.simple })) }; // this book has none open
const pf = await fitRisk(riskJob(pt, 1));
const pc = judgeRisk(pt, pf, byId);
const bySimple = rankOpen(pt, pf, { ...pc, used: 'simple' });
ok('ranked by the delay showing, the longest share of what is allowed comes first', bySimple.length === 60 && bySimple.every((o, i, l) => o.score === o.simple && (!i || l[i - 1].simple >= o.simple)));
ok('a shipment with no delay is low', bySimple.every((o) => o.simple > 0 || o.band === 'low') && bySimple.some((o) => o.band !== 'low'));
const delayed = bySimple.find((o) => o.simple > 0)!;
ok('its delay is the first thing that stands out', /^running .+ behind plan, with .+ allowed$/.test(standsOut(pt, pf, { ...pc, used: 'simple' }, delayed)[0]), standsOut(pt, pf, { ...pc, used: 'simple' }, delayed).join());
const byModel = rankOpen(pt, pf, pc, 'model');
ok('either ranking can be asked for, whichever is recommended', JSON.stringify(rankOpen(pt, pf, pc, 'simple')) === JSON.stringify(bySimple) && byModel.every((o, i, l) => !i || l[i - 1].score >= o.score) && byModel.length === bySimple.length && byModel[0].score === Math.max(...pf.open));
ok('the model’s list gives the model’s reasons', byModel.every((o) => JSON.stringify(standsOut(pt, pf, { ...pc, used: 'simple' }, o, 'model')) === JSON.stringify(reasons(pt, pf, o.x))));
ok('the measure counts late shipments', RISK_FOUND.calc(riskRows([{ s: ships[0], late: true }, { s: ships[1], late: false }])).value === 0.5);
done();
