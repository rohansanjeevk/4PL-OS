// More recovery types (#567): a worked example per detector, with the cases that must not be flagged, and the rules
// that keep one invoice line in one case.
import { ok, done } from './_ok';
import type { ShipmentState, LegState, MilestoneState } from '../../src/kernel/types';
import type { CardState, InvoiceState, LegContract, LineMatch } from '../../src/kernel/audit';
import { conv } from '../../src/kernel/audit';
import type { PayRunState } from '../../src/kernel/payables';
import type { ProductMaster } from '../../src/kernel/product';
import type { Doc } from '../../src/kernel/docs';
import { caseErrors, casesFromInvoice, prevention, projectRecoveries, typeLabel, type RecoveryCase } from '../../src/kernel/recovery';
import { recoveryFindings } from '../../src/kernel/metrics';
import {
  billedKg,
  caseFromFinding,
  caseIdOf,
  demurrageDisputes,
  findAll,
  fxOn,
  gstFindings,
  gstMatching,
  gstStatementErrors,
  indexErrors,
  overpayments,
  postPaymentAudit,
  practiceFindings,
  projectGstStatements,
  projectReleases,
  recoveryTermsErrors,
  reweighs,
  serviceFailures,
  takenLines,
  volumeRebates,
  type Finding,
  type GstStatement,
} from '../../src/kernel/findings';

const D = 864e5;
const H = 36e5;
const T = Date.UTC(2026, 9, 5); // 5 October 2026
const NOW = Date.UTC(2026, 11, 20);

const ms = (code: string, plannedAt: number, act?: number, loc = 'X'): MilestoneState =>
  ({
    code,
    plannedAt,
    locationId: loc,
    ...(act != null ? { act } : {}),
  }) as MilestoneState;
const leg = (seq: number, mode: string, partyId: string, from: string, to: string, milestones: MilestoneState[], details: Record<string, unknown> = {}): LegState =>
  ({
    seq,
    mode,
    partyId,
    from,
    to,
    milestones,
    details,
    status: 'done',
  }) as unknown as LegState;
const ship = (id: string, legs: LegState[], extra: Partial<ShipmentState['plan']> = {}, rest: Partial<ShipmentState> = {}): ShipmentState => {
  const last = legs[legs.length - 1].milestones.slice(-1)[0];
  return {
    id,
    plan: {
      ref: `4PL-${id}`,
      clientId: 'KES',
      refs: {},
      weightKg: 1000,
      pieces: 1,
      ...extra,
    },
    legs,
    modes: legs.map((l) => l.mode),
    plannedEta: last.plannedAt,
    actualDelivery: last.act,
    podUploaded: true,
    ...rest,
  } as unknown as ShipmentState;
};
const card = (partyId: string, from: string, to: string, extra: Partial<CardState> = {}): CardState =>
  ({
    id: `rc:${partyId}:${from}:${to}`,
    version: 1,
    partyId,
    from,
    to,
    mode: 'road',
    ccy: 'INR',
    basis: 'trip',
    base: { '*': 20000 },
    charges: [],
    validFrom: 0,
    validTo: 8.64e15,
    publishedBy: 'u',
    publishedAt: 0,
    history: [],
    ...extra,
  }) as CardState;
const lc = (sid: string, seq: number, expected: LegContract['expected'], source: LegContract['source'] = 'ratecard'): LegContract => ({
  shipmentId: sid,
  legSeq: seq,
  partyId: '',
  source,
  allIn: false,
  expected,
  evidenceMissing: [],
  delivered: true,
});
const match = (n: number, code: string, amount: number, extra: Partial<LineMatch> = {}): LineMatch =>
  ({
    n,
    code,
    description: code,
    ref: 'R',
    amount,
    status: 'ok',
    variance: 0,
    why: '',
    ...extra,
  }) as LineMatch;
