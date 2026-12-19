// Made-up rate cards and diesel prices that come with the sandbox's practice data (#430).
import { ok, done } from './_ok';
import type { KernelEvent } from '../../src/kernel/types';
import { SAMPLE_CARD_SOURCE, marketCards, matchInvoices, projectAudit, type RateCard } from '../../src/kernel/audit';
import { SAMPLE_DIESEL_SOURCE, SAMPLE_DIESEL_WEEKS, sampleSeed, type SeedInput } from '../../src/kernel/samplecards';
import { okDiesel, projectDiesel, termsErrors, weekStart } from '../../src/kernel/surcharges';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';

const NOW = Date.UTC(2026, 11, 16, 9, 0);
const D = 864e5;
const empty = (workspace: SeedInput['workspace'], extra: Partial<SeedInput> = {}): SeedInput => ({ workspace, now: NOW, cards: new Map(), dieselWeeks: new Set(), has: () => false, ...extra });
type CardEv = KernelEvent & { card: RateCard };
const cardsOf = (evs: KernelEvent[]) => evs.filter((e): e is CardEv => e.type === 'RATECARD_PUBLISHED');

// ---- Live never gets them; the sandbox does
ok('live gets no sample cards or prices', sampleSeed(empty('live')).length === 0);
const seed = sampleSeed(empty('sandbox'));
const cardEvs = cardsOf(seed);
const dieselEvs = seed.filter((e) => e.type === 'DIESEL_PRICE_SET');
ok('the sandbox gets sample cards', cardEvs.length >= 20, `${cardEvs.length}`);
ok('the sandbox gets a diesel price for each of the past weeks and this one', dieselEvs.length === SAMPLE_DIESEL_WEEKS + 1, `${dieselEvs.length}`);
ok('all of it written by system, as simulated', seed.every((e) => e.actor === 'system') && cardEvs.every((e) => e.source === 'sim'));
ok('every id is a fixed evt_sim_ id', seed.every((e) => e.id.startsWith('evt_sim_')) && new Set(seed.map((e) => e.id)).size === seed.length);

// ---- a reload adds nothing
const again = sampleSeed({ ...empty('sandbox'), now: NOW + 3 * 36e5 });
ok('seeding twice gives the same ids', again.length === seed.length && again.every((e, i) => e.id === seed[i].id));
const audit = projectAudit(seed, new Map(), new Map());
const after = (now = NOW): SeedInput => ({ workspace: 'sandbox', now, cards: audit.cards, dieselWeeks: new Set(audit.evidence.diesel.keys()), has: (id) => seed.some((e) => e.id === id) });
ok('a reload once seeded adds nothing', sampleSeed(after()).length === 0);
const nextWeek = sampleSeed(after(NOW + 7 * D));
ok('a week later only that week’s diesel price is added', nextWeek.length === 1 && nextWeek[0].type === 'DIESEL_PRICE_SET', nextWeek.map((e) => e.type).join(','));
ok('a reload by the ids alone (cards not yet projected) adds nothing', sampleSeed({ ...empty('sandbox'), has: (id) => seed.some((e) => e.id === id) }).length === 0);

// ---- every card passes the rate card checks, and is marked as sample data
ok('every card passes the rate card checks', cardEvs.every((e) => termsErrors(e.card).length === 0), cardEvs.map((e) => termsErrors(e.card).join(' ')).filter(Boolean).join(' | '));
ok('every card says it is made up', cardEvs.every((e) => e.card.source === SAMPLE_CARD_SOURCE) && /made-up|sample/i.test(SAMPLE_CARD_SOURCE));
ok('every diesel price says it is made up and is a valid week', dieselEvs.every((e) => {
  const x = e as unknown as { source: string; prices: { weekStart: number; inrPerL: number }[] };
  return x.source === SAMPLE_DIESEL_SOURCE && x.prices.every(okDiesel);
}));
const dp = projectDiesel(seed);
ok('no diesel price for a future week', [...dp.keys()].every((ws) => ws <= weekStart(NOW)) && dp.has(weekStart(NOW)));
const prices = [...dp.values()].map((p) => p.inrPerL);
ok('diesel prices move, some above and some below a clause’s base', Math.min(...prices) < 88 && Math.max(...prices) > 89.5, `${Math.min(...prices)}–${Math.max(...prices)}`);

