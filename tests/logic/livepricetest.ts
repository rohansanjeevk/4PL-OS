// No made-up price in Live (#1513). `quote()` is a practice formula; this test fails if a figure from it reaches a tender, the agreed
// cost, the invoice check or a dispute letter in the live workspace, by a new write or from a tender sent before it was stopped.
import { ok, done } from './_ok';
import { bookedCarriers, legOffers, loadPrice, trialShipment, typedOffer } from '../../src/kernel/agreed';
import { SAMPLE_CARD_SOURCE, matchInvoices, projectAudit, type RateCard } from '../../src/kernel/audit';
import { buildPack, ruleLetter } from '../../src/kernel/dispute';
import { applyLanes } from '../../src/kernel/lanes';
import { guardLivePrices, type LivePriceCtx } from '../../src/kernel/liveprice';
import { ORDER_EVENT_FAMILY, loadCost, projectOrders, quote, rankLeg, tenderEvent, type LoadState, type Ranked } from '../../src/kernel/orders';
import { applyReference, PARTIES } from '../../src/kernel/ref';
import { findConsolidations } from '../../src/kernel/consolidate';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Date.now();
applyReference({ clients: [{ id: 'ORI', name: 'Orion Foods', short: 'Orion', sla: 'standard' }], parties: [{ id: 'SFX', name: 'Safe Roads', kind: 'road', code: 'SFX', feed: 'Email status' }], locations: [], lanes: [] } as never, false);
applyLanes([{ id: 'T-ORI', label: 'Bhiwandi to Gurugram', legs: [{ mode: 'road', from: 'BHW', to: 'GGN', transitH: 48 }], clients: ['ORI'] } as never], false);
const TRUCK = '32 ft MXL (15 t)';
const eq = { mode: 'road' as const, type: TRUCK, count: 1, utilVol: 0.5, utilWt: 0.5, label: `1 × ${TRUCK}` };
let n = 0;
const E = (x: object, actor = 'ana', ws: string | undefined = 'live') => ({ id: `e${++n}`, aggregateId: 'L1', shipmentId: 'L1', occurredAt: now - 5 * D + n, recordedAt: now - 5 * D + n, source: 'manual', actor, ...(ws ? { ws } : {}), ...x }) as unknown as KernelEvent;
const order = (id: string) => E({ type: 'ORDER_CREATED', order: { id, ref: `PO-${id}`, clientId: 'ORI', origin: 'BHW', destination: 'GGN', readyAt: now - 4 * D, requiredAt: now + 6 * D, incoterm: 'DAP', lines: [{ sku: 'BOX', description: 'Boxes', qty: 10 }], weightKg: 8000, volumeCbm: 30, priority: 'standard' } });
const planned = E({ type: 'LOAD_PLANNED', load: { id: 'L1', ref: 'LD-1', clientId: 'ORI', orderIds: ['O1'], laneId: 'T-ORI', equipment: eq, startAt: now - 4 * D, simulated: false, autopilot: false } });
const start = [order('O1'), planned];
const none = new Map();
const card = (x: Partial<RateCard> = {}): RateCard => ({ id: 'rc:SFX:BHW:GGN', version: 1, partyId: 'SFX', from: 'BHW', to: 'GGN', mode: 'road', ccy: 'INR', basis: 'trip', base: { [TRUCK]: 41_250 }, charges: [], validFrom: now - 30 * D, validTo: now + 300 * D, ...x });
const book = (evs: KernelEvent[], ships = new Map<string, ShipmentState>(), ws: 'live' | 'sandbox' = 'live') => {
  const loads = projectOrders(evs, ships, now).loads;
  const audit = projectAudit(evs, ships, loads, undefined, ws === 'sandbox');
  const ctx: LivePriceCtx = { workspace: ws, live: ws === 'live', loads, events: evs, rateCards: audit.cards, evidence: audit.evidence, now, me: 'ana' };
  return { loads, load: loads.get('L1')!, audit, ctx };
};
const refusal = (e: KernelEvent, evs: KernelEvent[], ws: 'live' | 'sandbox' = 'live') => {
  try {
    guardLivePrices([e], () => book(evs, undefined, ws).ctx, ws);
    return '';
  } catch (x) {
    return (x as Error).message;
  }
};