const invoice = (id: string, partyId: string, matches: LineMatch[], extra: Partial<InvoiceState> = {}): InvoiceState =>
  ({
    id,
    partyId,
    number: `N-${id}`,
    date: T + 10 * D,
    ccy: 'INR',
    lines: matches.map(({ n, code, description, ref, amount }) => ({
      n,
      code,
      description,
      ref,
      amount,
    })),
    total: matches.reduce((a, m) => a + m.amount, 0),
    matches,
    holds: [],
    status: 'Clean',
    overbilled: 0,
    overbilledInr: 0,
    usesCardsBy: [],
    receivedAt: T,
    receivedBy: 'u',
    source: 'manual',
    ...extra,
  }) as InvoiceState;
const has = (fs: Finding[], pred: (f: Finding) => boolean) => fs.some(pred);

// ---------- 1. service failure credits ----------
{
  const c = card('TCI', 'PNQ', 'BHW', {
    serviceCredit: { lateH: 24, creditPct: 10 },
  });
  const cards = new Map([[c.id, c]]);
  const late = ship('SF1', [leg(1, 'road', 'TCI', 'PNQ', 'BHW', [ms('PICKED_UP', T, T), ms('DELIVERED', T + 20 * H, T + 60 * H)])]);
  const lateStart = ship('SF2', [leg(1, 'road', 'TCI', 'PNQ', 'BHW', [ms('PICKED_UP', T, T + 30 * H), ms('DELIVERED', T + 20 * H, T + 60 * H)])]);
  const onTime = ship('SF3', [leg(1, 'road', 'TCI', 'PNQ', 'BHW', [ms('PICKED_UP', T, T), ms('DELIVERED', T + 20 * H, T + 30 * H)])]);
  const noTerm = ship('SF4', [leg(1, 'road', 'VRL', 'PNQ', 'BHW', [ms('PICKED_UP', T, T), ms('DELIVERED', T + 20 * H, T + 80 * H)])]);
  const fs = serviceFailures({
    ships: [late, lateStart, onTime, noTerm],
    cards,
    contractFor: (sid, seq) => lc(sid, seq, [{ code: 'BASE', amount: 20000, ccy: 'INR', why: 'card' }]),
    sandbox: false,
  });
  ok(
    'a leg 40 h late against a 24 h guarantee gives 10% of base freight',
    fs.length === 1 && fs[0].shipmentId === 'SF1' && fs[0].amount === 2000 && fs[0].type === 'service-failure',
    JSON.stringify(fs.map((f) => [f.shipmentId, f.amount])),
  );
  ok('a leg that started 30 h late is judged on its own delay (10 h): not flagged', !has(fs, (f) => f.shipmentId === 'SF2'));
  ok('a leg within the guarantee is not flagged', !has(fs, (f) => f.shipmentId === 'SF3'));
  ok('a carrier with no guarantee on its card is not flagged', !has(fs, (f) => f.shipmentId === 'SF4'));
  ok('the evidence gives the planned and actual end and the terms', fs[0].evidence.some((e) => e.includes('10% of base freight')) && fs[0].evidence.some((e) => e.includes('own delay')));
  ok(
    'the terms are checked',
    recoveryTermsErrors({ serviceCredit: { lateH: 0, creditPct: 10 } }).length === 1 &&
      recoveryTermsErrors({
        volumeTiers: {
          unit: 'shipments',
          period: 'month',
          tiers: [{ from: 1.5, discountPct: 2 }],
        },
      }).length === 1 &&
      !recoveryTermsErrors(c).length,
  );
}

