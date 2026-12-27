// The one plan at the rates the team has agreed (#1514): every load of a client the team added is planned at exactly what its carriers
// are then asked at, an order nobody has a rate for is named and never priced, and the practice clients stay as they were. The same for
// groups that could travel together, shared loads and the target of a counter-offer.
import { ok, done } from './_ok';
import type { CardState, RateCard } from '../../src/kernel/audit';
import { agreedKey, legOffers, type AgreedCtx } from '../../src/kernel/agreed';
import { findConsolidations } from '../../src/kernel/consolidate';
import { D, H, rng } from '../../src/kernel/ids';
import { applyLanes } from '../../src/kernel/lanes';
import { projectLateness } from '../../src/kernel/lateness';
import { combineFit } from '../../src/kernel/loading';
import { buildBook, figuresOf, ruleBreaks, solveBook, type Book, type PlanInput, type PlanLoad } from '../../src/kernel/oneplan';
import { changeJob, planChange } from '../../src/kernel/planchange';
import { askJob, wishesFor } from '../../src/kernel/planwhy';
import type { LoadState, OrderState } from '../../src/kernel/orders';
import { scorecards } from '../../src/kernel/orders';
import { applyReference, type CustomRef } from '../../src/kernel/ref';
import { sampleDieselWeeks } from '../../src/kernel/samplecards';
import { findSharedLoads, sharedOffers } from '../../src/kernel/sharedloads';

const NOW = Date.UTC(2026, 11, 21, 4);
const empty: CustomRef = { clients: [], parties: [], locations: [], lanes: [] };
applyReference({
  ...empty,
  clients: [{ id: 'ORI', name: 'Orion Foods', short: 'Orion', tier: 'standard' } as never, { id: 'ZEN', name: 'Zenith Tools', short: 'Zenith', tier: 'standard' } as never],
  parties: [{ id: 'SFX', name: 'Safe Roads', kind: 'road', code: 'SFX', feed: 'Email status' }, { id: 'OLD', name: 'Old Haulage', kind: 'road', code: 'OLD', feed: 'Email status' }, { id: 'SEA', name: 'Blue Line', kind: 'ocean', code: 'SEA', feed: 'Email status' }],
}, true);
const CLIENTS = ['ORI', 'ZEN', 'KES'];
applyLanes([
  { id: 'T-GGN', label: 'Bhiwandi to Gurugram', legs: [{ mode: 'road', from: 'BHW', to: 'GGN', transitH: 48 }], clients: CLIENTS },
  { id: 'T-BLR', label: 'Bhiwandi to Bengaluru', legs: [{ mode: 'road', from: 'BHW', to: 'BLR', transitH: 40 }], clients: CLIENTS },
  { id: 'T-JEA', label: 'Jebel Ali to Gurugram', legs: [{ mode: 'ocean', from: 'AEJEA', to: 'INNSA', transitH: 120, customs: true }, { mode: 'road', from: 'INNSA', to: 'GGN', transitH: 50 }], clients: CLIENTS },
] as never, true);
const cards = scorecards([], []);
const S = '20 ft SXL (7 t)',
  L = '32 ft MXL (15 t)';
