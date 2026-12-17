// What explains a measure (#202): the fit matches worked examples, a slow port is found and the carrier
// using it is not blamed, factors that cannot be told apart are said so, and the simulator's book fits.
import { ok, done } from './_ok';
import { FACTORS, OUTCOME, fitFactors, summarize, factLines, type FactorDef, type Outcome } from '../../src/kernel/factors';
import { buildRows, transitH, type Row } from '../../src/kernel/metrics';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { rng } from '../../src/kernel/ids';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5, H = 36e5, now = Date.UTC(2026, 11, 15, 10);
const close = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

// ---------- 1. worked example: one factor with two values ----------
// group a: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 (mean 5.5); group b: 4, 6, 8, 10, 12, 14, 16, 18 (mean 11)
const stub = (id: string, g: string, y: number): Row => ({ s: {} as ShipmentState, id, onTime: true, delayH: y, costInr: null, revenueInr: null, kg: 0, co2Kg: 0, tkm: 0, exceptions: 0, mode: 'road', carrier: g, deliveredAt: now });
const A = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], B = [4, 6, 8, 10, 12, 14, 16, 18];
const two = [...A.map((y, i) => stub(`a${i}`, 'a', y)), ...B.map((y, i) => stub(`b${i}`, 'b', y))];
const byG: FactorDef = { id: 'g', name: 'Group', key: (r) => r.carrier, label: (k) => k.toUpperCase() };
const delay: Outcome = { id: 'transit', name: 'Delay', value: (r) => r.delayH, amount: (v) => `${Math.abs(v)} h`, better: 'low', missing: '' };
const mA = 5.5, mB = 11, n = 18;
const ssA = A.reduce((s, y) => s + (y - mA) ** 2, 0), ssB = B.reduce((s, y) => s + (y - mB) ** 2, 0); // 82.5 and 168
const classicSe = Math.sqrt(((ssA + ssB) / (n - 2)) * (1 / 10 + 1 / 8));
const hc1Se = Math.sqrt((n / (n - 2)) * (ssA / 100 + ssB / 64));
const c = fitFactors(two, delay, { factors: [byG], classic: true })!;
const g = c.factors[0];
const b = g.levels.find((l) => l.key === 'b')!;
ok('the effect of one two-valued factor is the difference in means', close(b.effect!, mB - mA) && b.vs === 'A' && g.levels[0].reference === true, `effect ${b.effect}`);
ok('its classic range is the textbook one', close(b.hi! - b.effect!, 1.96 * classicSe, 1e-9), `half-width ${(b.hi! - b.effect!).toFixed(4)} against ${(1.96 * classicSe).toFixed(4)}`);
const r = fitFactors(two, delay, { factors: [byG] })!.factors[0].levels.find((l) => l.key === 'b')!;
ok('its robust (HC1) range matches the worked formula', close(r.hi! - r.effect!, 1.96 * hc1Se, 1e-9) && close(r.effect!, 5.5), `half-width ${(r.hi! - r.effect!).toFixed(4)} against ${(1.96 * hc1Se).toFixed(4)}`);
ok('one factor explains all the variation it removes', close(g.share, c.r2) && close(c.r2, 1 - (ssA + ssB) / [...A, ...B].reduce((s, y) => s + (y - (55 + 88) / 18) ** 2, 0)), `R² ${c.r2.toFixed(4)}`);

// ---------- 2. worked example: two crossed factors, additive ----------
// y = 10 + 3 if X is x2, + 5 if Z is z2; each cell has 9 and 11 around its value, 10 shipments a cell, unbalanced counts
const cells: [string, string, number][] = [['x1', 'z1', 12], ['x1', 'z2', 10], ['x2', 'z1', 10], ['x2', 'z2', 8]];
const crossed: Row[] = [];
for (const [x, z, k] of cells) for (let i = 0; i < k; i++) crossed.push({ ...stub(`${x}${z}${i}`, x, 10 + (x === 'x2' ? 3 : 0) + (z === 'z2' ? 5 : 0) + (i % 2 ? 1 : -1)), mode: z as never });
const fx: FactorDef = { id: 'x', name: 'X', key: (r) => r.carrier, label: (k) => k };
const fz: FactorDef = { id: 'z', name: 'Z', key: (r) => r.mode, label: (k) => k };
const cr = fitFactors(crossed, delay, { factors: [fx, fz] })!;
const ex = cr.factors.find((f) => f.id === 'x')!.levels.find((l) => !l.reference)!, ez = cr.factors.find((f) => f.id === 'z')!.levels.find((l) => !l.reference)!;
ok('two additive factors are each recovered holding the other fixed', close(ex.effect!, ex.key === 'x2' ? 3 : -3, 1e-9) && close(ez.effect!, ez.key === 'z2' ? 5 : -5, 1e-9), `X ${ex.key} ${ex.effect?.toFixed(6)}, Z ${ez.key} ${ez.effect?.toFixed(6)}`);
ok('the larger effect ranks first and both are clear', cr.factors[0].id === 'z' && ex.clear === true && ez.clear === true);

