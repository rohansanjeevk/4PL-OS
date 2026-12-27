// Loads go to the carriers with an agreed rate, at that rate (#1499): a rate and a carrier added by hand show up on the
// next load, a lane nobody has a rate for says so, and an invoice is checked against the card the tender named.
import { ok, done } from './_ok';
import { cardForClient, conv, legContract, marketCards, type CardState, type RateCard } from '../../src/kernel/audit';
import { legOffers, loadPrice, typedOffer, type AgreedCtx } from '../../src/kernel/agreed';
import { draftBooking, type BookingCtx } from '../../src/kernel/bookingagent';
import { sizeOnCard } from '../../src/kernel/cardsize';
import { applyLanes } from '../../src/kernel/lanes';
import { nextToTender, rankLeg, tenderEvent, type LoadState } from '../../src/kernel/orders';
import { applyReference, type CustomRef } from '../../src/kernel/ref';
import { sampleDieselWeeks } from '../../src/kernel/samplecards';
import { trialShipment } from '../../src/kernel/agreed';

const D = 864e5;
const now = Date.now();
const empty: CustomRef = { clients: [], parties: [], locations: [], lanes: [] };
applyReference({
  ...empty,
  clients: [{ id: 'ORI', name: 'Orion Foods', short: 'Orion', tier: 'standard' } as never, { id: 'ZEN', name: 'Zenith Tools', short: 'Zenith', tier: 'standard' } as never],
  parties: [{ id: 'SFX', name: 'Safe Roads', kind: 'road', code: 'SFX', feed: 'Email status' }, { id: 'OLD', name: 'Old Haulage', kind: 'road', code: 'OLD', feed: 'Email status' }],
}, true);
applyLanes([{ id: 'T-ORI', label: 'Bhiwandi to Gurugram', legs: [{ mode: 'road', from: 'BHW', to: 'GGN', transitH: 48 }], clients: ['ORI', 'ZEN', 'KES'] } as never], true);

const card = (partyId: string, base: Record<string, number>, x: Partial<RateCard> = {}, by = 'priya'): CardState => {
  const c: RateCard = { id: `rc:${partyId}:BHW:GGN`, version: 1, partyId, from: 'BHW', to: 'GGN', mode: 'road', ccy: 'INR', basis: 'trip', base, charges: [], validFrom: now - 30 * D, validTo: now + 300 * D, ...x };
  return { ...c, publishedBy: by, publishedAt: now - 30 * D, history: [], versions: [{ ...c, publishedBy: by, publishedAt: now - 30 * D }] };
};
const TRUCK = '32 ft MXL (15 t)';
const load = (clientId: string, type = TRUCK): LoadState =>
  ({ id: 'L1', ref: 'LD-1', clientId, orderIds: ['O1'], laneId: 'T-ORI', equipment: { mode: 'road', type, count: 1, utilVol: 0.5, utilWt: 0.5, label: `1 × ${type}` }, startAt: now + D, simulated: true, autopilot: false, createdAt: now, createdBy: 'priya', status: 'Planning', legs: [{ seq: 1, mode: 'road', from: 'BHW', to: 'GGN', tenders: [] }], weightKg: 8000, volumeCbm: 30, plannedDelivery: now + 3 * D, requiredAt: now + 5 * D, costInr: 0 }) as LoadState;
const ctxOf = (...cs: CardState[]): AgreedCtx => ({ rateCards: new Map(cs.map((c) => [c.id, c])), evidence: { sandbox: true, diesel: new Map(sampleDieselWeeks(now).map((d) => [d.weekStart, d as never])) }, now });
const none = new Map();
const j = (x: unknown) => JSON.stringify(x);
const ids = (xs: { partyId: string }[]) => xs.map((x) => x.partyId).join();

// ---- a carrier and a rate added by hand are what the next load is offered at
const hand = ctxOf(card('SFX', { [TRUCK]: 41_250 }));
const o = legOffers(load('ORI'), 1, none, hand);
ok('a carrier added by hand is offered the load', o.basis === 'agreed' && ids(o.ranked) === 'SFX', ids(o.ranked));
ok('at the agreed price, and it names the card', o.ranked[0].rate === 41_250 && o.ranked[0].card?.id === 'rc:SFX:BHW:GGN' && o.ranked[0].card.version === 1, j(o.ranked[0]));
ok('the usual three are on record with no price beside them', ['DLV', 'TCI', 'VRL', 'OLD'].every((p) => o.noRate.some((x) => x.partyId === p && /No agreed rate/.test(x.why))), j(o.noRate));
ok('a sample client’s load uses the agreed rate too, once there is one', ids(legOffers(load('KES'), 1, none, hand).ranked) === 'SFX');
const two = ctxOf(card('SFX', { [TRUCK]: 41_250 }), card('TCI', { [TRUCK]: 39_000 }));
ok('two agreed carriers are ranked, the cheaper first when nothing else differs', ids(legOffers(load('ORI'), 1, none, two).ranked) === 'TCI,SFX');
ok('the autopilot’s next carrier is an agreed one', nextToTender(load('ORI'), 1, none, undefined, legOffers(load('ORI'), 1, none, two).ranked)?.partyId === 'TCI');