const card = (partyId: string, from: string, to: string, x: Partial<RateCard>): CardState => {
  const c = { id: `rc:${partyId}:${from}:${to}`, version: 1, partyId, from, to, mode: 'road', ccy: 'INR', basis: 'trip', base: {}, charges: [], validFrom: NOW - 30 * D, validTo: NOW + 300 * D, ...x } as RateCard;
  const by = { publishedBy: 'priya', publishedAt: NOW - 30 * D };
  return { ...c, ...by, history: [], versions: [{ ...c, ...by }] };
};
const ctxOf = (...cs: CardState[]): AgreedCtx => ({ rateCards: new Map(cs.map((c) => [c.id, c])), evidence: { sandbox: true, diesel: new Map(sampleDieselWeeks(NOW).map((d) => [d.weekStart, d as never])) }, now: NOW });
let n = 0;
const order = (clientId: string, origin: string, destination: string, kg: number, cbm: number, readyD: number, x: Partial<OrderState> = {}): OrderState => {
  const id = `O${++n}`;
  return { id, ref: `PO-${id}`, clientId, origin, destination, readyAt: NOW + readyD * D, requiredAt: NOW + (readyD + (origin === 'AEJEA' ? 16 : 6)) * D, incoterm: 'DAP', lines: [{ sku: 'BOX', description: 'Cartons', qty: 10, weightKg: kg, volumeCbm: cbm }], weightKg: kg, volumeCbm: cbm, status: 'Open', createdAt: NOW, createdBy: 'x', source: 'manual', ...x } as OrderState;
};
const input = (orders: OrderState[], agreed: AgreedCtx | null, x: Partial<PlanInput> = {}): PlanInput => ({ orders, now: NOW, cards, lateness: projectLateness([]), model: null, agreed, ...x });
/** what the carriers of a planned load are asked for, the way the screen asks them */
function asked(b: Book, l: PlanLoad, ctx: AgreedCtx): number {
  const c = b.choices[l.choice],
    r = b.routes[c.route];
  const os = l.orderIds.map((id) => b.orders.find((o) => o.id === id)!);
  const load = { id: 'X', ref: 'X', clientId: os[0].clientId, orderIds: l.orderIds, laneId: r.laneId, equipment: { mode: r.mode, type: l.unit, count: l.count, utilVol: 0, utilWt: 0, label: '' }, startAt: c.start, simulated: true, autopilot: false, createdAt: 0, createdBy: '', status: 'Planning', legs: r.legs.map((g, i) => ({ seq: i + 1, mode: g.mode, from: g.from, to: g.to, tenders: [] })), weightKg: os.reduce((a, o) => a + o.kg, 0), volumeCbm: os.reduce((a, o) => a + o.cbm, 0), plannedDelivery: 0, requiredAt: 0, costInr: 0, ...(r.trip ? { trip: { origin: r.legs[0].from, stops: r.stops.map((s) => ({ destination: s.site, orderIds: [] })), truck: l.unit, km: Math.round(r.km), by: '', at: 0 } } : {}) } as LoadState;
  return r.legs.reduce((a, _, i) => a + (legOffers(load, i + 1, cards, ctx).ranked.find((q) => q.partyId === c.parties[i])?.rateInr ?? NaN), 0);
}
const freight = (b: Book, l: PlanLoad) => figuresOf({ ...b, orders: b.orders.filter((o) => l.orderIds.includes(o.id)), commitments: [] }, [l]).freightInr;

// ---------- the plan's price is the ask, on terms of every kind ----------
let same = 0,
  loads = 0,
  broken = 0,
  foreign = 0,
  worse = 0;