// ---------- 2. demurrage disputes ----------
{
  const disc = T;
  const mk = (id: string) =>
    ship(id, [
      leg(1, 'ocean', 'MAEU', 'CNSHA', 'INNSA', [
        ms('DEPARTED', T - 20 * D, T - 20 * D),
        ms('DISCHARGED', disc, disc),
        ms('CUSTOMS_CLEARED', disc + 1 * D, disc + 1 * D),
        ms('AVAILABLE', disc + D + 8 * H, disc + D + 8 * H),
      ]),
      leg(2, 'road', 'TCI', 'INNSA', 'BHW', [ms('PICKED_UP', disc + 8 * D, disc + 8 * D), ms('DELIVERED', disc + 9 * D, disc + 9 * D)]),
    ]);
  const ships = new Map(['DM1', 'DM2', 'DM3'].map((id) => [id, mk(id)]));
  const c = card('MAEU', 'CNSHA', 'INNSA', {
    mode: 'ocean',
    demurrage: { freeDays: 4, perDay: 100, ccy: 'USD' },
  });
  const cards = new Map([[c.id, c]]);
  const inv = invoice(
    'ID1',
    'MAEU',
    [match(1, 'DEMURRAGE', 400, { shipmentId: 'DM1', legSeq: 1 }), match(2, 'DEMURRAGE', 400, { shipmentId: 'DM2', legSeq: 1 }), match(3, 'DEMURRAGE', 400, { shipmentId: 'DM3', legSeq: 1 })],
    { ccy: 'USD' },
  );
  const releases = projectReleases([
    {
      type: 'CONTAINER_RELEASED',
      shipmentId: 'DM1',
      legSeq: 1,
      at: disc + 3 * D + 9 * H,
      ref: 'DO-1',
    },
    {
      type: 'CONTAINER_RELEASED',
      shipmentId: 'DM2',
      legSeq: 1,
      at: disc + D + 12 * H,
    }, // inside the planned gap and a day
  ]);
  const fs = demurrageDisputes({
    ships,
    invoices: [inv],
    cards,
    releases,
    sandbox: false,
  });
  ok(
    'a box released two whole days late, four chargeable days: two days disputed at the card rate',
    fs.length === 1 && fs[0].lines[0].n === 1 && fs[0].amount === 200 && fs[0].ccy === 'USD',
    JSON.stringify(fs.map((f) => [f.lines, f.amount])),
  );
  ok('a release within a day of the planned gap is not flagged', !has(fs, (f) => f.shipmentId === 'DM2'));
  ok('no recorded release and the milestone on time: not flagged', !has(fs, (f) => f.shipmentId === 'DM3'));
  ok('the evidence quotes the release reference and the free days', fs[0].evidence.some((e) => e.includes('DO-1')) && fs[0].evidence.some((e) => e.includes('4 free')));
  const capped = demurrageDisputes({
    ships,
    invoices: [invoice('ID2', 'MAEU', [match(1, 'DEMURRAGE', 150, { shipmentId: 'DM1', legSeq: 1 })], { ccy: 'USD' })],
    cards,
    releases,
    sandbox: false,
  });
  ok('never more than the line billed', capped[0]?.amount === 150);
}

// ---------- 3. weight and size corrections ----------
{
  ok('the billed weight is read from the line', billedKg('Air freight, chargeable weight 1,150 kg') === 1150 && billedKg('Base freight') === null);
  const air = (id: string, plan: Partial<ShipmentState['plan']> = {}) => ship(id, [leg(1, 'air', 'EK', 'BOM', 'FRA', [ms('DEPARTED', T, T), ms('ARRIVED', T + 10 * H, T + 10 * H)])], plan);
  const ships = new Map([
    ['RW1', air('RW1')],
    ['RW2', air('RW2')],
    ['RW3', air('RW3', { lines: [{ sku: 'BIG', qty: 10 }] } as never)],
  ]);
  const line = (n: number, sid: string) =>
    match(n, 'BASE', 2300, {
      description: 'Air freight, chargeable weight 1,150 kg',
      shipmentId: sid,
      legSeq: 1,
    });
  const inv = invoice('IW1', 'EK', [line(1, 'RW1'), line(2, 'RW2'), line(3, 'RW3')]);
  const docs = new Map<string, Doc[]>([
    [
      'RW2',
      [
        {
          id: 'd',
          name: 'air waybill',
          sha256: 'x',
          kind: 'AWB',
          fields: { grossWeightKg: { value: '1140', evidence: '1140 kg' } },
        } as unknown as Doc,
      ],
    ],
  ]);
  const master: ProductMaster = {
    items: new Map([['BIG', { sku: 'BIG', grossKg: 100, l: 1, w: 1, h: 1, unitsPer: 1 }]]),
    categories: new Map(),
    samples: false,
  };
  const fs = reweighs({ ships, invoices: [inv], docs, master, sandbox: false });
  ok(
    'billed 1,150 kg against a booking of 1,000 kg: 150 kg at the billed rate',
    has(fs, (f) => f.lines[0].n === 1 && f.amount === 300 && f.type === 'reweigh'),
    JSON.stringify(fs.map((f) => [f.lines[0].n, f.amount])),
  );
  ok('the air waybill says 1,140 kg, within 2%: not flagged', !has(fs, (f) => f.lines[0].n === 2));
  ok('ten one-cubic-metre packages weigh 1,667 kg by volume, above the billed weight: not flagged', !has(fs, (f) => f.lines[0].n === 3));
}

