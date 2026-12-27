// Money (#338): which charge code an invoice line gets, currency conversion from finance's rates, what is
// accrued against a delivered leg, the contract cost of a shipment, the range on a median, and the client's
// Excel download (live shipments of that client only, no money columns).
import { ok, done } from './_ok';
import { accruals, accruedTotal, chargeFromText, conv, type ChargeCode, type InvoiceState, type LegContract } from '../../src/kernel/audit';
import { FX_SAMPLE, fxFromEvents, fxRate, setFx, toInr } from '../../src/kernel/orders';
import { contractCostInr, medianRange } from '../../src/kernel/metrics';
import { portalSheet } from '../../src/kernel/portal';
import { exportColumns } from '../../src/kernel/sheets';
import { project } from '../../src/kernel/projector';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5,
  now = Date.UTC(2026, 11, 15, 10);

// ---------- charge codes from an invoice line's words ----------
const codes: [string, ChargeCode][] = [
  ['IGST 18%', 'TAX'],
  ['VAT', 'TAX'],
  ['Port storage', 'DEMURRAGE'],
  ['Storage at port', 'DEMURRAGE'],
  ['Demurrage 3 days', 'DEMURRAGE'],
  ['Container detention', 'DETENTION'],
  ['Warehouse storage', 'STORAGE'],
  ['Airport storage', 'STORAGE'],
  ['Transport storage', 'STORAGE'],
  ['Bunker adjustment (BAF)', 'FUEL'],
  ['Fuel surcharge', 'FUEL'],
  ['Terminal handling', 'THC'],
  ['THC', 'THC'],
  ['Delivery order', 'DO'],
  ['D.O. fee', 'DO'],
  ['Documentation fee', 'DOC'],
  ['Doc fee', 'DOC'],
  ['B/L fee', 'DOC'],
  ['Ocean freight', 'BASE'],
  ['Air freight', 'BASE'],
  ['Airfreight', 'BASE'],
  ['Line haul', 'BASE'],
  ['Inland haulage', 'BASE'],
  ['Base rate', 'BASE'],
  ['Repair charges', 'OTHER'],
  ['Chair rental', 'OTHER'],
  ['Database fee', 'OTHER'],
  ['Dock handling', 'OTHER'],
  ['Customs clearance', 'OTHER'],
];
const wrong = codes.filter(([t, c]) => chargeFromText(t) !== c).map(([t, c]) => `${t}: ${chargeFromText(t)} not ${c}`);
ok('each invoice line gets the right charge code', wrong.length === 0, wrong.join('; '));
ok('a word hidden inside a longer one is not a charge: "repair" is not air freight', chargeFromText('Repair charges') !== 'BASE');
ok('airport storage is storage, not port demurrage', chargeFromText('Airport storage') === 'STORAGE');

// ---------- FX ----------
ok('with no finance rates, the sample rates apply', fxRate('USD') === FX_SAMPLE.USD && fxRate('INR') === 1);
const fxEvents = [
  { type: 'FX_RATE_SET', ccy: 'USD', rate: 83 },
  { type: 'SHIPMENT_CREATED' },
  { type: 'FX_RATE_SET', ccy: 'USD', rate: 86 },
  { type: 'FX_RATE_SET', ccy: 'EUR', rate: 0 },
  { type: 'FX_RATE_SET', ccy: 'EUR', rate: -5 },
];
const fx = fxFromEvents(fxEvents);
ok("finance's latest rate wins", fx.USD === 86, JSON.stringify(fx));
ok('a zero or negative rate is ignored', fx.EUR === undefined, JSON.stringify(fx));
setFx(fx);
ok('a finance rate converts to rupees', toInr(10, 'USD') === 860 && toInr(5, 'INR') === 5);
ok('a currency finance did not set keeps its sample rate', fxRate('EUR') === FX_SAMPLE.EUR);
ok('conversion between two foreign currencies goes through rupees', Math.abs(conv(100, 'USD', 'EUR') - (100 * 86) / FX_SAMPLE.EUR) < 1e-9 && conv(42, 'EUR', 'EUR') === 42);
setFx({});
ok('setting rates again starts from the sample rates, so an old rate does not linger', fxRate('USD') === FX_SAMPLE.USD);

// ---------- contract cost and accruals ----------
const ship = (id: string, legs: { seq: number; partyId: string; acts: (number | undefined)[] }[]): ShipmentState =>
  ({
    id,
    predictedEta: Date.UTC(2026, 10, 20),
    legs: legs.map((l) => ({ seq: l.seq, partyId: l.partyId, milestones: l.acts.map((act, i) => ({ code: `M${i}`, plannedAt: 0, act })) })),
  }) as unknown as ShipmentState;