const off: string[] = [];
for (let s = 1; s <= 25; s++) {
  const r = rng(s * 31);
  const pick = (lo: number, hi: number) => Math.round(lo + r() * (hi - lo));
  const ctx = ctxOf(
    card('SFX', 'BHW', 'GGN', { base: { [S]: pick(24_000, 32_000), [L]: pick(38_000, 50_000) }, charges: r() < 0.5 ? [{ code: 'TOLL', amount: pick(500, 2500), ccy: 'INR', per: 'shipment' } as never] : [] }),
    card('OLD', 'BHW', 'GGN', { basis: 'kg', base: { '*': 3 + r() * 3 }, ...(r() < 0.5 ? { fuel: { baseInrPerL: 80, stepInr: 1, pctPerStep: 0.5 } } : {}) }),
    card('TCI', 'BHW', 'BLR', { base: { [L]: pick(30_000, 45_000) }, charges: [{ code: 'HANDLING', amount: 0.4, ccy: 'INR', per: 'kg' } as never], ...(r() < 0.5 ? { clientId: 'ORI' } : {}) }),
    card('SEA', 'AEJEA', 'INNSA', { mode: 'ocean', ccy: 'USD', basis: 'container', base: { '20GP': pick(400, 700), '40HC': pick(700, 1200) }, charges: [{ code: 'THC', amount: 120, ccy: 'USD', per: 'container' } as never, { code: 'DOC', amount: 45, ccy: 'USD', per: 'shipment' } as never] }),
    card('SFX', 'INNSA', 'GGN', { base: { '*': pick(50_000, 70_000) } }),
  );
  const orders = Array.from({ length: 14 }, () => {
    const sea = r() < 0.3;
    return order(['ORI', 'ZEN', 'KES'][Math.floor(r() * 3)], sea ? 'AEJEA' : 'BHW', sea || r() < 0.6 ? 'GGN' : 'BLR', pick(700, 9000), pick(3, 28), Math.floor(r() * 5) + 1);
  });
  const built = buildBook(input(orders, ctx));
  const b = built.book;
  const p = await solveBook(built, { seconds: 3 });
  broken += ruleBreaks(b, p.loads).length + ruleBreaks(b, built.today).length;
  if (p.figures.scoreInr > p.today.figures.scoreInr + 1 || p.figures.unplaced.length) worse++;
  for (const l of [...p.loads, ...built.today]) {
    loads++;
    const plan = freight(b, l),
      ask = asked(b, l, ctx);
    // a tender is a whole number of its currency, so a dollar leg may be up to a dollar off
    if (Math.abs(plan - ask) <= 3 + (b.routes[b.choices[l.choice].route].mode === 'ocean' ? 90 : 0)) same++;
    else off.push(`${s}: ${Math.round(plan)} planned, ${Math.round(ask)} asked, ${b.choices[l.choice].id} ${l.count} × ${l.unit}`);
    const clients = new Set(l.orderIds.map((id) => b.orders.find((o) => o.id === id)!.clientId));
    const t = b.choices[l.choice].tariff;
    if (clients.size > 1 || (t && !clients.has(t))) foreign++;
  }
}
ok('every load is planned at what its carriers are asked for', loads > 250 && same === loads, `${same} of ${loads}; ${off.slice(0, 3).join('; ')}`);
ok('the plans keep every rule and are never dearer than step by step', broken === 0 && worse === 0, `${broken}, ${worse}`);
ok('no client’s orders are on a load priced at another’s rates', foreign === 0);