// ---------- 4. volume rebates and tiers ----------
{
  const c = card('TCI', 'PNQ', 'BHW', {
    volumeTiers: {
      unit: 'shipments',
      period: 'month',
      tiers: [{ from: 2, discountPct: 3 }],
    },
  });
  const c2 = card('VRL', 'PNQ', 'BHW', {
    volumeTiers: {
      unit: 'shipments',
      period: 'month',
      tiers: [{ from: 2, discountPct: 3 }],
    },
  });
  const cards = new Map([
    [c.id, c],
    [c2.id, c2],
  ]);
  const road = (id: string, party: string, start: number) => ship(id, [leg(1, 'road', party, 'PNQ', 'BHW', [ms('PICKED_UP', start, start), ms('DELIVERED', start + D, start + D)])]);
  const ships = new Map([
    ['V1', road('V1', 'TCI', T)],
    ['V2', road('V2', 'TCI', T + 3 * D)],
    ['V3', road('V3', 'VRL', T)],
  ]);
  const inv = invoice('IV1', 'TCI', [match(1, 'BASE', 20000, { shipmentId: 'V1', legSeq: 1, expected: 20000 }), match(2, 'BASE', 19400, { shipmentId: 'V2', legSeq: 1, expected: 20000 })]);
  const inv2 = invoice('IV2', 'VRL', [match(1, 'BASE', 20000, { shipmentId: 'V3', legSeq: 1, expected: 20000 })]);
  const fs = volumeRebates({
    ships,
    invoices: [inv, inv2],
    cards,
    contractFor: (sid, seq) => lc(sid, seq, []),
    sandbox: false,
  });
  ok(
    'two shipments in October reached the 3% tier; the line billed at the full rate owes 3%',
    fs.length === 1 && fs[0].amount === 600 && fs[0].lines.length === 1 && fs[0].lines[0].n === 1,
    JSON.stringify(fs.map((f) => [f.lines, f.amount])),
  );
  ok('a line already billed at the tier price is not flagged', !has(fs, (f) => f.lines.some((l) => l.invoiceId === 'IV1' && l.n === 2)));
  ok('one shipment that month with the other carrier: no tier reached, not flagged', !has(fs, (f) => f.partyId === 'VRL'));
  const tender = volumeRebates({
    ships,
    invoices: [inv],
    cards,
    contractFor: (sid, seq) => lc(sid, seq, [], 'tender'),
    sandbox: false,
  });
  ok('a leg priced by an accepted tender is not on the card: not flagged', !tender.length);
}