const contract = (sid: string, seq: number, source: LegContract['source'], expected: LegContract['expected']): LegContract => ({ shipmentId: sid, legSeq: seq, partyId: 'P', source, allIn: false, expected, evidenceMissing: [], delivered: true });
const A = ship('A', [
  { seq: 1, partyId: 'P1', acts: [Date.UTC(2026, 10, 2), Date.UTC(2026, 10, 30, 12)] },
  { seq: 2, partyId: 'P2', acts: [Date.UTC(2026, 11, 1), undefined] },
  { seq: 3, partyId: 'P3', acts: [undefined, undefined] },
]);
const B = ship('B', [{ seq: 1, partyId: 'P4', acts: [Date.UTC(2026, 10, 3), Date.UTC(2026, 10, 4)] }]);
const terms: Record<string, LegContract> = {
  'A|1': contract('A', 1, 'ratecard', [{ code: 'BASE', amount: 1000, ccy: 'USD', why: '' }, { code: 'THC', amount: 7800, ccy: 'INR', why: '' }]),
  'A|2': contract('A', 2, 'tender', [{ code: 'BASE', amount: 20000, ccy: 'INR', why: '' }]),
  'A|3': contract('A', 3, 'ratecard', [{ code: 'BASE', amount: 5000, ccy: 'INR', why: '' }]),
  'B|1': contract('B', 1, 'none', []),
};
const contractFor = (sid: string, seq: number) => terms[`${sid}|${seq}`];
const costA = contractCostInr(A, contractFor);
ok('contract cost adds every priced leg, in rupees at the current rate', costA === 1000 * FX_SAMPLE.USD + 7800 + 20000 + 5000, String(costA));
ok('a shipment with no priced leg has no contract cost (null, not zero)', contractCostInr(B, contractFor) === null);

const inv = (status: InvoiceState['status'], ccy: InvoiceState['ccy'], amount: number, sid = 'A', legSeq = 1) => ({ status, ccy, matches: [{ shipmentId: sid, legSeq, amount }] }) as unknown as InvoiceState;
const rows = accruals(new Map([['A', A], ['B', B]]), contractFor, [inv('Approved', 'USD', 500), inv('Exported', 'INR', 7800), inv('Review', 'INR', 99999), inv('Disputed', 'INR', 99999, 'A', 2)]);
const r1 = rows.find((r) => r.shipmentId === 'A' && r.legSeq === 1);
const r2 = rows.find((r) => r.shipmentId === 'A' && r.legSeq === 2);
ok('a leg with no recorded step is not accrued yet', !rows.some((r) => r.legSeq === 3), JSON.stringify(rows.map((r) => r.legSeq)));
ok('a leg with no contract is not accrued', !rows.some((r) => r.shipmentId === 'B'));
ok('the accrual is the expected cost in rupees', r1?.expectedInr === 1000 * FX_SAMPLE.USD + 7800 && r2?.expectedInr === 20000, JSON.stringify(rows));
ok('only approved or exported invoices count as invoiced, converted to rupees', r1?.invoicedInr === 500 * FX_SAMPLE.USD + 7800 && r1.state === 'invoiced', JSON.stringify(r1));
ok('an invoice under review or disputed leaves the leg to accrue', r2?.invoicedInr === 0 && r2.state === 'accrue', JSON.stringify(r2));
ok('the total with no approved invoice holds only the legs still to accrue, moving ones too (#1425)', accruedTotal(rows) === 20000, String(accruedTotal(rows)));
ok('an undelivered leg accrues in the month of the predicted arrival', r2?.month === '2026-11', r2?.month);

// ---------- the range on a median ----------
const ten = Array.from({ length: 10 }, (_, i) => i + 1);
ok('fewer than 6 values give no range', medianRange([1, 2, 3, 4, 5]) === null);
const mr = medianRange(ten);
ok('the range on a median of 10 sorted values runs from the 2nd to the 10th', mr?.[0] === 2 && mr?.[1] === 10, JSON.stringify(mr));
const big = Array.from({ length: 400 }, (_, i) => i);
const br = medianRange(big)!;
ok('the range on a median brackets it and narrows as values are added', br[0] < 200 && br[1] > 200 && br[1] - br[0] < 0.2 * big.length, JSON.stringify(br));

// ---------- the client's Excel download ----------
const shipmentEvents = (i: number, live: boolean, clientId?: string) => {
  const { id, plan, createdAt } = makePlan(i, 4242, now, 60);
  const out: KernelEvent[] = [creationEvent(id, clientId ? { ...plan, clientId } : plan, createdAt)];
  let st = project(out, now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    out.push(...due);
    st = project(out, now).get(id)!;
  }
  return out.map((e) => (live ? ({ ...e, ws: 'live' } as KernelEvent) : e));
};
const first = project(shipmentEvents(0, true), now).values().next().value!;
const me = first.plan.clientId;
const events: KernelEvent[] = [];
for (let i = 0; i < 8; i++) events.push(...shipmentEvents(i, true, me)); // this client, live
for (let i = 8; i < 14; i++) events.push(...shipmentEvents(i, false, me)); // this client, practice data
for (let i = 14; i < 20; i++) events.push(...shipmentEvents(i, true)); // others, live
const liveMine = new Set([...project(events.filter((e) => (e as { ws?: string }).ws === 'live'), now).values()].filter((s) => s.plan.clientId === me).map((s) => s.id));
const sheet = portalSheet(events, me, now, 90);
const idKey = sheet.columns.find((c) => /shipment/i.test(c.key))?.key ?? sheet.columns[0].key;
const ids = sheet.rows.map((r) => String(r[idKey]));
ok("the client's download has rows", sheet.rows.length > 0 && sheet.rows.length <= liveMine.size, `${sheet.rows.length} rows, ${liveMine.size} live of this client`);
ok("the client's download holds only that client's live shipments", ids.every((id) => liveMine.has(id)), ids.join(','));
ok("the client's download is marked for a client and not simulated, since it only reads live data", sheet.audience === 'client' && sheet.simulated === false);
ok("the client's download has no money column", exportColumns(sheet).length === sheet.columns.length && !sheet.columns.some((c) => /cost|revenue|margin|inr|rate|price|amount/i.test(`${c.key} ${c.label}`)), sheet.columns.map((c) => c.key).join(','));

done();