// ---------- no rate, no price ----------
{
  const a = order('ORI', 'BHW', 'GGN', 6000, 20, 1),
    z = order('ZEN', 'BHW', 'GGN', 6000, 20, 1),
    z2 = order('ZEN', 'BHW', 'BLR', 2000, 8, 2),
    k = order('KES', 'BHW', 'BLR', 6000, 20, 1);
  const ctx = ctxOf(card('SFX', 'BHW', 'GGN', { base: { [L]: 41_250 }, clientId: 'ORI' }));
  const built = buildBook(input([a, z, z2, k], ctx));
  const b = built.book;
  ok('orders nobody has an agreed rate for are left out and named by lane', b.noRate?.length === 2 && b.noRate[0].refs.join() === z.ref && b.noRate[1].refs.join() === z2.ref && b.orders.map((o) => o.id).join() === [a.id, k.id].join(), JSON.stringify(b.noRate));
  ok('and nothing is offered for them at any price', !b.choices.some((c) => c.tariff === 'ZEN') && !Object.keys(b.late).some((q) => q.startsWith(`${z.id}|`)));
  const p = await solveBook(built, { seconds: 3 });
  const la = p.loads.find((l) => l.orderIds.includes(a.id))!;
  ok('the client with a rate is planned at it, with its carrier', b.choices[la.choice].parties.join() === 'SFX' && freight(b, la) === 41_250 && la.unit === L, JSON.stringify(la));
  const lk = p.loads.find((l) => l.orderIds.includes(k.id))!;
  ok('a sample client with none keeps the practice price', !b.choices[lk.choice].tariff && !b.choices[lk.choice].units.some((u) => u.agreedLegs));
  ok('the plan says which prices it rests on', b.notes.some((q) => /1 of 2 orders are priced at the rates the team has agreed/.test(q)), b.notes.join(' | '));
  const none = buildBook(input([z, z2], ctx));
  const p0 = await solveBook(none, { seconds: 1 });
  ok('with no order to price there is an empty plan, not an error', !p0.loads.length && !p0.figures.unplaced.length && p0.figures.totalInr === 0 && none.book.noRate!.length === 2);
  const free = buildBook(input([a, z, z2, k], null));
  ok('with no look at the rate cards nothing changes', !free.book.noRate && free.book.orders.length === 4 && !free.book.choices.some((c) => c.tariff));
  // a sample client with a published rate is planned at it too, as its loads are offered
  const own = buildBook(input([order('KES', 'BHW', 'GGN', 6000, 20, 1)], ctxOf(card('SFX', 'BHW', 'GGN', { base: { [L]: 30_000 } })))).book;
  ok('a sample client with an agreed rate is planned at it', own.choices.some((c) => c.tariff === 'KES' && c.parties.join() === 'SFX' && c.units.find((u) => u.type === L)?.inr === 30_000));
  // a rate that has run out on the day is no rate
  const old = buildBook(input([a], ctxOf(card('SFX', 'BHW', 'GGN', { base: { [L]: 41_250 }, validTo: NOW + H })))).book;
  ok('a rate that has run out by the day it leaves is not used', old.noRate?.[0].orderIds.join() === a.id);
  ok('publishing a rate is noticed, a sample card is not', agreedKey(ctx) !== agreedKey(ctxOf()) && agreedKey(ctxOf({ ...card('SFX', 'BHW', 'GGN', {}), publishedBy: 'system' })) === agreedKey(null));

  // ---------- a question, a rule and a change on such a plan ----------
  const base = { book: b, loads: p.loads, input: input([a, z, z2, k], ctx) };
  const job = askJob(base as never, { id: 'w', kind: 'carrier', orderIds: [a.id], value: 'SFX', want: false });
  ok('a question about the plan holds the same prices', job.loads.length === p.loads.length && figuresOf(job.built.book, job.loads).freightInr === p.figures.freightInr);
  const rule = (value: string) => wishesFor(base.input, [], [{ id: `r${value}`, kind: 'carrier', clientId: 'ORI', value, want: true } as never]);
  ok('a client’s standing rule can name its agreed carrier, not one without a rate', rule('SFX').wishes[0]?.orderIds.join() === a.id && !rule('TCI').wishes.length && rule('TCI').notes.length === 1);
  const more = order('ORI', 'BHW', 'GGN', 3000, 9, 1);
  const c = changeJob({ book: b, loads: p.loads }, input([a, z, z2, k, more], ctx));
  const next = await planChange(c, { seconds: 1 });
  const lm = next.plan.loads.find((l) => l.orderIds.includes(more.id))!;
  ok('a new order joins at the agreed rate and nothing else moves', c.touched.join() === more.id && !next.moves.moved.length && lm.orderIds.includes(a.id) && freight(c.built.book, lm) === 41_250, JSON.stringify([c.touched, next.moves, lm]));
}