// ---------- 5. currency and fuel index ----------
{
  const c = card('TCI', 'PNQ', 'BHW', {
    fuel: { baseInrPerL: 90, stepInr: 1, pctPerStep: 0.5 },
  });
  const usd = card('MAEU', 'CNSHA', 'INNSA', {
    mode: 'ocean',
    ccy: 'USD',
    basis: 'container',
    base: { '*': 1000 },
  });
  const cards = new Map([
    [c.id, c],
    [usd.id, usd],
  ]);
  const ships = new Map([
    ['X1', ship('X1', [leg(1, 'road', 'TCI', 'PNQ', 'BHW', [ms('PICKED_UP', T, T), ms('DELIVERED', T + D, T + D)])])],
    ['X2', ship('X2', [leg(1, 'ocean', 'MAEU', 'CNSHA', 'INNSA', [ms('DEPARTED', T, T), ms('AVAILABLE', T + 9 * D, T + 9 * D)])])],
  ]);
  const contractFor = (sid: string, seq: number) =>
    lc(sid, seq, [
      { code: 'BASE', amount: 20000, ccy: 'INR', why: '' },
      {
        code: 'FUEL',
        amount: 1000,
        ccy: 'INR',
        why: 'diesel ₹96/L in the week, 3%',
      },
    ]);
  const fuel = invoice('IF1', 'TCI', [match(1, 'FUEL', 1100, { shipmentId: 'X1', legSeq: 1 }), match(2, 'FUEL', 1030, { shipmentId: 'X1', legSeq: 1 })]);
  const fx = [
    { ccy: 'USD' as const, rate: 84, date: T - 30 * D },
    { ccy: 'USD' as const, rate: 83, date: T + 5 * D },
    { ccy: 'USD' as const, rate: 90, date: T + 40 * D },
  ];
  ok('finance’s rate on a day is the latest entry dated on or before it', fxOn(fx, 'USD', T + 10 * D)?.rate === 83 && fxOn(fx, 'USD', T - 40 * D) === null);
  const expInr = conv(1000, 'USD', 'INR');
  const fxInv = invoice('IX1', 'MAEU', [match(1, 'BASE', 85000, { shipmentId: 'X2', legSeq: 1, expected: expInr }), match(2, 'BASE', 83100, { shipmentId: 'X2', legSeq: 1, expected: expInr })]);
  const fs = indexErrors({
    ships,
    invoices: [fuel, fxInv],
    cards,
    contractFor,
    fx,
    sandbox: false,
  });
  ok(
    'fuel billed ₹100 above the clause is flagged',
    has(fs, (f) => f.rule === 'fuel-index' && f.lines[0].n === 1 && f.amount === 100),
    JSON.stringify(fs.map((f) => [f.rule, f.lines[0].n, f.amount])),
  );
  ok('fuel ₹30 above the clause, under ₹50, is not flagged', !has(fs, (f) => f.rule === 'fuel-index' && f.lines[0].n === 2));
  ok(
    'USD 1,000 billed at ₹85 when finance’s rate that day was ₹83: ₹2,000 flagged',
    has(fs, (f) => f.rule === 'fx-index' && f.lines[0].n === 1 && Math.abs(f.amount - 2000) < 0.01),
  );
  ok('billed at ₹83.10, within 0.5%: not flagged', !has(fs, (f) => f.rule === 'fx-index' && f.lines[0].n === 2));
  const noFx = indexErrors({
    ships,
    invoices: [fxInv],
    cards,
    contractFor,
    fx: [],
    sandbox: false,
  });
  ok('with no rate from finance for the date nothing is assumed', !noFx.length);
}