// every figure the formula gives for this load, whoever would carry it
const leg = { mode: 'road' as const, from: 'BHW', to: 'GGN', transitH: 48 };
const formula = PARTIES.filter((p) => p.kind === 'road').map((p) => quote(p.id, leg, eq, 8000, 30, 'T-ORI'));
const formulaAmounts = (amounts: readonly (number | undefined)[]) => formula.filter((q) => amounts.some((amount) => amount === q.rate)).map((q) => q.rate);
// Letters contain dates and references too: only currency amounts are prices, not arbitrary digits in prose.
const letterAmounts = (text: string) => [...text.matchAll(/(?:₹|\bINR\s*)\s*(\d[\d,]*(?:\.\d+)?)/gi)].map((m) => Number(m[1].replace(/,/g, '')));
const packAmounts = (p: ReturnType<typeof buildPack>) => [p.amount, ...p.lines.flatMap((l) => [l.billed, l.payable, l.disputed])];
const asRanked = (partyId: string, over: Partial<Ranked> = {}) => ({ ...rankLeg(book(start).load, 1, 8000, 30, none, undefined, 0, undefined, [{ id: partyId }])[0], ...over });

// ---- 1. the offer and the tender
const { load, ctx } = book(start);
ok('the formula gives figures to look for', formula.length > 3 && formula.every((q) => q.rate > 1000));
const o = legOffers(load, 1, none, ctx);
ok('with no agreed rate a live load shows no price at all', o.basis === 'none' && !o.ranked.length && !formulaAmounts(o.ranked.flatMap((q) => [q.rate, q.rateInr])).length);
ok('the team’s own carrier comes first, and the ones that come with the app are marked as not theirs', o.noRate[0].partyId === 'SFX' && !o.noRate[0].listed && ['DLV', 'TCI', 'VRL'].every((p) => o.noRate.find((x) => x.partyId === p)?.listed));
ok('a live load asked about with no rate cards at hand has no price either', legOffers(load, 1, none, null).basis === 'none');
ok('a formula price cannot be sent to any carrier, by a person or by an agent', formula.every((q) => refusal(tenderEvent(load, 1, asRanked(q.partyId), 'ana'), start) && refusal(tenderEvent(load, 1, asRanked(q.partyId), 'system', 'system'), start)));
ok('nor passed off as a card’s price or as a bid', !!refusal(tenderEvent(load, 1, asRanked('SFX', { card: { id: 'rc:SFX:BHW:GGN', version: 1 } }), 'ana'), start) && !!refusal(tenderEvent(load, 1, asRanked('SFX', { priced: 'bid' }), 'ana'), start));
const typed = typedOffer(load, 1, 'SFX', 43_500.5, 'INR', none);
const sent = tenderEvent(load, 1, typed, 'ana');
ok('a typed price can, and the record says a person entered it, who and when', refusal(sent, start) === '' && sent.type === 'TENDER_SENT' && sent.tender.priced === 'typed' && sent.tender.rate === 43_500.5 && sent.actor === 'ana' && sent.recordedAt > 0);
ok('an agent cannot type one: it waits for a person, with the reason', /A person must type the price/.test(refusal(tenderEvent(load, 1, typed, 'system', 'system'), start)));
const withCard = [...start, E({ type: 'RATECARD_PUBLISHED', card: card() }, 'priya')];
const agreed = legOffers(book(withCard).load, 1, none, book(withCard).ctx);
ok('an agreed rate is offered as it was, by a person or an agent', agreed.basis === 'agreed' && agreed.ranked[0].rate === 41_250 && refusal(tenderEvent(load, 1, agreed.ranked[0], 'ana'), withCard) === '' && refusal(tenderEvent(load, 1, agreed.ranked[0], 'system', 'system'), withCard) === '');
ok('an agreed carrier at another figure is refused', !!refusal(tenderEvent(load, 1, { ...agreed.ranked[0], rate: 40_000, rateInr: 40_000 }, 'ana'), withCard));
ok('sample cards, practice bids and shared loads stay out of Live', !!refusal(E({ type: 'RATECARD_PUBLISHED', card: card({ source: SAMPLE_CARD_SOURCE }) }), start) && !!refusal(E({ type: 'SPOT_BID', bid: { id: 'b', offerId: 'o', partyId: 'SFX', rate: 1, ccy: 'INR', rateInr: 1, via: 'sample' } }), start) && !!refusal(E({ type: 'SHARED_LOAD_OFFERED', poolId: 'p', offers: [] }), start));
const offer = E({ type: 'SPOT_OFFERED', offer: { id: 'so', loadId: 'L1', legSeq: 1, partyIds: ['SFX', 'DLV'], closesAt: now + D } });
const bid = E({ type: 'SPOT_BID', bid: { id: 'b1', offerId: 'so', partyId: 'SFX', rate: 39_900, ccy: 'INR', rateInr: 39_900, via: 'manual' } });
ok('a Live bid must be manually entered by the signed-in person', !refusal(bid, start) && ['system', 'sim', 'desk:carrier', 'priya', ''].every(actor => !!refusal({ ...bid, actor } as KernelEvent, start)));
const linkBid = { ...bid, bid: { ...(bid as Extract<KernelEvent, { type: 'SPOT_BID' }>).bid, via: 'link' as const } } as KernelEvent;
ok('a practice link bid is refused in Live but still works in the sandbox', !!refusal(linkBid, start) && !refusal(linkBid, start, 'sandbox'));
ok('an old link bid cannot be used to price a Live tender', !!refusal(tenderEvent(load, 1, { ...typed, rate: 39_900, rateInr: 39_900, priced: 'bid' }, 'ana'), [...start, offer, linkBid]));
ok('a real bid is offered at what was bid, and only at that', refusal(tenderEvent(load, 1, { ...typed, rate: 39_900, rateInr: 39_900, priced: 'bid' }, 'ana'), [...start, offer, bid]) === '' && !!refusal(tenderEvent(load, 1, { ...typed, rate: 39_901, rateInr: 39_901, priced: 'bid' }, 'ana'), [...start, offer, bid]));
ok('the sandbox is not touched', formula.every((q) => refusal(tenderEvent(load, 1, asRanked(q.partyId), 'system', 'system'), start, 'sandbox') === ''));