// ---------- a trip is not the direct road ----------
{
  const ctx = ctxOf(card('SFX', 'BHW', 'GGN', { base: { [L]: 41_250 } }), card('SFX', 'BHW', 'BLR', { base: { [L]: 39_000 } }));
  const load = { id: 'T', ref: 'T', clientId: 'ORI', orderIds: [], laneId: 'T-GGN', equipment: { mode: 'road', type: L, count: 1, utilVol: 0, utilWt: 0, label: '' }, startAt: NOW + D, legs: [{ seq: 1, mode: 'road', from: 'BHW', to: 'GGN', tenders: [] }], weightKg: 5000, volumeCbm: 20 } as unknown as LoadState;
  const trip = (stops: string[]) => ({ ...load, trip: { origin: 'BHW', stops: stops.map((destination) => ({ destination, orderIds: [] })), truck: L, km: 2000, by: '', at: 0 } }) as LoadState;
  const two = legOffers(trip(['BLR', 'GGN']), 1, cards, ctx);
  ok('a rate for the direct road is not used for a trip with several stops, and the reason says so', two.basis === 'none' && two.noRate.some((q) => q.partyId === 'SFX' && /direct road, not for a trip/.test(q.why)), JSON.stringify(two.noRate));
  ok('a trip with one stop is the direct road', legOffers(trip(['GGN']), 1, cards, ctx).ranked[0]?.rate === 41_250);
}

// ---------- groups, shared loads ----------
{
  const pair = (c: string) => [order(c, 'BHW', 'GGN', 4000, 14, 1), order(c, 'BHW', 'GGN', 4000, 14, 1)];
  const some = ctxOf(card('SFX', 'BHW', 'GGN', { base: { '*': 40_000 }, clientId: 'ORI' }));
  const g = findConsolidations([...pair('ORI'), ...pair('ZEN'), ...pair('KES')], cards, NOW, some);
  const of = (c: string) => g.find((q) => q.clientId === c)!;
  ok('two orders that become one truck save one agreed trip', of('ORI').savingInr === 40_000 && of('ORI').costTogether === 40_000 && !of('ORI').noRate);
  ok('with no agreed rate the group shows the truck it saves and no money', of('ZEN').noRate === true && of('ZEN').unitsSaved === 1 && of('ZEN').savingInr === 0 && combineFit(of('ZEN')).noRate === true);
  const size = findConsolidations([order('ORI', 'BHW', 'GGN', 6000, 25, 1), order('ORI', 'BHW', 'GGN', 6000, 25, 1)], cards, NOW, ctxOf(card('SFX', 'BHW', 'GGN', { base: { [L]: 41_250 }, clientId: 'ORI' })))[0];
  ok('with a rate for the shared truck only, its price is known and the saving is not', size.together.type === L && size.costTogether === 41_250 && size.noRate === true && size.savingInr === 0 && size.unitsSaved === 1, JSON.stringify(size));
  ok('a sample client is priced as before', of('KES').savingInr === findConsolidations(pair('KES'), cards, NOW)[0].savingInr && !of('KES').noRate);
  const mix = [order('ORI', 'BHW', 'GGN', 4000, 14, 1), order('ZEN', 'BHW', 'GGN', 4000, 14, 1)];
  const no = findSharedLoads(mix, cards, NOW, { agreed: some });
  ok('a shared load no carrier has a rate for with both clients is not offered, and says why', !no.pools.length && no.refused.some((q) => /agreed rate for both clients/.test(q.reason)), JSON.stringify(no.refused));
  const yes = findSharedLoads(mix, cards, NOW, { agreed: ctxOf(card('SFX', 'BHW', 'GGN', { base: { '*': 40_000 } })) }).pools[0];
  ok('with a rate both may use it is priced at it', yes?.costTogether === 40_000 && yes.costSeparately === 80_000);
  const asks = sharedOffers(yes, cards, NOW, ctxOf(card('SFX', 'BHW', 'GGN', { base: { '*': 40_000 } })));
  ok('and its carrier is asked at that same rate', asks.length === 1 && asks[0].partyId === 'SFX' && asks[0].rateInr === 40_000, JSON.stringify(asks));
  ok('where the rate has gone since, nobody is asked at a made-up one', sharedOffers(yes, cards, NOW, some).length === 0);
}
done();