// ---------- 6. overpayments ----------
{
  const a = invoice('P1', 'TCI', [match(1, 'BASE', 20000, { ref: 'LR1' })], {
    number: 'TCI-100',
    status: 'Approved',
    approvedAmount: 20000,
    date: T,
  });
  const b = invoice('P2', 'TCI', [match(1, 'BASE', 20000, { ref: 'LR1' })], {
    number: 'TCI-100R',
    status: 'Approved',
    approvedAmount: 20000,
    date: T + 5 * D,
  });
  const c = invoice('P3', 'TCI', [match(1, 'BASE', 10000, { ref: 'LR3' })], {
    number: 'TCI-300',
    status: 'Approved',
    approvedAmount: 8000,
    credit: 2000,
    date: T,
  });
  const d = invoice('P4', 'TCI', [match(1, 'BASE', 5000, { ref: 'LR4' })], {
    number: 'TCI-400',
    status: 'Approved',
    approvedAmount: 5000,
    date: T,
  });
  const e = invoice('P5', 'TCI', [match(1, 'BASE', 5000, { ref: 'LR4' })], {
    number: 'TCI-401',
    status: 'Approved',
    approvedAmount: 5000,
    date: T,
  });
  const run = (id: string, payOn: number, items: [string, number][], status: PayRunState['status'] = 'approved') =>
    ({
      id,
      number: id,
      payOn,
      items: items.map(([invoiceId, amountInr]) => ({ invoiceId, amountInr })),
      status,
      totalInr: 0,
      tdsInr: 0,
      netInr: 0,
      draftedBy: 'u',
      draftedAt: 0,
    }) as PayRunState;
  const runs = [
    run('R1', T + 20 * D, [
      ['P1', 20000],
      ['P3', 10000],
      ['P4', 5000],
    ]),
    run('R2', T + 30 * D, [['P2', 20000]]),
    run('R3', T + 30 * D, [['P5', 5000]], 'draft'),
  ];
  const fs = overpayments({
    invoices: [a, b, c, d, e],
    runs,
    now: NOW,
    sandbox: false,
  });
  ok(
    'the same lines re-sent under a new number and paid in a second run: the second payment flagged',
    has(fs, (f) => f.rule === 'paid-twice' && f.lines[0].invoiceId === 'P2' && f.amount === 20000),
    JSON.stringify(fs.map((f) => [f.rule, f.lines[0]?.invoiceId, f.amount])),
  );
  ok(
    'paid ₹10,000 where ₹8,000 is approved after a settled credit: ₹2,000 flagged',
    has(fs, (f) => f.rule === 'paid-over' && f.amount === 2000),
  );
  ok('a copy sitting in a draft run is not paid: not flagged', !has(fs, (f) => f.title.includes('TCI-401')));
  const future = overpayments({
    invoices: [a, b],
    runs: [run('R1', T + 20 * D, [['P1', 20000]]), run('R2', NOW + 5 * D, [['P2', 20000]])],
    now: NOW,
    sandbox: false,
  });
  ok('a run whose pay date has not come is not paid yet: not flagged', !future.length);
}

// ---------- 7. GST input credit matching ----------
{
  const g = (id: string, number: string, tax: number, extra: Partial<InvoiceState> = {}) =>
    invoice(id, 'TCI', [match(1, 'BASE', 10000), match(2, 'TAX', tax)], {
      number,
      date: Date.UTC(2026, 9, 12),
      ...extra,
    });
  const invs = [
    g('G1', 'TCI/26/001', 1200),
    g('G2', 'TCI/26/002', 1200),
    g('G3', 'TCI/26/003', 1200),
    g('G4', 'TCI/26/004', 1200, { ccy: 'USD' }),
    g('G5', 'TCI/26/005', 1200, { date: Date.UTC(2026, 10, 2) }),
  ];
  const rows = [
    { invoiceNo: 'TCI-26-001', taxInr: 1200 },
    { invoiceNo: 'TCI/26/002', taxInr: 1000 },
    { invoiceNo: 'OTHER-9', taxInr: 50 },
  ];
  ok(
    'a statement needs a period and rows with a number and tax',
    gstStatementErrors('2026-13', rows).length === 1 && gstStatementErrors('2026-10', [{ invoiceNo: '', taxInr: 1 }]).length === 1 && !gstStatementErrors('2026-10', rows).length,
  );
  const sts = projectGstStatements([
    {
      type: 'GST_STATEMENT_IMPORTED',
      period: '2026-10',
      rows,
      via: 'oct.xlsx',
      recordedAt: NOW,
      actor: 'u',
      source: 'manual',
    },
  ]);
  const st = sts.get('2026-10') as GstStatement;
  const rep = gstMatching(invs, st);
  const status = (id: string) => rep.rows.find((r) => r.invoiceId === id)?.status;
  ok('matched by invoice number, ignoring punctuation', status('G1') === 'matched');
  ok('tax on the statement short by ₹200: tax differs', status('G2') === 'tax differs');
  ok('not on the statement: missing', status('G3') === 'missing');
  ok('a dollar invoice and an invoice from another month are not matched', !status('G4') && !status('G5'));
  ok('a statement row with no invoice on record is listed apart', rep.extra.length === 1 && rep.extra[0].invoiceNo === 'OTHER-9');
  ok('GST to follow up: ₹1,200 missing plus ₹200 short', rep.taxAtRiskInr === 1400);
  const fs = gstFindings(invs, sts, false);
  ok(
    'findings for the missing and short invoices only, labelled a matching report',
    fs.length === 2 && fs.every((f) => f.type === 'gst-input' && (f.note ?? '').includes('not tax advice')) && has(fs, (f) => f.amount === 1200) && has(fs, (f) => f.amount === 200),
  );
}

