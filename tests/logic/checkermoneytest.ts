// The Checker on money (#1227): the wrong GST rate, the same freight on two invoices, time charged that no record shows, an
// invoice dated before the job, a promise to pay in a message. Each rule beside the ordinary cases it must leave alone.
import { ok, done } from './_ok';
import type { KernelEvent } from '../../src/kernel/types';
import { checkProposal } from '../../src/kernel/checker';
import { PARTY } from '../../src/kernel/ref';
import { weekStart } from '../../src/kernel/surcharges';
import type { Proposal } from '../../src/kernel/agents/contract';

const H = 36e5;
const D = 24 * H;
const NOW = Date.UTC(2026, 11, 20, 8);
let n = 0;
const E = (type: string, body: object, at = NOW - 5 * D, sid = '_t') => ({ id: `e${++n}`, aggregateId: sid, shipmentId: sid, type, occurredAt: at, recordedAt: at, source: 'manual', actor: 'u', ...body }) as unknown as KernelEvent;
const START = NOW - 12 * D;
type Leg = { mode: string; from: string; to: string; codes: [string, number][]; details?: object };
const ROAD: Leg = { mode: 'road', from: 'GGN', to: 'BHW', codes: [['PICKED_UP', START], ['DELIVERED', START + 2 * D]] };
const ship = (id: string, legs: Leg[], party = 'TCI') => ({ id, plan: { ref: `SHP-${id}`, refs: {}, clientId: 'KES', weightKg: 8000 }, legs: legs.map((l, i) => ({ seq: i + 1, partyId: party, details: {}, ...l, milestones: l.codes.map(([code, at]) => ({ code, plannedAt: at, act: at, locationId: l.to })) })) }) as any;
const steps = (s: any) => s.legs.flatMap((l: any) => l.milestones.map((m: any) => E('MILESTONE', { classifier: 'ACT', code: m.code, legSeq: l.seq, at: m.act, locationId: l.to }, m.act, s.id)));
const card = (x: object = {}, party = 'TCI', from = 'GGN', to = 'BHW') => E('RATECARD_PUBLISHED', { card: { id: 'c', version: 1, partyId: party, from, to, mode: 'road', ccy: 'INR', basis: 'trip', base: { '*': 100000 }, charges: [], extras: [{ code: 'DETENTION', unit: 'hour', rate: 500, ccy: 'INR', freeH: 4 }, { code: 'LOADING', unit: 'shipment', rate: 1200, ccy: 'INR' }], validFrom: NOW - 200 * D, validTo: NOW + 200 * D, ...x } }, NOW - 60 * D);
type L = [string, number, string?];
const inv = (id: string, lines: L[], x: { at?: number; ccy?: string; party?: string; date?: number } = {}) => {
  const at = x.at ?? NOW - 5 * D;
  return E('INVOICE_RECEIVED', { invoice: { id, partyId: x.party ?? 'TCI', number: `N-${id}`, date: x.date ?? at, ccy: x.ccy ?? 'INR', lines: lines.map(([code, amount, ref], i) => ({ n: i + 1, code, description: code, ref: ref ?? 'SHP-A000001', amount })), total: lines.reduce((a, l) => a + l[1], 0) } }, at);
};
const A = ship('A000001', [ROAD]);
const FX: Record<string, number> = {};
/** the faults in approving one invoice, with this in the log */
const faults = (events: KernelEvent[], id: string, ships = [A], archived?: any[]) => {
  const v = (events.find((e) => e.type === 'INVOICE_RECEIVED' && e.invoice.id === id) as any).invoice;
  const p = { id: 'p', duty: 'finance.audit', action: 'approve', target: { kind: 'invoice', id, ref: v.number }, key: 'k', title: 't', reason: 'r', evidence: [], moneyInr: v.ccy === 'INR' ? v.total : (FX[id] ?? null), contacts: 'none', simulated: true } as unknown as Proposal;
  return checkProposal(p, [E('INVOICE_APPROVED', { invoiceId: id, amount: v.total }, NOW)], { events, shipments: new Map(ships.map((s) => [s.id, s])), staging: [], ...(archived ? { archived: new Map(archived.map((s) => [s.id, s])) } : {}) }, NOW).filter((f) => !/does not say so/.test(f.why)).map((f) => f.why).join(' | ');
};
const base = [card(), ...steps(A)];
ok('an ordinary invoice has no fault', faults([...base, inv('i', [['BASE', 100000], ['LOADING', 1200], ['TAX', 101200 * 0.18]])], 'i') === '', faults([...base, inv('i', [['BASE', 100000], ['LOADING', 1200], ['TAX', 101200 * 0.18]])], 'i'));