// ---- nobody has a rate: it says so, and no price is filled in
const bare = legOffers(load('ORI'), 1, none, ctxOf());
ok('with no agreed rate nobody is offered the load at a price', bare.basis === 'none' && !bare.ranked.length && bare.noRate.length === 5, j(bare));
const p0 = loadPrice(load('ORI'), none, ctxOf());
ok('and the leg has no cost rather than a cost of nothing', p0.inr === 0 && p0.open.join() === '1');
const sample = marketCards(now).filter((c) => c.from === 'BHW' && c.to === 'GGN');
const s1 = legOffers(load('ORI'), 1, none, ctxOf(...(sample.length ? sample : [card('DLV', { '*': 1 }, {}, 'system')]).map((c) => ({ ...c, publishedBy: 'system', publishedAt: now, history: [] }) as CardState)));
ok('a sample card is made up, so it is never an agreed rate', s1.basis === 'none' && s1.noRate.some((x) => /made up/.test(x.why)), j(s1.noRate));
const past = legOffers(load('ORI'), 1, none, ctxOf(card('SFX', { [TRUCK]: 41_250 }, { validTo: now - 2 * D })));
ok('a rate that has run out is not used, and the days it held for are given', past.basis === 'none' && /holds from .* to .*, not on/.test(past.noRate.find((x) => x.partyId === 'SFX')!.why), j(past.noRate));
const other = legOffers(load('ORI'), 1, none, ctxOf(card('SFX', { '19 ft': 28_000, '22 ft': 31_000 })));
ok('a price for another size is not used, and the sizes it has are named', other.basis === 'none' && /No price for 32 ft MXL .* 19 ft, 22 ft/.test(other.noRate.find((x) => x.partyId === 'SFX')!.why), j(other.noRate));

// ---- Live prices the same way (#1513): rate cards passed, evidence not sandbox
const liveCtx = (...cs: CardState[]): AgreedCtx => ({ rateCards: new Map(cs.map((c) => [c.id, c])), evidence: { sandbox: false, diesel: new Map() }, now });
const live = legOffers(load('ORI'), 1, none, liveCtx(card('SFX', { [TRUCK]: 41_250 })));
ok('in Live a load is offered at the agreed rate, naming the card', live.basis === 'agreed' && ids(live.ranked) === 'SFX' && live.ranked[0].rate === 41_250, j(live.ranked));
const liveBare = legOffers(load('ORI'), 1, none, liveCtx());
ok('in Live with no rate card no made-up price is filled in', liveBare.basis === 'none' && !liveBare.ranked.length && liveBare.noRate.length === 5, j(liveBare));
const liveSample = legOffers(load('ORI'), 1, none, liveCtx(card('DLV', { '*': 1 }, {}, 'system')));
ok('in Live a sample card is never an agreed rate', liveSample.basis === 'none' && !liveSample.ranked.length, j(liveSample.noRate));

// ---- the practice world stays as it was
const kes = legOffers(load('KES'), 1, none, ctxOf());
const usual = rankLeg(load('KES'), 1, 8000, 30, none);
ok('a sample client with no agreed rate keeps the practice prices, marked as practice', kes.basis === 'practice' && JSON.stringify(kes.ranked) === JSON.stringify(usual) && ids(kes.noRate) === 'SFX,OLD', j(kes.noRate));
ok('with no look at the rate cards (the practice year) nothing changes', legOffers(load('ORI'), 1, none, null).basis === 'catalogue' && JSON.stringify(legOffers(load('ORI'), 1, none, null).ranked) === JSON.stringify(rankLeg(load('ORI'), 1, 8000, 30, none)));

// ---- a client's own rate is that client's alone
const orion = card('SFX', { [TRUCK]: 41_250 }, { clientId: 'ORI' });
const zen = legOffers(load('ZEN'), 1, none, ctxOf(orion));
ok('a rate agreed for one client is not offered on another client’s load', zen.basis === 'none' && /agreed for Orion Foods/.test(zen.noRate.find((x) => x.partyId === 'SFX')!.why), j(zen.noRate));
const both: CardState = { ...card('SFX', { [TRUCK]: 50_000 }, { clientId: 'ZEN', version: 2 }) };
both.versions = [...orion.versions!, ...both.versions!];
ok('two clients with their own rate on one lane each get their own', legOffers(load('ORI'), 1, none, ctxOf(both)).ranked[0].rate === 41_250 && legOffers(load('ZEN'), 1, none, ctxOf(both)).ranked[0].rate === 50_000);
const wide: CardState = { ...card('SFX', { [TRUCK]: 60_000 }, { version: 3 }) };
wide.versions = [...orion.versions!, ...wide.versions!];
ok('a rate for everybody does not replace the client’s own', cardForClient(wide, 'ORI')?.base[TRUCK] === 41_250 && cardForClient(wide, 'KES')?.base[TRUCK] === 60_000);