// ---- richer cards
const cur = [...audit.cards.values()];
const road = cur.filter((c) => c.mode === 'road' && c.fuel);
const lanes = new Map<string, number[]>();
for (const c of road) lanes.set(`${c.from}-${c.to}`, [...(lanes.get(`${c.from}-${c.to}`) ?? []), c.base['*']]);
const multi = [...lanes.values()].filter((v) => v.length >= 3 && new Set(v).size === v.length);
ok('at least two Indian road lanes have three carriers at different prices', multi.length >= 2, `${multi.length}`);
ok('road cards price each truck type, open and closed, single and multi axle', road.every((c) => ['Tata 407 (2.5 t)', '20 ft SXL (7 t)', '32 ft SXL (9 t)', '32 ft MXL (15 t)', '20 ft SXL open (7 t)', '32 ft MXL open (15 t)'].every((t) => c.base[t] > 0)));
ok('the any-truck rate is the 32 ft multi axle rate, as before', road.every((c) => c.base['*'] === c.base['32 ft MXL (15 t)']));
ok('a bigger truck costs more', road.every((c) => c.base['Tata 407 (2.5 t)'] <= c.base['20 ft SXL (7 t)'] && c.base['20 ft SXL (7 t)'] <= c.base['32 ft MXL (15 t)']));
ok('Indian road cards carry a fuel clause and no flat fuel charge', road.length > 0 && road.every((c) => !c.charges.some((x) => x.code === 'FUEL')));
const codes = new Set(road.flatMap((c) => (c.extras ?? []).map((x) => x.code)));
ok('extras cover detention, loading, unloading, stops and toll', ['DETENTION', 'LOADING', 'UNLOADING', 'STOP', 'TOLL'].every((c) => codes.has(c as never)));
ok('detention has free hours', road.flatMap((c) => c.extras ?? []).filter((x) => x.code === 'DETENTION').every((x) => (x.freeH ?? 0) > 0));
const hist = cur.filter((c) => c.history.length === 2);
ok('a few cards show an older version', hist.length >= 2 && hist.every((c) => c.version === 2 && c.history[0].version === 1));
const v1 = cardEvs.filter((e) => e.card.version === 1 && hist.some((h) => h.id === e.card.id));
ok('the older version was cheaper and ended before the current one began', v1.every((e) => {
  const now = audit.cards.get(e.card.id)!;
  return e.card.base['*'] != null ? e.card.base['*'] < now.base['*'] : true;
}) && v1.every((e) => e.card.validTo < audit.cards.get(e.card.id)!.validFrom));
ok('the older road version had a flat fuel charge instead of the clause', v1.filter((e) => e.card.mode === 'road').every((e) => !e.card.fuel && e.card.charges.some((x) => x.code === 'FUEL')) && v1.some((e) => e.card.mode === 'road'));

// ---- a card someone published is left alone; the old button's plain card is upgraded once
const someId = road[0].id;
const mine = sampleSeed(empty('sandbox', { cards: new Map([[someId, { version: 1, publishedBy: 'u_fin' }]]) }));
ok('a card a person published is left alone', !cardsOf(mine).some((e) => e.card.id === someId));
const plain = sampleSeed(empty('sandbox', { cards: new Map([[someId, { version: 1, publishedBy: 'system' }]]) }));
const up = cardsOf(plain).filter((e) => e.card.id === someId);
ok('a plain card from the old button gets the richer card as its next version', up.length === 1 && up[0].card.version === 2 && !!up[0].card.fuel);
const known = new Set([weekStart(NOW)]);
ok('a week that already has a price is left alone', !sampleSeed(empty('sandbox', { dieselWeeks: known })).some((e) => e.type === 'DIESEL_PRICE_SET' && (e as unknown as { prices: { weekStart: number }[] }).prices[0].weekStart === weekStart(NOW)));

// ---- the button's cards are the same cards, one version each
const btn = marketCards(NOW);
ok('the button still gives one card per carrier and lane', new Set(btn.map((c) => c.id)).size === btn.length && btn.every((c) => c.version === 1 && termsErrors(c).length === 0));

// ---- the audit works with them: road legs get a fuel line from the sample prices
const evs: KernelEvent[] = [];
for (let i = 0; i < 80; i++) {
  const { id, plan, createdAt } = makePlan(i, 7, NOW, 60);
  plan.ref = `R${i}`;
  const c = creationEvent(id, plan, createdAt);
  evs.push(c, ...dueEvents(project([c], NOW).get(id)!, new Set(), NOW));
}
const ships = project(evs, NOW);
const m = matchInvoices(projectAudit([...evs, ...seed], ships, new Map()));
const roadLegs = [...ships.values()].flatMap((s) => s.legs.filter((l) => l.mode === 'road' && road.some((c) => c.id === `rc:${l.partyId}:${l.from}:${l.to}`)).map((l) => m.contractFor(s.id, l.seq)));
const fuelled = roadLegs.filter((c) => c.expected.some((x) => x.code === 'FUEL'));
ok('road legs on a sample card get a fuel line from the sample diesel prices', roadLegs.length > 0 && fuelled.length === roadLegs.filter((c) => !c.evidenceMissing.includes('FUEL')).length && fuelled.length > roadLegs.length / 2, `${fuelled.length}/${roadLegs.length}`);
ok('and the per-shipment extras', fuelled.every((c) => c.expected.some((x) => x.code === 'LOADING') && c.expected.some((x) => x.code === 'TOLL')));

done();