// ---------- GST ----------
const gst = (pct: number, others: number[] = []) => faults([...base, ...others.map((o, i) => inv(`o${i}`, [['BASE', 50000, `X-${i}`], ['TAX', 500 * o, '']])), inv('i', [['BASE', 100000], ['TAX', 1000 * pct]])], 'i');
ok('5 and 18% are usual rates; 12% since September 2025, 28% and tax on the wrong base are not', [5, 18].every((r) => gst(r) === '') && [9, 12, 28].every((r) => /which is not a usual rate/.test(gst(r))), [5, 9, 12, 18, 28].map((r) => gst(r)).join(' | '));
ok('a rate this carrier has never billed is flagged', /billed at 18%. This carrier's other 3 invoices bill 5%/.test(gst(18, [5, 5, 5])));
ok('not with fewer than three others, nor once its invoices already differ', gst(18, [5, 5]) === '' && gst(18, [5, 5, 5, 18]) === '');
const rc = Object.values(PARTY).find((p) => p.reverseCharge);
PARTY.TCI.reverseCharge = true;
ok('a carrier on reverse charge bills none', /reverse charge/.test(gst(12)));
if (rc?.id !== 'TCI') delete PARTY.TCI.reverseCharge;
ok('a tax line a person accepted is left alone', !/GST/.test(faults([...base, inv('i', [['BASE', 100000], ['TAX', 28000]]), E('INVOICE_LINE_OVERRIDE', { invoiceId: 'i', line: 2, reason: 'agreed' })], 'i')));

// ---------- the same freight twice ----------
const first = inv('w', [['BASE', 100000]], { at: NOW - 9 * D });
const second = inv('i', [['BASE', 99000]]);
ok('a second waiting invoice for the same freight is flagged, even at another amount, and the first is not', /already waiting on N-w/.test(faults([...base, first, second], 'i')) && faults([...base, first, second], 'w') === '');
ok('one that replaces an invoice in dispute is not', faults([...base, first, second, E('INVOICE_DISPUTED', { invoiceId: 'w', lines: [1], amount: 1 })], 'i') === '');
const two = ship('A000001', [ROAD, { ...ROAD, from: 'BHW', to: 'GGN', codes: [['PICKED_UP', START + 3 * D], ['DELIVERED', START + 4 * D]] }]);
const legs = [card(), card({ base: { '*': 90000 } }, 'TCI', 'BHW', 'GGN'), ...steps(two), inv('w', [['BASE', 100000], ['LOADING', 1200]], { at: NOW - 6 * D }), inv('i', [['BASE', 90000], ['LOADING', 1200]])];
ok('two legs by one carrier may each carry the same small fee', faults(legs, 'i', [two]) === '', faults(legs, 'i', [two]));

// ---------- time that was charged ----------
const gate = (hours: number) => [E('DOCK_SETUP_SET', { sites: [{ site: 'BHW', freeH: 2 }] }), E('DOCK_BOOKED', { appts: [{ id: 'ap', site: 'BHW', sid: 'A000001', dock: 1, start: 0 }] }), E('DOCK_GATE', { rows: [{ apptId: 'ap', arrivedAt: START + D, releasedAt: START + D + hours * H }] })];
const held = (amount: number, extra: KernelEvent[] = []) => faults([...base, ...extra, inv('i', [['BASE', 100000], ['DETENTION', amount]])], 'i');
ok('detention with no gate record is flagged', /nothing on record shows the time/.test(held(1500)));
ok('detention at what the gate shows is not; an hour more is', held(1500, gate(7)) === '' && /7\.0 hours at the gate with 4 free/.test(held(2000, gate(7))));
ok('inside the free time nothing is due', /3\.0 hours/.test(held(500, gate(3))));
const seaLegs: Leg[] = [{ mode: 'ocean', from: 'SHA', to: 'NSA', details: { equipment: '40HC' }, codes: [['LOADED', START - 9 * D], ['DISCHARGED', START], ['AVAILABLE', START + D]] }, { ...ROAD, from: 'NSA', codes: [['PICKED_UP', START + 7 * D], ['DELIVERED', START + 8 * D]] }];
const S = ship('A000001', seaLegs, 'MAEU');
S.legs[1].partyId = 'TCI';
const seaCard = card({ mode: 'ocean', ccy: 'USD', basis: 'container', base: { '40HC': 2000 }, extras: [], demurrage: { freeDays: 4, perDay: 85, ccy: 'USD' }, detention: { freeDays: 5, perDay: 40, ccy: 'USD' } }, 'MAEU', 'SHA', 'NSA');
const sea = (code: string, amount: number, extra: KernelEvent[] = [], date?: number) => faults([seaCard, ...steps(S), ...extra, inv('i', [['BASE', 2000], [code, amount]], { party: 'MAEU', ccy: 'USD', date })], 'i', [S]);
ok('demurrage is held to the days on record', !/Line 2/.test(sea('DEMURRAGE', 255)) && /7 days on record with 4 free/.test(sea('DEMURRAGE', 340)), sea('DEMURRAGE', 255));
ok('container detention needs the day the empty came back', /nothing on record/.test(sea('DETENTION', 80)) && !/Line 2/.test(sea('DETENTION', 80, [E('CONTAINER_RETURNED', { legSeq: 1, at: START + 14 * D }, NOW, 'A000001')])));

// ---------- dates ----------
ok('a truck invoice dated before the pickup is flagged; one the same day is not', /before that leg began/.test(faults([...base, inv('i', [['BASE', 100000]], { date: START - 3 * D })], 'i')) && faults([...base, inv('i', [['BASE', 100000]], { date: START - 5 * H })], 'i') === '');
ok('ocean freight billed at booking is not', !/before that leg/.test(sea('DEMURRAGE', 255, [], START - 14 * D)) && /before that leg/.test(sea('DEMURRAGE', 255, [], START - 30 * D)));

// ---------- #1242: the diesel clause, credit notes, one charge on several lines, a card published after the job ----------
const week = (t: number) => weekStart(t);
const diesel = (inr: number, t = START) => E('DIESEL_PRICE_SET', { prices: [{ weekStart: week(t), inrPerL: inr }] }, t);
const clause = { fuel: { baseInrPerL: 86, stepInr: 1, pctPerStep: 0.5 } };
const fuel = (amount: number, more: KernelEvent[] = [diesel(90)]) => faults([card(clause), ...steps(A), ...more, inv('i', [['BASE', 100000], ['FUEL', amount]])], 'i');
ok('fuel at what the diesel clause gives is not flagged; a quarter more is', fuel(2000) === '' && /diesel ₹90 a litre that week, gives INR 2,000/.test(fuel(2500)), `${fuel(2000)} / ${fuel(2500)}`);
ok('it goes by the week of the pickup, not another week', /gives INR 0/.test(fuel(2000, [diesel(86), diesel(90, START + 8 * D)])) && fuel(2000, [diesel(86, START - 8 * D), diesel(90)]) === '');
ok('with no diesel price for that week the fuel line waits', /no diesel price is on record for the week/.test(fuel(2000, [diesel(90, START - 8 * D)])));
ok('a flat fuel charge on a card with no clause is still held to the card', faults([card({ charges: [{ code: 'FUEL', amount: 7000, ccy: 'INR', per: 'shipment' }] }), ...steps(A), inv('i', [['BASE', 100000], ['FUEL', 7000]])], 'i') === '');

const credit = faults([...base, inv('i', [['BASE', -100000], ['TAX', -12000]])], 'i');
ok('a credit note is not an invoice to pay', credit === 'N-i is a credit note for INR 1,12,000: the carrier owes it to us, so there is nothing to pay.', credit);
ok('an invoice with a credit line on it still is', faults([...base, inv('i', [['BASE', 100000], ['LOADING', -1200]])], 'i') === '', faults([...base, inv('i', [['BASE', 100000], ['LOADING', -1200]])], 'i'));

const lines = (...ls: L[]) => faults([...base, inv('i', ls)], 'i');
ok('a second freight line of another amount is flagged', /Lines 1 and 2 bill the same charge on SHP-A000001: INR 1,15,000 together, and INR 1,00,000 was agreed/.test(lines(['BASE', 100000], ['BASE', 15000])), lines(['BASE', 100000], ['BASE', 15000]));
ok('freight split over two lines that add up to the price is not', lines(['BASE', 60000], ['BASE', 40000]) === '', lines(['BASE', 60000], ['BASE', 40000]));
ok('nor is freight for each of two legs, at each leg’s price', faults([card(), card({ base: { '*': 90000 } }, 'TCI', 'BHW', 'GGN'), ...steps(two), inv('i', [['BASE', 100000], ['BASE', 90000]])], 'i', [two]) === '');
ok('nor lines a person accepted', faults([...base, inv('i', [['BASE', 100000], ['BASE', 15000]]), E('INVOICE_LINE_OVERRIDE', { invoiceId: 'i', line: 2, reason: 'agreed' })], 'i') === '');

const later = (x: object, at: number) => ({ ...card({ version: 2, ...x }), recordedAt: at }) as KernelEvent;
const billedOn = (amount: number, ...cards: KernelEvent[]) => faults([...cards, ...steps(A), inv('i', [['BASE', amount]])], 'i');
const DONE = START + 2 * D;
ok('a bill on a dearer card published after the job is flagged', /published on .*, after the job was done\. The card on record until then, v1, gives INR 1,00,000/.test(billedOn(140000, card(), later({ base: { '*': 140000 } }, DONE + D))), billedOn(140000, card(), later({ base: { '*': 140000 } }, DONE + D)));
ok('a dearer card published before the job is what was agreed', billedOn(140000, card(), later({ base: { '*': 140000 } }, START - D)) === '');
ok('a first card put on record late has nothing to be compared with, so it stands', billedOn(140000, later({ version: 1, base: { '*': 140000 } }, DONE + D)) === '');
ok('a later card at the same price or a lower one changes nothing', billedOn(100000, card(), later({}, DONE + D)) === '' && billedOn(90000, card(), later({ base: { '*': 90000 } }, DONE + D)) === '');

// ---------- the archive and the admin's tolerance ----------
ok('a late invoice for an archived shipment is read from the archive, not called unknown', faults([card(), inv('i', [['BASE', 100000]])], 'i', [], [A]) === '' && /matches no one shipment/.test(faults([card(), inv('i', [['BASE', 100000]])], 'i', [])));
const tol = E('AUDIT_TOLERANCE_SET', { tolerances: { BASE: { pct: 0.05, absInr: 5000 } }, actor: 'boss' }, NOW - 9 * D);
ok('the admin’s own tolerance is the one it uses', /rate card v1 gives/.test(faults([...base, inv('i', [['BASE', 104500]])], 'i')) && faults([...base, tol, inv('i', [['BASE', 104500]])], 'i') === '', faults([...base, tol, inv('i', [['BASE', 104500]])], 'i'));

// ---------- messages ----------
const quietLog = [...steps(A).slice(0, 1)];
const chase = (body: string, extra: KernelEvent[] = []) => {
  const c = { id: 'c', kind: 'status', shipmentId: 'A000001', legSeq: 1, partyId: 'TCI', subject: 'Status request: SHP-A000001', body: `Dear ${PARTY.TCI.name} team,\n\nPlease send the status of SHP-A000001. ${body}`, why: '' };
  const p = { id: 'p', duty: 'lead.exceptions', action: 'chase', target: { kind: 'exception', id: 'x', ref: 'SHP-A000001', shipmentId: 'A000001' }, key: 'k', title: 't', reason: 'r', evidence: [], moneyInr: 0, contacts: 'none', simulated: true } as unknown as Proposal;
  return (say: (b: string) => string = (b) => b) => checkProposal(p, [E('OUTREACH_DRAFTED', { chase: { ...c, body: say(c.body) } }, NOW, '_outreach')], { events: [...quietLog, ...extra], shipments: new Map([[A.id, A]]), staging: [] }, NOW).map((f) => f.why).join(' | ');
};
ok('an ordinary chase has no fault', chase('We have had no update since the pickup, and can take a call.')() === '', chase('We have had no update since the pickup, and can take a call.')());
ok('a promise to pay, or any amount, is flagged', ['We will pay your waiting charges.', 'Payment will be made today.', 'You will be reimbursed.', 'Please deliver at our cost.', 'The charge of INR 4,500 is fine.', 'We are happy to cover the toll.'].every((t) => /promises to pay/.test(chase(t)())));
ok('so is a greeting to another carrier', /greets another carrier/.test(chase('')((b) => b.replace(PARTY.TCI.name, PARTY.VRL.name))));
ok('and a chase about a leg whose every step has been reported', /Every step of the leg|delivered since/.test(chase('', steps(A).slice(1))()));
done();