// ---------- 8. monthly post-payment audit ----------
{
  const c = card('TCI', 'PNQ', 'BHW');
  const cards = new Map([[c.id, c]]);
  const road = (id: string, clientId = 'KES') => ship(id, [leg(1, 'road', 'TCI', 'PNQ', 'BHW', [ms('PICKED_UP', T, T), ms('DELIVERED', T + D, T + D)], { lr: `LR${id}` })], { clientId });
  const ships = new Map(['Q1', 'Q2', 'Q3', 'Q4'].map((id) => [id, road(id, id === 'Q4' ? 'AUR' : 'KES')]));
  const paid = (id: string, sid: string, amount: number, extra: Partial<InvoiceState> = {}) =>
    invoice(
      id,
      'TCI',
      [
        match(1, 'BASE', amount, {
          ref: `LR${sid}`,
          shipmentId: sid,
          legSeq: 1,
          expected: 20000,
          status: amount > 20400 ? 'over' : 'ok',
          variance: amount - 20000,
        }),
      ],
      {
        status: 'Approved',
        approvedAmount: amount,
        number: `TCI-${id}`,
        ...extra,
      },
    );
  const invs = [paid('A1', 'Q1', 23000), paid('A2', 'Q2', 20000), paid('A3', 'Q3', 23000, { approvedAmount: 20000 }), paid('A4', 'Q4', 23000)];
  const fs = postPaymentAudit('KES', '2026-10', {
    ships,
    invoices: invs,
    cards,
    taken: new Set(),
    now: NOW,
    sandbox: false,
  });
  ok(
    'an invoice paid in full ₹3,000 above the contract is found after payment',
    has(fs, (f) => f.lines[0]?.invoiceId === 'A1' && Math.abs(f.amount - 3000) < 1 && f.type === 'post-payment'),
    JSON.stringify(fs.map((f) => [f.lines, f.amount])),
  );
  ok('an invoice paid at the contract is not flagged', !has(fs, (f) => f.lines.some((l) => l.invoiceId === 'A2')));
  ok('an invoice approved for less than it billed is prevention, not post-payment', !has(fs, (f) => f.lines.some((l) => l.invoiceId === 'A3')));
  ok('another client’s invoice is not in this client’s audit', !has(fs, (f) => f.lines.some((l) => l.invoiceId === 'A4')));
  const none = postPaymentAudit('KES', '2026-10', {
    ships,
    invoices: invs,
    cards,
    taken: new Set(['A1:1']),
    now: NOW,
    sandbox: false,
  });
  ok('a line already in a case is left out of the audit', !none.length);
}

