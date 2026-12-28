// A price per unit keeps the decimals it was agreed at (#1591), and the amounts in a recovery reminder add up as printed (#1589).
import { ok, done } from './_ok';
import { matchInvoices, projectAudit, type CardState, type InvoiceState, type LegContract, type LineMatch, type RateCard } from '../../src/kernel/audit';
import { buildPack, disputedTotal, ruleLetter } from '../../src/kernel/dispute';
import { carbonFindings, type CarbonLine } from '../../src/kernel/eucarbon';
import { caseFromFinding, indexErrors, reweighs, volumeRebates } from '../../src/kernel/findings';
import { aboutRate, exactMoney, rateMoney } from '../../src/kernel/intl';
import { casesFromInvoice, chaseDraft, type RecoveryState } from '../../src/kernel/recovery';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 20);
const T = Date.UTC(2026, 9, 5);

ok('an agreed rate keeps its decimals', rateMoney(6.35, 'INR') === '₹6.35' && rateMoney(12.3456, 'INR') === '₹12.3456' && rateMoney(12.5, 'INR') === '₹12.50' && rateMoney(1200, 'USD') === 'US$1,200' && rateMoney(84.255, 'INR') === '₹84.255');
ok('one that is worked out has paise only while they say something', aboutRate(6.3512, 'INR') === '₹6.35' && aboutRate(999.5, 'INR') === '₹999.50' && aboutRate(43_512.37, 'INR') === '₹43,512');

// ---- the example in #1591: ₹6.35 a kg × 4,200 kg
let n = 0;
const E = (x: object) => ({ id: `e${++n}`, aggregateId: '_t', shipmentId: '_t', occurredAt: n, recordedAt: n, source: 'manual', actor: 'ana', ...x }) as unknown as KernelEvent;
const ship = (id: string, weightKg: number, mode = 'road'): ShipmentState =>
  ({ id, plan: { ref: id, refs: {}, clientId: 'KES', weightKg, origin: 'GGN', destination: 'BHW' }, legs: [{ seq: 1, mode, from: 'GGN', to: 'BHW', partyId: 'TCI', details: {}, milestones: [{ code: 'PICKED_UP', plannedAt: T, act: T }, { code: 'DELIVERED', plannedAt: T + 2 * D, act: T + 2 * D }] }], actualDelivery: T + 2 * D, plannedEta: T + 2 * D, predictedEta: T + 2 * D, events: [] }) as unknown as ShipmentState;
const card: RateCard = { id: 'rc:TCI:GGN:BHW', version: 1, partyId: 'TCI', from: 'GGN', to: 'BHW', mode: 'road', ccy: 'INR', basis: 'kg', base: { '*': 6.35 }, charges: [{ code: 'DOC', amount: 450.75, ccy: 'INR', per: 'shipment' }], validFrom: 0, validTo: 8.64e15 };
const ships = new Map([['S1', ship('S1', 4200)]]);
const bill = (lines: [string, number][]) => ({ id: 'I1', number: 'N1', partyId: 'TCI', date: now, ccy: 'INR', lines: lines.map(([code, amount], i) => ({ n: i + 1, code, description: code, ref: 'S1', amount })), total: lines.reduce((a, l) => a + l[1], 0) });
const a = projectAudit([E({ type: 'RATECARD_PUBLISHED', card }), E({ type: 'INVOICE_RECEIVED', invoice: bill([['BASE', 30_000.4], ['DOC', 900]]) })], ships, new Map());
const m = matchInvoices(a);
const inv = m.invoices[0];
const pack = buildPack(inv, { shipments: ships, cards: a.cards, contractFor: m.contractFor, simulated: false });
const body = ruleLetter(pack).body;
ok('the check and the letter say ₹6.35 per kg × 4,200, payable ₹26,670', inv.matches[0].why === 'Rate card v1: ₹6.35 per kg × 4,200' && body.includes('payable ₹26,670,') && body.includes('₹6.35 per kg × 4,200'), body);
ok('a charge on the card keeps its paise', inv.matches[1].why === 'Rate card v1: ₹450.75 per shipment');
ok('the button asks for what the letter asks for', disputedTotal(inv) === pack.amount && body.includes(`Total in dispute: ${exactMoney(disputedTotal(inv), 'INR')}.`) && pack.amount === 3779.65, String(pack.amount));

// ---- the reminder adds up as printed
const paise = (x: string) => Math.round(Number(x.replace(/,/g, '')) * 100);
const all = (re: RegExp, t: string) => [...t.matchAll(re)].map((x) => x.slice(1).map(paise));
const remind = (c: object) => chaseDraft({ ...c, status: 'raised', raisedAt: now, raisedBy: 'ana', realisedInr: 0, chases: [], lastTouch: now, nextChase: null, simulated: false } as unknown as RecoveryState, now + 10 * D).body;
const asked = (t: string) => paise(/asking for ₹([\d,.]+): /.exec(t)![1]);
const fromAudit = remind(casesFromInvoice(inv, ships, { cases: [] }, now)[0]);
const pairs = all(/billed ₹([\d,.]+), contract ₹([\d,.]+)\. /g, fromAudit);
ok('from an invoice: billed less contract, line by line, is what is asked', pairs.length === 2 && pairs.reduce((x, [b, c]) => x + b - c, 0) === asked(fromAudit) && asked(fromAudit) === 377_965, fromAudit);