// ---- 2. the agreed cost, the check and the letter
const accept = (t: KernelEvent) => E({ type: 'TENDER_RESPONSE', tenderId: (t as Extract<KernelEvent, { type: 'TENDER_SENT' }>).tender.id, loadId: 'L1', response: 'accepted', via: 'manual' });
const at = (t: KernelEvent, ws: string | undefined = 'live') => ({ ...t, recordedAt: now - 4.5 * D, occurredAt: now - 4.5 * D, ...(ws ? { ws } : {}), tender: { ...(t as { tender: object }).tender, expiresAt: now + D } }) as unknown as KernelEvent;
const ship = (l: LoadState, p: string): Map<string, ShipmentState> => {
  const s = trialShipment({ ...l, startAt: now - 4 * D }, { 1: p }, now - 4 * D)!;
  return new Map([['S1', { ...s, id: 'S1', plan: { ...s.plan, ref: '4PL-1', refs: { LR: 'LR-1' } } }]]);
};
const bill = E({ type: 'INVOICE_RECEIVED', invoice: { id: 'I1', number: 'INV-1', partyId: 'DLV', date: now - D, ccy: 'INR', lines: [{ n: 1, code: 'BASE', description: 'Freight', ref: '4PL-1', amount: 52_000 }, { n: 2, code: 'LOADING', description: 'Loading', ref: '4PL-1', amount: 900 }], total: 52_900 } });
const run = (t: KernelEvent, extra: KernelEvent[] = [], ws: 'live' | 'sandbox' = 'live') => {
  const evs = [...start, t, accept(t), ...extra, E({ type: 'LOAD_BOOKED', loadId: 'L1', bookedShipmentId: 'S1' }), bill].map((e) => (ws === 'live' ? e : ({ ...e, ws: undefined }) as unknown as KernelEvent));
  const ships = ship(load, 'DLV');
  const b = book(evs, ships, ws);
  const m = matchInvoices(b.audit);
  const inv = m.invoices.find((i) => i.id === 'I1')!;
  const pack = buildPack(inv, { shipments: ships, cards: b.audit.cards, contractFor: m.contractFor, simulated: false });
  return { ...b, evs, inv, contract: m.contractFor('S1', 1), pack, letter: ruleLetter(pack), price: loadPrice(b.load, none, b.ctx) };
};
const old = at(tenderEvent(load, 1, asRanked('DLV'), 'ana'));
const was = (old as Extract<KernelEvent, { type: 'TENDER_SENT' }>).tender.rate;
const a = run(old);
const otherLaneCard = card({ id: 'rc:DLV:BHW:BOM', partyId: 'DLV', to: 'BOM' });
const otherLane = book([...start, E({ type: 'RATECARD_PUBLISHED', card: otherLaneCard }, 'priya')]);
const otherLaneOffers = legOffers(otherLane.load, 1, none, otherLane.ctx);
ok('a real card on another lane makes a carrier known without supplying a price here', otherLaneOffers.basis === 'none' && otherLaneOffers.ranked.length === 0 && otherLaneOffers.noRate.some((r) => r.partyId === 'DLV' && !r.listed && /No agreed rate/.test(r.why)));
const sampleLane = book([...start, E({ type: 'RATECARD_PUBLISHED', card: { ...otherLaneCard, source: SAMPLE_CARD_SOURCE } }, 'priya')]);
ok('a practice card alone does not make a built-in carrier known in Live', legOffers(sampleLane.load, 1, none, sampleLane.ctx).noRate.some((r) => r.partyId === 'DLV' && r.listed));
const booked = bookedCarriers([a.load], true);
ok('a booked live carrier is known on another load even without a rate card', booked.has('DLV') && legOffers(load, 1, none, { ...book(start).ctx, bookedCarriers: booked }).noRate.some((r) => r.partyId === 'DLV' && !r.listed));
ok('an unbooked load or a practice booking does not make a carrier known in Live', !bookedCarriers([{ ...a.load, status: 'Covered' }], true).has('DLV') && !bookedCarriers([{ ...a.load, live: undefined }], true).has('DLV'));
ok('a tender sent before at a formula price stays on record as it was, and is called that', a.load.legs[0].accepted?.formula === true && a.load.legs[0].accepted.rate === was && a.load.status === 'Booked');
ok('its price is not an agreed cost', a.price.inr === 0 && a.price.formula.join() === '1' && loadCost(a.load, none) === 0 && a.load.costInr === 0);
ok('the invoice is not checked against it, and says why', a.contract.source === 'none' && !formulaAmounts(a.contract.expected.map((x) => x.amount)).length && !formulaAmounts(a.inv.matches.map((x) => x.expected)).length && a.inv.overbilled === 0 && /formula, not an agreement/.test(a.inv.matches[0].why), JSON.stringify(a.inv.matches));
ok('and no letter quotes it', !formulaAmounts(packAmounts(a.pack)).length && !formulaAmounts(letterAmounts(a.letter.body)).length && a.pack.lines.every((l) => l.basis?.kind !== 'tender'), a.letter.body);
const collisionPack = { ...a.pack, date: 1798346188000 };
ok('a timestamp containing a formula price is not itself a price', JSON.stringify(collisionPack).includes('83461') && formula.some((q) => q.rate === 83461) && !formulaAmounts(packAmounts(collisionPack)).length);
ok('the check still catches a formula price in a monetary field or letter', formulaAmounts(packAmounts({ ...collisionPack, amount: 83461 })).includes(83461) && formulaAmounts(letterAmounts('Billed ₹83,461.00.')).includes(83461) && !formulaAmounts(letterAmounts('Invoice 83461, timestamp 1798346188000.')).length);
ok('an agent cannot book on it; a person can', !!refusal(E({ type: 'LOAD_BOOKED', loadId: 'L1', bookedShipmentId: 'S1' }, 'system'), [...start, old, accept(old)]) && refusal(E({ type: 'LOAD_BOOKED', loadId: 'L1', bookedShipmentId: 'S1' }), [...start, old, accept(old)]) === '');
const tid = (old as Extract<KernelEvent, { type: 'TENDER_SENT' }>).tender.id;
const set = (rate: number, actor = 'ana') => E({ type: 'TENDER_PRICE_SET', tenderId: tid, loadId: 'L1', rate, ccy: 'INR', rateInr: rate }, actor);
const c = run(old, [set(47_250)]);
ok('replaced by a person, the new price is the agreed one everywhere', c.load.legs[0].accepted?.settled?.by === 'ana' && c.load.legs[0].accepted.settled.was.rate === was && c.price.inr === 47_250 && c.contract.expected[0].amount === 47_250 && c.inv.matches[0].variance === 4_750 && /47,250/.test(c.letter.body) && !formulaAmounts(letterAmounts(c.letter.body)).length);
ok('confirmed by a person, the same figure is an agreement', run(old, [set(was)]).contract.expected[0].amount === was);
ok('nobody but a person confirms', !!refusal(set(was, 'system'), start) && !!refusal(set(0), start));
const t2 = at({ ...(tenderEvent(load, 1, typedOffer(load, 1, 'DLV', 50_000, 'INR', none), 'ana') as object) } as KernelEvent);
const d = run(t2);
ok('a typed price reaches all four: tender, agreed cost, check and letter', d.price.inr === 50_000 && d.contract.source === 'tender' && d.inv.matches[0].variance === 2_000 && /50,000/.test(d.letter.body));
const sb = run(at(tenderEvent(load, 1, asRanked('DLV'), 'ana'), ''), [], 'sandbox');
ok('in the sandbox a practice tender is checked against as before', !sb.load.legs[0].accepted?.formula && sb.contract.source === 'tender' && sb.contract.expected[0].amount === was);
const awarded = at(tenderEvent(load, 1, asRanked('DLV', { rate: 39_900, rateInr: 39_900 }), 'ana'));
ok('a bid awarded in Live before tenders said so is still an agreement', !projectOrders([...start, { ...offer, recordedAt: now - 4.8 * D }, { ...E({ type: 'SPOT_AWARDED', offerId: 'so', bidId: 'b', partyId: 'DLV', rateInr: 39_900 }), recordedAt: now - 4.7 * D }, awarded] as KernelEvent[], new Map(), now).loads.get('L1')!.legs[0].tenders[0].formula);