// ---------- one line, one case ----------
{
  const s = ship('L1', [leg(1, 'road', 'TCI', 'PNQ', 'BHW', [ms('PICKED_UP', T, T), ms('DELIVERED', T + D, T + D)])]);
  const ships = new Map([['L1', s]]);
  const inv = invoice(
    'IL1',
    'TCI',
    [
      match(1, 'BASE', 2300, {
        description: 'Freight, chargeable weight 1,150 kg',
        shipmentId: 'L1',
        legSeq: 1,
        status: 'over',
        expected: 2000,
        variance: 300,
      }),
    ],
    { status: 'Approved', approvedAmount: 2000 },
  );
  const [f] = reweighs({ ships, invoices: [inv], sandbox: false });
  ok('a line flagged by the audit too says so', !!f && f.alsoAudit);
  const c = caseFromFinding(f);
  ok(
    'the case from a finding passes the ledger’s checks and keeps its lines',
    !caseErrors(c).length && c.source.kind === 'finding' && c.id === caseIdOf(f) && c.type === 'reweigh',
    caseErrors(c).join(' '),
  );
  const raised = (cs: RecoveryCase, status?: string) => [
    {
      id: 'e1',
      type: 'RECOVERY_RAISED',
      case: cs,
      aggregateId: 'x',
      shipmentId: '_recovery',
      occurredAt: T,
      recordedAt: T,
      source: 'manual',
      actor: 'u',
    },
    ...(status
      ? [
          {
            id: 'e2',
            type: 'RECOVERY_REJECTED',
            caseId: cs.id,
            note: 'no',
            aggregateId: 'x',
            shipmentId: '_recovery',
            occurredAt: T + 1,
            recordedAt: T + 1,
            source: 'manual',
            actor: 'u',
          },
        ]
      : []),
  ];
  const L = projectRecoveries(raised(c) as never, NOW);
  ok('a line taken by a finding’s case is not offered again by the audit', casesFromInvoice(inv, ships, L).length === 0 && takenLines(L).has('IL1:1'));
  ok('an invoice a finding’s case covers is not counted as prevention', prevention([inv], ships, L).length === 0 && prevention([inv], ships, { cases: [] }).length === 1);
  const base = {
    now: NOW,
    ships,
    invoices: [inv],
    cards: new Map(),
    contractFor: (sid: string, seq: number) => lc(sid, seq, []),
    releases: new Map(),
    fx: [],
    runs: [],
    gst: new Map(),
    clients: [] as string[],
    sandbox: false,
  };
  ok('findAll leaves out a finding already in a case', !findAll({ ...base, ledger: L }).length && findAll({ ...base, ledger: { cases: [] } }).length === 1);
  const rej = projectRecoveries(raised(c, 'rejected') as never, NOW);
  ok('a rejected case frees the finding again', findAll({ ...base, ledger: rej }).length === 1);
  const sb = findAll({ ...base, ledger: { cases: [] }, sandbox: true });
  ok(
    'in the sandbox every finding is marked simulated',
    sb.every((x) => x.simulated),
  );
  const sum = recoveryFindings([...sb, { ...sb[0], id: 'z', type: 'index', amountInr: 50 }]);
  ok('the findings measure counts and sums per type', sum.n === 2 && sum.byType.get('index')?.inr === 50);
  ok(
    'the new types have labels',
    ['reweigh', 'rebate', 'index', 'overpayment', 'gst-input', 'post-payment', 'service-failure', 'demurrage'].every((t) => typeLabel(t) !== t),
  );
}

// ---------- practice data ----------
{
  let refused = false;
  try {
    practiceFindings({
      canSimulate: false,
      now: NOW,
      ships: new Map(),
      invoices: [],
      cards: new Map(),
      contractFor: (sid, seq) => lc(sid, seq, []),
      runs: [],
    });
  } catch {
    refused = true;
  }
  ok('practice findings are refused outside the sandbox', refused);
  const r = practiceFindings({
    canSimulate: true,
    now: NOW,
    ships: new Map(),
    invoices: [],
    cards: new Map(),
    contractFor: (sid, seq) => lc(sid, seq, []),
    runs: [],
  });
  ok('with nothing to build on, it says why for each type', r.events.length === 0 && r.skipped.length === 8);
}

done();