const lc = (amount: number, code: string): LegContract => ({ shipmentId: 'S1', legSeq: 1, partyId: 'TCI', source: 'ratecard', allIn: false, expected: [{ code, amount, ccy: 'INR', why: 'the clause' }], evidenceMissing: [], delivered: true }) as unknown as LegContract;
const line = (code: string, amount: number, x: Partial<LineMatch> = {}) => ({ n: 1, code, description: code, ref: 'S1', amount, status: 'ok', variance: 0, why: '', shipmentId: 'S1', legSeq: 1, ...x }) as LineMatch;
const got = (id: string, l: LineMatch) => ({ id, partyId: 'TCI', number: `N-${id}`, date: T + 10 * D, ccy: 'INR', lines: [l], matches: [l], total: l.amount, holds: [], status: 'Clean' }) as unknown as InvoiceState;
const state = (x: object) => new Map([[card.id, { ...card, publishedBy: 'ana', publishedAt: 0, history: [], ...x } as unknown as CardState]]);
let wrong = '';
let seen = 0;
const check = (what: string, t: string, sum: number) => {
  seen++;
  if (sum !== asked(t)) wrong ||= `${what}: ${sum} against ${asked(t)}\n${t}`;
};
for (let i = 0; i < 60; i++) {
  const due = 1000 + i * 17.137;
  const fuel = indexErrors({ ships, invoices: [got('F', line('FUEL', +(due * 1.2 + i * 0.01).toFixed(2)))], cards: state({ fuel: { baseInrPerL: 90, stepInr: 1, pctPerStep: 0.5 } }), contractFor: () => lc(due, 'FUEL'), fx: [], sandbox: false } as unknown as Parameters<typeof indexErrors>[0]);
  for (const f of fuel) {
    const t = remind(caseFromFinding(f));
    check('fuel', t, paise(/billed ₹([\d,.]+)/.exec(t)![1]) - paise(/diesel price: ₹([\d,.]+)/.exec(t)![1]));
  }
  const x = { key: `k${i}`, invoiceId: 'C', number: 'C1', date: now, ccy: 'INR', partyId: 'TCI', n: 1, scheme: 'ETS', billed: 900.35 + i * 7.77, billedInr: 0, contract: 400.1, outsideEu: false, estimate: { ok: false, why: '' }, contractWhy: 'the card', verdict: 'finding', why: '', ask: +(500.25 + i * 7.77).toFixed(2) } as unknown as CarbonLine;
  const t = remind(caseFromFinding(carbonFindings([x], false)[0]));
  const [[b, less, ask]] = all(/₹([\d,.]+) billed less ₹([\d,.]+) allowed = ₹([\d,.]+)/g, t);
  check('carbon', t, b - less === ask ? ask : NaN);
}
ok('from the fuel clause and the EU carbon check, the same', seen === 120 && !wrong, `${seen} ${wrong}`);

const many = new Map(Array.from({ length: 3 }, (_, i) => [`S${i}`, ship(`S${i}`, 1000)] as const));
const tier = volumeRebates({ ships: many, invoices: [...many.keys()].map((s, i) => got(`V${i}`, line('BASE', 6350.35 + i, { shipmentId: s, expected: 6350.35 + i }))), cards: state({ volumeTiers: { tiers: [{ from: 3, discountPct: 7.5 }] } }), contractFor: () => lc(6350, 'BASE'), sandbox: false } as unknown as Parameters<typeof volumeRebates>[0]);
const tt = tier[0] ? remind(caseFromFinding(tier[0])) : '';
const back = all(/billed ₹([\d,.]+), contract ₹[\d,.]+ less 7\.5% = ₹([\d,.]+), ₹([\d,.]+) to come back/g, tt);
ok('from a volume tier, each line and their sum', back.length === 3 && back.every(([b, d, o]) => b - d === o) && back.reduce((s, x) => s + x[2], 0) === asked(tt), tt);

const rw = reweighs({ ships: new Map([['S1', ship('S1', 512.5)]]), invoices: [got('W', { ...line('BASE', 3810), description: 'Freight 600 kg' })], sandbox: false } as unknown as Parameters<typeof reweighs>[0]);
const rt = rw[0] ? remind(caseFromFinding(rw[0])) : '';
ok('from a weight: the kilograms and the rate give the amount', rt.includes('₹3,810 for 600 kg, ₹6.35 a kg') && rt.includes('87.5 kg billed above it') && asked(rt) === Math.round(87.5 * 635), rt);
done();