// only the signed-in person counts as a person: not a desk, the simulator, a colleague's name or no name at all
const bidTender = tenderEvent(load, 1, { ...typed, rate: 39_900, rateInr: 39_900, priced: 'bid' }, 'ana');
const byPerson: [string, KernelEvent, KernelEvent[]][] = [
  ['a typed price', sent, start],
  ['an awarded bid', bidTender, [...start, offer, bid]],
  ['a price confirmed or replaced', set(was), [...start, old, accept(old)]],
  ['a booking on a formula price', E({ type: 'LOAD_BOOKED', loadId: 'L1', bookedShipmentId: 'S1' }), [...start, old, accept(old)]],
];
for (const [what, e, evs] of byPerson) {
  ok(`${what} is taken from the signed-in person`, refusal(e, evs) === '', refusal(e, evs));
  for (const actor of ['desk:carrier', 'system', 'sim', 'priya', '', undefined]) ok(`${what} is refused from ${actor === undefined ? 'a missing actor' : actor || 'an empty actor'}`, !!refusal({ ...e, actor } as KernelEvent, evs));
  for (const me of ['desk:carrier', 'system', 'sim', '']) {
    let refused = false;
    try { guardLivePrices([{ ...e, actor: me } as KernelEvent], () => ({ ...book(evs).ctx, me }), 'live'); } catch { refused = true; }
    ok(`${what} is refused even if the signed-in name were "${me}"`, refused);
  }
}

// ---- 3. figures only shown
const two = book([order('O1'), order('O2')]);
const os = projectOrders([order('O1'), order('O2')], new Map(), now).orders;
const groups = findConsolidations(os.values(), none, now, two.ctx);
ok('orders that could travel together show no saving in rupees without an agreed rate', groups.every((g) => g.noRate && g.savingInr === 0), JSON.stringify(groups.map((g) => [g.noRate, g.savingInr])));
ok('the new event is mapped', ORDER_EVENT_FAMILY.TENDER_PRICE_SET === 'orders');
done();