// ---------- 3. a slow port, and a carrier that mostly uses it ----------
// Four ocean carriers bring goods from three ports into three Indian ports. Chennai port is slow: shipments
// through it are on time 45% of the time against 85% elsewhere. Hapag-Lloyd sends 70% of its shipments there,
// the others 15%; the carrier itself has no effect at all.
const rand = rng(202);
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const ship = (i: number, carrier: string, from: string, to: string, site: string, pickupAt: number, bookedAt: number, kg: number, late: boolean): Row => {
  const deliveredAt = pickupAt + 20 * D + (late ? 4 * D : 0);
  const s = {
    id: `s${i}`,
    createdAt: bookedAt,
    plannedEta: pickupAt + 20 * D,
    actualDelivery: deliveredAt,
    plan: { origin: from, destination: site, clientId: 'C1', weightKg: kg },
    legs: [{ seq: 1, mode: 'ocean', partyId: carrier, from, to, milestones: [{ code: 'DEP', plannedAt: pickupAt, act: pickupAt + 2 * H, locationId: from }] }],
  } as unknown as ShipmentState;
  return { s, id: s.id, onTime: !late, delayH: late ? 96 : 0, costInr: 50_000 + kg * 3, revenueInr: null, kg, co2Kg: 0, tkm: 0, exceptions: 0, mode: 'ocean', carrier, deliveredAt };
};
const carriers = ['MAEU', 'HLCU', 'CMDU', 'ONEY'];
const book: Row[] = [];
for (let i = 0; i < 1600; i++) {
  const carrier = carriers[i % 4];
  const to = rand() < (carrier === 'HLCU' ? 0.7 : 0.15) ? 'INMAA' : pick(['INNSA', 'INMUN']);
  const pickupAt = now - 60 * D + Math.floor(rand() * 40) * D;
  const late = rand() > (to === 'INMAA' ? 0.45 : 0.85);
  book.push(ship(i, carrier, pick(['CNSHA', 'SGSIN', 'AEJEA']), to, pick(['BHW', 'GGN']), pickupAt, pickupAt - (1 + rand() * 20) * D, 500 + rand() * 20000, late));
}
const share = (rs: Row[]) => rs.filter((x) => x.onTime).length / rs.length;
const hl = book.filter((x) => x.carrier === 'HLCU'), others = book.filter((x) => x.carrier !== 'HLCU');
ok('raw figures blame the carrier: Hapag-Lloyd is on time far less often', share(others) - share(hl) > 0.15, `Hapag-Lloyd ${(share(hl) * 100).toFixed(0)}%, others ${(share(others) * 100).toFixed(0)}%`);
const fit = fitFactors(book, OUTCOME.onTime)!;
const top = fit.factors[0];
const maa = top.levels.find((l) => l.key === 'INMAA')!;
ok('the arrival port ranks first', top.id === 'toPort', fit.factors.map((f) => `${f.name} ${(f.share * 100).toFixed(1)}%`).join(', '));
ok('the slow port\'s range excludes zero, on the late side', maa.effect! < 0 && maa.hi! < 0 && maa.clear === true, `${maa.label}: ${(maa.effect! * 100).toFixed(1)} points (${(maa.lo! * 100).toFixed(1)} to ${(maa.hi! * 100).toFixed(1)}) against ${maa.vs}`);
ok('the effect is near the 40 points built in', Math.abs(maa.effect! + 0.4) < 0.08);
const hlcu = fit.factors.find((f) => f.id === 'carrier')!.levels.find((l) => l.key === 'HLCU')!;
ok('the carrier using it is not blamed: its range includes zero', hlcu.reference === true || (hlcu.lo! < 0 && hlcu.hi! > 0), `${hlcu.label}: ${hlcu.effect == null ? 'reference' : `${(hlcu.effect * 100).toFixed(1)} points (${(hlcu.lo! * 100).toFixed(1)} to ${(hlcu.hi! * 100).toFixed(1)})`}`);
const words = summarize(fit);
ok('the summary says late more because of the port than the carrier', /explained most by arrival port/.test(words) && /late more because of the arrival port than the carrier/.test(words) && words.includes('Chennai port'), words);
ok('a factor with one value is left out and said so', fit.leftOut.some((l) => l.name === 'Mode' && /same value/.test(l.reason)) && !fit.factors.some((f) => f.id === 'mode'));
ok('the fact lines for Claude carry the figures and say the data is simulated', factLines(fit, true).some((l) => l.includes('simulated')) && factLines(fit, true).some((l) => l.startsWith('Arrival port')));
const costFit = fitFactors(book, OUTCOME.cost)!;
ok('cost per shipment is explained by order size', costFit.factors[0].id === 'size' && costFit.outcome.internal === true, costFit.factors.slice(0, 3).map((f) => f.name).join(', '));

