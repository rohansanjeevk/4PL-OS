// Quotes and the sales pipeline (#121): a lane priced from its cheapest rate card and a target margin, the
// lateness estimate kept apart, the client's copy free of cost and margin, the pipeline's states, client rates
// from a won quote, and the win rate with its range.
import { ok, done } from './_ok';
import { projectQuotes, priceLane, clientCopy, ratesFromQuote, winRate, newLane, type Quote, type PricedLine } from '../../src/kernel/quote';
import type { CardState } from '../../src/kernel/audit';

let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_quote', shipmentId: '_quote', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const lane = newLane('ocean', 'INNSA', 'NLRTM', 10);
const q: Quote = { id: 'q1', number: 'Q-2612-001', clientId: 'KES', title: 'New lanes', lanes: [lane], margin: 0.2, lateCostPerDayInr: 20000, surcharge: false, validDays: 30 };
const card = (party: string, rate: number, extra: Partial<CardState> = {}): CardState => ({ id: `rc:${party}:INNSA:NLRTM`, version: 1, partyId: party, from: 'INNSA', to: 'NLRTM', mode: 'ocean', ccy: 'INR', basis: 'container', base: { '40HC': rate }, charges: [], validFrom: 0, validTo: 9e15, publishedBy: 'x', publishedAt: 0, history: [], ...extra });
const cards = new Map([card('MAEU', 100000), card('HLCU', 80000), card('CMDU', 60000, { validTo: 5 })].map((c) => [c.id, c]));
const H = 3600e3;
const leg = (party: string, lateH: number) => ({ seq: 1, partyId: party, mode: 'ocean', from: 'INNSA', to: 'NLRTM', milestones: [{ plannedAt: 1e12, act: 1e12 + lateH * H }] });
const ships = Array.from({ length: 10 }, (_, i) => ({ id: 's' + i, modes: ['ocean'], legs: [leg('HLCU', i < 5 ? 96 : 0)] })) as any;
const now = 1e12 + 10 * 864e5;
const p = priceLane(q, lane, cards, ships, now);
ok('the lowest valid rate card on the lane sets the freight cost', p.freightInr === 80000 && p.carrier === 'HLCU' && p.freightFrom === 'rate card');
ok('the price is cost divided by one minus the margin', Math.abs(p.priceInr! - 100000) < 1e-6);
ok('expected lateness comes from that carrier’s history, with a range', Math.abs(p.lateInr! - 0.5 * 4 * 20000) < 1e-6 && p.lateLo! < p.lateInr! && p.lateHi! > p.lateInr!);
ok('the lateness estimate is not added into the price', p.priceInr === p.freightInr! / 0.8 && p.surchargeInr === null);
const ps = priceLane({ ...q, surcharge: true }, lane, cards, ships, now);
ok('offered as a surcharge it is a line of its own', ps.surchargeInr === ps.lateInr && ps.priceInr === p.priceInr);
const none = priceLane(q, newLane('air', 'BOM', 'FRA', 5), cards, ships, now);
ok('no rate card and no entered cost means no price, not a guess', none.priceInr === null && none.freightFrom === 'none' && none.lateInr === null);
const entered = priceLane(q, { ...newLane('air', 'BOM', 'FRA', 5), enteredCostInr: 50000 }, cards, ships, now);
ok('an entered cost is used when no card prices the lane', entered.freightFrom === 'entered' && Math.abs(entered.priceInr! - 62500) < 1e-6);

const copy = clientCopy({ ...q, surcharge: true }, [ps], now + 30 * 864e5);
ok('the client’s copy shows the price and the surcharge', copy.includes('₹1,00,000') && copy.includes('delay-risk surcharge of ₹40,000'));
ok('the client’s copy never shows cost or margin', !copy.includes('80,000') && !/margin|cost/i.test(copy));

const lines: PricedLine[] = [p];
const drafted = E({ type: 'QUOTE_DRAFTED', quote: q });
let st = projectQuotes([drafted, E({ type: 'QUOTE_OUTCOME', quoteId: 'q1', outcome: 'won', reason: 'x' })]);
ok('a quote that was never sent cannot be won', st.get('q1')!.status === 'draft');
const sent = E({ type: 'QUOTE_SENT', quoteId: 'q1', version: 1, lines, margin: 0.2, validTo: 99 });
st = projectQuotes([drafted, sent]);
ok('approving records the version and who approved it', st.get('q1')!.status === 'sent' && st.get('q1')!.versions[0].by === 'u');
st = projectQuotes([drafted, E({ type: 'QUOTE_SENT', quoteId: 'q1', version: 1, lines: [none], margin: 0.2, validTo: 99 })]);
ok('a version with no priced lane is not recorded as sent', st.get('q1')!.status === 'draft');
st = projectQuotes([drafted, sent, E({ type: 'QUOTE_DRAFTED', quote: { ...q, margin: 0.25 } }), E({ type: 'QUOTE_SENT', quoteId: 'q1', version: 2, lines, margin: 0.25, validTo: 99 })]);
ok('a redraft keeps the earlier version', st.get('q1')!.versions.length === 2 && st.get('q1')!.margin === 0.25);
const won = [drafted, sent, E({ type: 'QUOTE_OUTCOME', quoteId: 'q1', outcome: 'won', reason: 'Accepted' })];
st = projectQuotes([...won, E({ type: 'QUOTE_OUTCOME', quoteId: 'q1', outcome: 'lost', reason: 'late' }), E({ type: 'QUOTE_DRAFTED', quote: { ...q, title: 'changed' } })]);
ok('a decided quote is closed', st.get('q1')!.status === 'won' && st.get('q1')!.title === 'New lanes');
const rates = ratesFromQuote(projectQuotes(won).get('q1')!, 500);
ok('a won quote gives the client a lane rate per priced lane', rates.length === 1 && rates[0].from === 'INNSA' && rates[0].basis === 'perShipment' && rates[0].value === 100000 && rates[0].clientId === 'KES');
ok('a prospect gets no rates until they are a client', ratesFromQuote({ ...projectQuotes(won).get('q1')!, clientId: '' }, 500).length === 0);

const mk = (id: string, o: 'won' | 'lost' | 'withdrawn') => [E({ type: 'QUOTE_DRAFTED', quote: { ...q, id } }), E({ type: 'QUOTE_SENT', quoteId: id, version: 1, lines, margin: 0.2, validTo: 9 }), E({ type: 'QUOTE_OUTCOME', quoteId: id, outcome: o, reason: '' })];
const wr = winRate(projectQuotes([...mk('a', 'won'), ...mk('b', 'lost'), ...mk('c', 'won'), ...mk('d', 'withdrawn'), E({ type: 'QUOTE_DRAFTED', quote: { ...q, id: 'e' } })]).values());
ok('win rate is won over won plus lost, with a range', wr.decided === 3 && wr.won === 2 && Math.abs(wr.rate! - 2 / 3) < 1e-9 && wr.lo! < wr.rate! && wr.hi! > wr.rate!);
ok('no rate before anything is decided', winRate([]).rate === null);
done();