// ---- a typed rate is for this load alone
const typed = typedOffer(load('ORI'), 1, 'OLD', 38_500, 'INR', none);
ok('a typed rate makes an offer to a carrier with no card', typed.partyId === 'OLD' && typed.rateInr === 38_500 && !typed.card);
let said = '';
try { typedOffer(load('ORI'), 1, 'OLD', 0, 'INR', none); } catch (e) { said = (e as Error).message; }
ok('a rate of nothing is refused', /above zero/.test(said));

// ---- what the tender names is what the invoice is checked against
const extras: CardState = card('SFX', { [TRUCK]: 40_000 }, { extras: [{ code: 'TOLL', unit: 'shipment', rate: 2_000, ccy: 'INR', note: 'Fixed per trip' }, { code: 'LOADING', unit: 'shipment', rate: 1_000, ccy: 'INR', note: '' }] as never });
const cx = ctxOf(extras);
const best = legOffers(load('ORI'), 1, none, cx).ranked[0];
ok('the price offered counts the card’s fixed extras', best.rate === 43_000, j(best));
const sent = (tenderEvent(load('ORI'), 1, best, 'priya') as unknown as { tender: { card?: { version: number } } }).tender;
const booked = { ...load('ORI'), legs: [{ ...load('ORI').legs[0], accepted: { ...sent } }] } as unknown as LoadState;
const ship = trialShipment(load('ORI'), { 1: 'SFX' }, now)!;
const due = (l: LoadState, cards = cx.rateCards) => legContract(ship, 1, cards, new Map([[ship.id, l]]), { ...cx.evidence, dieselAheadFrom: now });
const sum = (c: ReturnType<typeof due>) => c.expected.reduce((a, e) => a + conv(e.amount, e.ccy, 'INR'), 0);
ok('the tender names the card', sent.card?.version === 1);
ok('so toll and loading are due once, not once in the price and once more beside it', due(booked).source === 'ratecard' && sum(due(booked)) === 43_000, j(due(booked).expected));
const plain = { ...booked, legs: [{ ...booked.legs[0], accepted: { ...sent, card: undefined } }] } as unknown as LoadState;
ok('a price a person or a bid gave is still one all-in amount', due(plain).source === 'tender' && due(plain).allIn);
const newer: CardState = { ...card('SFX', { [TRUCK]: 99_000 }, { version: 2 }), versions: [...extras.versions!, { ...card('SFX', { [TRUCK]: 99_000 }, { version: 2 }) }] };
ok('a card changed after the tender does not change what was agreed', sum(due(booked, new Map([[newer.id, newer]]))) === 43_000);

// ---- a size with no price is left unchecked
const small = new Map([['rc:SFX:BHW:GGN', card('SFX', { '19 ft': 28_000 })]]);
const un = due(load('ORI'), small);
ok('an invoice for a size with no price has nothing to be checked against, and says why', un.source === 'none' && !un.expected.some((e) => e.code === 'BASE') && un.evidenceMissing.includes('BASE') && /No price for 32 ft MXL/.test(un.missingTerms?.BASE ?? ''), j(un));
ok('a price for any size still holds', sizeOnCard({ '*': 5, '19 ft': 3 }, TRUCK) === '*' && sizeOnCard({ '19 ft': 3 }, TRUCK) === undefined && sizeOnCard({ '32 ft MXL': 4, '19 ft': 3 }, TRUCK) === '32 ft MXL');
ok('one price and no size on record is that price; several are a question', sizeOnCard({ '19 ft': 3 }, undefined) === '19 ft' && sizeOnCard({ '19 ft': 3, '22 ft': 4 }, undefined) === undefined);

// ---- the Carrier desk asks the same carriers
const desk = (c: AgreedCtx, l = load('ORI')) => draftBooking(l, { ...c, events: [], loads: new Map([[l.id, l]]), shipments: new Map(), cards: none, blocked: new Set<string>(), workspace: 'sandbox', role: 'admin', me: 'priya' } as unknown as BookingCtx)!;
ok('the Carrier desk proposes the agreed carrier at the agreed rate', desk(hand).legs[0].options.map((x) => `${x.partyId}:${x.price.kind}:${x.price.rate}`).join() === 'SFX:contract:41250', j(desk(hand).legs[0]));
ok('and proposes nobody at a made-up price for a client the team added', desk(ctxOf()).legs[0].options.length === 0 && desk(ctxOf()).legs[0].leftOut.every((x) => /no agreed rate/.test(x.why)), j(desk(ctxOf()).legs[0]));
ok('a sample client’s load is proposed as before', desk(ctxOf(), load('KES')).legs[0].options.length === 3 && desk(ctxOf(), load('KES')).legs[0].options.every((x) => x.price.kind === 'sample'));

applyReference(empty, true);
applyLanes([], true);
done();