// ---------- 4. factors that cannot be told apart ----------
// each carrier runs one mode: mode adds nothing once carrier is in, and carriers compare only within their mode
const tangled: Row[] = [];
const cm: Record<string, string> = { c1: 'm1', c2: 'm1', c3: 'm2', c4: 'm2' };
for (let i = 0; i < 160; i++) {
  const cc = ['c1', 'c1', 'c2', 'c3', 'c4'][i % 5];
  tangled.push({ ...stub(`t${i}`, cc, (cm[cc] === 'm2' ? 30 : 10) + (cc === 'c4' ? 6 : 0) + (i % 3)), mode: cm[cc] as never });
}
const fm: FactorDef = { id: 'mode', name: 'Mode', key: (r) => r.mode, label: (k) => k };
const tf = fitFactors(tangled, delay, { factors: [{ ...fx, id: 'carrier', name: 'Carrier' }, fm] })!;
const tm = tf.factors.find((f) => f.id === 'mode')!;
const c4 = tf.factors.find((f) => f.id === 'carrier')!.levels.find((l) => l.key === 'c4')!;
const finite = tf.factors.every((f) => Number.isFinite(f.share) && f.levels.every((l) => l.effect == null || (Number.isFinite(l.effect) && Number.isFinite(l.lo!) && Number.isFinite(l.hi!))));
ok('mode cannot be told apart from carrier, and nothing is NaN', tm.apartFrom === 'Carrier' && tm.share < 1e-9 && finite);
ok('a carrier is compared within its own mode', c4.vs === 'c3' && Math.abs(c4.effect! - 6) < 0.2, `c4 ${c4.effect} against ${c4.vs}`);

// ---------- 5. rare values are pooled ----------
const rare = [...two, stub('z1', 'z', 3), stub('z2', 'z', 4)];
const pf = fitFactors(rare, delay, { factors: [byG] })!;
ok('values with fewer than 8 shipments are pooled as other and said so', pf.leftOut.some((l) => /1 value with fewer than 8 shipments pooled as other \(2 shipments\)/.test(l.reason)) && pf.factors[0].levels.some((l) => l.key === '_other'));
ok('too few shipments to fit gives nothing', fitFactors(two.slice(0, 10), delay, { factors: [byG] }) === null);

// ---------- 6. the simulator's book ----------
const events: KernelEvent[] = [];
for (let i = 0; i < 400; i++) {
  const { id, plan, createdAt } = makePlan(i, 2020, now, 120);
  const ce = creationEvent(id, plan, createdAt);
  events.push(ce);
  let st = project([ce], now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    events.push(...due);
    st = project(events.filter((e) => e.shipmentId === id), now).get(id)!;
  }
}
events.sort((a, b) => a.recordedAt - b.recordedAt);
const ships = project(events, now);
const none = () => ({ source: 'none', expected: [] }) as never;
const rows = buildRows({ from: now - 120 * D, to: now }, ships.values(), deriveExceptions(ships, events, now), none, new Map(), new Map());
const sim = fitFactors(rows, OUTCOME.onTime)!;
const tr = fitFactors(rows, OUTCOME.transit);
const simFinite = sim && sim.factors.every((f) => Number.isFinite(f.share) && f.levels.every((l) => l.effect == null || Number.isFinite(l.effect)));
ok('the simulator\'s delivered shipments fit with finite figures', !!simFinite && sim.factors.length >= 4 && sim.r2 >= 0 && sim.r2 <= 1, `${rows.length} delivered, ${sim?.factors.length} factors, R² ${sim?.r2.toFixed(3)}; ${summarize(sim!)}`);
ok('mode cannot be told apart from carrier on the simulator\'s book', sim.factors.find((f) => f.id === 'mode')?.apartFrom === 'Carrier');
ok('transit time is the one definition: delivery minus the first recorded step', !!tr && rows.filter((x) => transitH(x.s) != null).length === tr.n && rows.every((x) => transitH(x.s) == null || transitH(x.s)! > 0));
ok('all eight factors are offered', FACTORS.length === 8);

done();
