// The free invoice audit for a prospect (#486): reading messy files, each check on a small hand-made pack, the sample
// pack's planted problems, the report as a workbook, that nothing is written anywhere, and the synthetic 4PL business
// (synth4pl.ts) handed over as a prospect's files, scored for what it caught and what it raised wrongly.
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { auditProspect, carrierKey, guessProspect, normEquipment, readProspectInvoices, readProspectRates, reportSheets, PROSPECT_FIELDS, type ProspectPack } from '../../src/kernel/prospect';
import { guessMapping, toRecords, exportColumns, noteLines } from '../../src/kernel/sheets';
import { sampleProspect } from '../../src/kernel/prospectsample';
import { buildSynth4pl } from '../synth/synth4pl';
import { prospectFiles, scoreProspect, CATCHABLE } from '../synth/prospectfiles';

const now = Date.UTC(2026, 11, 19, 6, 30);

// ---- reading ----
const invHead = ['Bill No', 'Transporter', 'Bill Date', 'LR No', 'From', 'To', 'Vehicle Type', 'Qty', 'Particulars', 'Amount', 'Currency', 'Invoice Total', 'Service Date', 'Unit Rate'];
const m = guessMapping(invHead, PROSPECT_FIELDS.invoices.fields);
ok('invoice columns are matched by their usual names', m.invoice === 'Bill No' && m.carrier === 'Transporter' && m.ref === 'LR No' && m.charge === 'Particulars' && m.equipment === 'Vehicle Type' && m.total === 'Invoice Total' && m.unitRate === 'Unit Rate', JSON.stringify(m));
const read = readProspectInvoices(
  [invHead, ['KR/1', 'Konkan Roadways Pvt Ltd', '05-Dec-2026', 'KR 100', 'Nhava Sheva', 'Pune', '32 ft MXL', '1', 'Freight', '28,500', 'Rs.', '', '', ''], ['KR/1', 'Konkan Roadways', '5 Dec 2026', 'KR100', 'Nhava Sheva', 'Pune', '', '', 'Loading', 'abc', 'INR', '', '', ''], ['KR/1', 'Konkan Roadways', '05/12/2026', 'KR100', 'Nhava Sheva', 'Pune', '', '', 'Loading', '100', 'GBP', '', '', '']],
  m,
);
ok('a rupee amount with separators and "Rs." reads', read.items.length === 1 && read.items[0].amount === 28500 && read.items[0].ccy === 'INR' && read.items[0].code === 'BASE');
ok('a bad amount and an unknown currency are refused with their row', read.errors.some((e) => e.row === 3 && /amount/.test(e.msg)) && read.errors.some((e) => e.row === 4 && /currency/.test(e.msg)), JSON.stringify(read.errors));
ok('carrier names match with or without "Pvt Ltd"', carrierKey('Konkan Roadways Pvt Ltd') === carrierKey('Konkan Roadways') && carrierKey('ABC Logistics Private Limited') === carrierKey('abc logistics'));
ok('container types match however they are written', normEquipment("40' HC") === '40HC' && normEquipment('40 ft High Cube') === '40HC' && normEquipment('20GP') === '20GP' && normEquipment("20' DV") === '20GP' && normEquipment('20 ft SXL') !== '20GP');
const rr = readProspectRates(
  [
    ['Carrier', 'Origin', 'Destination', 'Charge', 'Per', 'Rate', 'Currency'],
    ['X', 'A', 'B', '', 'trip', '100', ''],
    ['X', 'A', 'B', 'Fuel', 'clause', '', ''],
    ['X', 'A', 'B', 'Loading', 'per fortnight', '100', ''],
    ['X', 'A', 'B', '', 'trip', '0', ''],
  ],
  guessMapping(['Carrier', 'Origin', 'Destination', 'Charge', 'Per', 'Rate', 'Currency'], PROSPECT_FIELDS.rates.fields),
);
ok('a rate sheet reads base rates and a fuel clause with no rate', rr.items.length === 2 && rr.items[1].per === 'clause' && rr.items[1].code === 'FUEL');
ok('an unknown unit and a zero rate are refused', rr.errors.some((e) => e.row === 4) && rr.errors.some((e) => e.row === 5), JSON.stringify(rr.errors));

// ---- a currency sign or code in the amount itself, with no currency column (#1311, simulated) ----
const signHead = ['Invoice No', 'Carrier', 'Invoice Date', 'Reference', 'Origin', 'Destination', 'Charge', 'Amount', 'Currency'];
const signRead = readProspectInvoices(
  [signHead,
    ['D1', 'Sea Line', '01-09-2026', 'CONT-D1', 'Shanghai', 'Nhava Sheva', 'Ocean freight', '$1,700', ''],
    ['D2', 'Sea Line', '01-09-2026', 'CONT-D2', 'Shanghai', 'Nhava Sheva', 'Ocean freight', 'USD 1,700', ''],
    ['D3', 'Sea Line', '01-09-2026', 'CONT-D3', 'Shanghai', 'Nhava Sheva', 'Ocean freight', '€1,700', 'INR'],
    ['D4', 'Road Co', '01-09-2026', 'LR-D4', 'Pune', 'Chakan', 'Freight', '20,000', '']],
  guessMapping(signHead, PROSPECT_FIELDS.invoices.fields),
);
ok('a dollar amount with no currency column reads as dollars, not rupees', signRead.items[0]?.amount === 1700 && signRead.items[0]?.ccy === 'USD' && signRead.items[1]?.ccy === 'USD', JSON.stringify(signRead.items));
ok('an amount whose sign disagrees with the currency column is refused with its row', signRead.errors.some((e) => e.row === 4 && /EUR/.test(e.msg) && /INR/.test(e.msg)), JSON.stringify(signRead.errors));
ok('a plain amount with no currency anywhere still defaults to rupees', signRead.items[2]?.ccy === 'INR');
const signRates = readProspectRates(
  [['Carrier', 'Origin', 'Destination', 'Charge', 'Per', 'Rate', 'Currency'], ['Sea Line', 'Shanghai', 'Nhava Sheva', '', 'container', '$1,700', '']],
  guessMapping(['Carrier', 'Origin', 'Destination', 'Charge', 'Per', 'Rate', 'Currency'], PROSPECT_FIELDS.rates.fields),
);
ok('a dollar rate with no currency column reads as dollars', signRates.items[0]?.rate === 1700 && signRates.items[0]?.ccy === 'USD', JSON.stringify(signRates));

// ---- a whole amount written with a trailing /-, as Indian invoices write it (#1323, simulated) ----
const slashRead = readProspectInvoices(
  [signHead,
    ['E1', 'Road Co', '01-09-2026', 'LR-E1', 'Pune', 'Chakan', 'Freight', 'Rs. 12,000/-', ''],
    ['E2', 'Road Co', '02-09-2026', 'LR-E1', 'Pune', 'Chakan', 'Credit note', '(12,000/-)', '']],
  guessMapping(signHead, PROSPECT_FIELDS.invoices.fields),
);
ok('an amount written Rs. 12,000/- reads as 12000 rupees, and its credit in parentheses as -12000', !slashRead.errors.length && slashRead.items[0]?.amount === 12000 && slashRead.items[0]?.ccy === 'INR' && slashRead.items[1]?.amount === -12000, JSON.stringify(slashRead));

// ---- a weight written with its unit, as exports write it (#1330, simulated) ----
const weightHead = [...signHead, 'Weight'];
const weightRead = readProspectInvoices(
  [weightHead,
    ['W1', 'Road Co', '01-09-2026', 'LR-W1', 'Pune', 'Chakan', 'Freight', '20,000', 'INR', '1,200 kg'],
    ['W2', 'Road Co', '01-09-2026', 'LR-W2', 'Pune', 'Chakan', 'Freight', '20,000', 'INR', '1,200 lb']],
  guessMapping(weightHead, PROSPECT_FIELDS.invoices.fields),
);
ok('a weight written 1,200 kg reads as 1200 kg, and an unknown unit is refused with its row', weightRead.items[0]?.weightKg === 1200 && weightRead.errors.some((e) => e.row === 3 && /weight/.test(e.msg)), JSON.stringify(weightRead));
const weightPack = guessProspect({ invoices: [signHead], rates: [['Carrier', 'Origin', 'Destination', 'Rate'], ['Road Co', 'Pune', 'Chakan', '20000']], shipments: [['Reference', 'Carrier', 'Weight'], ['LR-W1', 'Road Co', '850 kilograms']] }, true);
ok('a shipment export weight written with its unit reads too', weightPack.legs[0]?.weightKg === 850 && !weightPack.errors.shipments.length, JSON.stringify(weightPack.errors));

// ---- a credit written with a trailing Cr, as accounting exports write it (#1341, simulated) ----
const crRead = readProspectInvoices(
  [signHead,
    ['C1', 'Road Co', '01-09-2026', 'LR-C1', 'Pune', 'Chakan', 'Freight', '12,000 Dr', 'INR'],
    ['C2', 'Road Co', '02-09-2026', 'LR-C1', 'Pune', 'Chakan', 'Credit note', '12,000 Cr', 'INR'],
    ['C3', 'Road Co', '02-09-2026', 'LR-C2', 'Pune', 'Chakan', 'Freight', '12,000 approx', 'INR']],
  guessMapping(signHead, PROSPECT_FIELDS.invoices.fields),
);
ok('an amount written 12,000 Cr reads as -12000 and 12,000 Dr as 12000, other trailing text refused', crRead.items[0]?.amount === 12000 && crRead.items[1]?.amount === -12000 && crRead.errors.some((e) => e.row === 4 && /amount/.test(e.msg)), JSON.stringify(crRead));

// ---- a fuel surcharge as a percentage of base freight (#1343, simulated) ----
const pctRates = [
  ['Carrier', 'Origin', 'Destination', 'Mode', 'Charge', 'Per', 'Equipment', 'Rate', 'Currency'],
  ['Road Co', 'Pune', 'Chakan', 'road', '', 'trip', '', '20000', 'INR'],
  ['Road Co', 'Pune', 'Chakan', 'road', 'FSC', '', '', '12.5% of base freight', ''],
  ['Sea Line', 'Shanghai', 'Nhava Sheva', 'ocean', '', 'container', '20GP', '1000', 'USD'],
  ['Sea Line', 'Shanghai', 'Nhava Sheva', 'ocean', '', 'container', '40HC', '1700', 'USD'],
  ['Sea Line', 'Shanghai', 'Nhava Sheva', 'ocean', 'BAF', 'percent', '', '10', 'USD'],
];
const pctPack = guessProspect({ invoices: [signHead,
  ['P1', 'Road Co', '01-09-2026', 'LR-P1', 'Pune', 'Chakan', 'Freight', '20,000', 'INR'],
  ['P1', 'Road Co', '01-09-2026', 'LR-P1', 'Pune', 'Chakan', 'Fuel surcharge', '3,000', 'INR'],
  ['P2', 'Road Co', '02-09-2026', 'LR-P2', 'Pune', 'Chakan', 'Freight', '20,000', 'INR'],
  ['P2', 'Road Co', '02-09-2026', 'LR-P2', 'Pune', 'Chakan', 'Fuel surcharge', '2,500', 'INR'],
  ['P3', 'Sea Line', '03-09-2026', 'CONT-P3', 'Shanghai', 'Nhava Sheva', 'Ocean freight', '1,700', 'USD'],
  ['P3', 'Sea Line', '03-09-2026', 'CONT-P3', 'Shanghai', 'Nhava Sheva', 'BAF', '170', 'USD'],
], rates: pctRates }, true);
const pctRep = auditProspect(pctPack, now);
ok('a fuel percentage rate reads instead of refusing the rate row', !pctPack.errors.rates.length && pctPack.rates.some((r) => r.pct === 12.5) && pctPack.rates.some((r) => r.pct === 10), JSON.stringify(pctPack.errors));
ok('fuel above the percentage of base freight is found, and fuel at it passes', pctRep.findings.length === 1 && pctRep.findings[0].kind === 'surcharge' && pctRep.findings[0].expected === 2500 && pctRep.findings[0].recoverable === 500, JSON.stringify(pctRep.findings));
ok('a fuel percentage over several equipment bases is not checked, not priced off the wrong box', pctRep.unchecked.some((u) => u.charge === 'BAF') && !pctRep.findings.some((f) => f.charge === 'BAF'), JSON.stringify(pctRep.unchecked));

// ---- a base rate per tonne, as PTL cards write it (#1345, simulated) ----
const tonnePack = guessProspect({ invoices: [weightHead,
  ['T1', 'Road Co', '01-09-2026', 'LR-T1', 'Pune', 'Chakan', 'Freight', '20,000', 'INR', '10,000 kg'],
  ['T1', 'Road Co', '01-09-2026', 'LR-T1', 'Pune', 'Chakan', 'Fuel surcharge', '2,000', 'INR', ''],
  ['T2', 'Road Co', '02-09-2026', 'LR-T2', 'Pune', 'Chakan', 'Freight', '24,000', 'INR', '10,000 kg'],
], rates: [
  ['Carrier', 'Origin', 'Destination', 'Mode', 'Charge', 'Per', 'Rate', 'Currency'],
  ['Road Co', 'Pune', 'Chakan', 'road', '', 'MT', '2,000', 'INR'],
  ['Road Co', 'Pune', 'Chakan', 'road', 'FSC', '', '10% of base freight', ''],
] }, true);
const tonneRep = auditProspect(tonnePack, now);
ok('a base rate per tonne prices by weight, not per trip, and its fuel percentage follows', !tonnePack.errors.invoices.length && !tonnePack.errors.rates.length && tonneRep.findings.length === 1 && tonneRep.findings[0].expected === 20000 && tonneRep.findings[0].recoverable === 4000, JSON.stringify(tonneRep.findings));

// ---- a weight in metric tonnes, in the heading or on the value (#1347, simulated) ----
const mtPack = guessProspect({ invoices: [['Invoice No', 'Carrier', 'Invoice Date', 'Reference', 'Origin', 'Destination', 'Charge', 'Amount', 'Currency', 'Weight (MT)'],
  ['M1', 'Road Co', '01-09-2026', 'LR-M1', 'Pune', 'Chakan', 'Freight', '24,000', 'INR', '10'],
  ['M2', 'Road Co', '02-09-2026', 'LR-M2', 'Pune', 'Chakan', 'Freight', '20,000', 'INR', '10 MT'],
], rates: [
  ['Carrier', 'Origin', 'Destination', 'Mode', 'Charge', 'Per', 'Rate', 'Currency'],
  ['Road Co', 'Pune', 'Chakan', 'road', '', 'MT', '2,000', 'INR'],
], shipments: [['Reference', 'Carrier', 'Weight (MT)'], ['LR-M1', 'Road Co', '10']] }, true);
const mtRep = auditProspect(mtPack, now);
ok('a weight in metric tonnes reads as kg, from the heading or the value', !mtPack.errors.invoices.length && !mtPack.errors.shipments.length && mtPack.lines[0]?.weightKg === 10000 && mtPack.lines[1]?.weightKg === 10000 && mtPack.legs[0]?.weightKg === 10000, JSON.stringify(mtPack.errors));
ok('a per-tonne rate checks against a weight given in MT', mtRep.findings.length === 1 && mtRep.findings[0].expected === 20000 && mtRep.findings[0].recoverable === 4000, JSON.stringify(mtRep.findings));

// ---- each check on a small pack ----
const D = 86_400_000;
const t0 = Date.UTC(2026, 8, 1);
const rateRows = [
  ['Carrier', 'Origin', 'Destination', 'Mode', 'Charge', 'Per', 'Equipment', 'Rate', 'Currency', 'Valid From', 'Valid To', 'Free time', 'Reverse charge'],
  ['Sea Line', 'Shanghai', 'Nhava Sheva', 'ocean', '', 'container', "20' GP", '1000', 'USD', '01-01-2026', '31-10-2026', '', ''],
  ['Sea Line', 'Shanghai', 'Nhava Sheva', 'ocean', '', 'container', "40' HC", '1700', 'USD', '01-01-2026', '31-10-2026', '', ''],
  ['Sea Line', 'Shanghai', 'Nhava Sheva', 'ocean', '', 'container', "40' HC", '1900', 'USD', '01-11-2026', '31-12-2027', '', ''],
  ['Sea Line', 'Shanghai', 'Nhava Sheva', 'ocean', 'BAF', 'container', '', '100', 'USD', '01-01-2026', '31-10-2026', '', ''],
  ['Sea Line', 'Shanghai', 'Nhava Sheva', 'ocean', 'BAF', 'container', '', '100', 'USD', '01-11-2026', '31-12-2027', '', ''],
  ['Sea Line', 'Shanghai', 'Nhava Sheva', 'ocean', 'Demurrage', 'day', '', '85', 'USD', '01-01-2026', '31-10-2026', '4', ''],
  ['Road Co', 'Pune', 'Chakan', 'road', '', 'trip', '32 ft MXL', '20000', 'INR', '01-01-2026', '31-12-2027', '', 'no'],
  ['Road Co', 'Pune', 'Chakan', 'road', 'Loading', 'shipment', '', '1800', 'INR', '01-01-2026', '31-12-2027', '', 'no'],
  ['RCM Haulage', 'Pune', 'Nashik', 'road', '', 'trip', '', '15000', 'INR', '01-01-2026', '31-12-2027', '', 'yes'],
];
const H = ['Invoice No', 'Carrier', 'Invoice Date', 'Reference', 'Origin', 'Destination', 'Mode', 'Equipment', 'Qty', 'Charge', 'Amount', 'Currency', 'Invoice Total', 'Service Date', 'Unit Rate'];
const d = (t: number) => new Date(t).toISOString().slice(0, 10).split('-').reverse().join('-');
const line = (inv: string, carrier: string, date: number, ref: string, o: string, dst: string, eq: string, qty: string, charge: string, amt: number, ccy = 'INR', total = '', svc?: number, unit = '') => [inv, carrier, d(date), ref, o, dst, '', eq, qty, charge, String(amt), ccy, total, svc != null ? d(svc) : '', unit];
const invRows = [
  H,
  // 1 clean ocean invoice
  line('S1', 'Sea Line', t0, 'CONT0001', 'Shanghai', 'Nhava Sheva', '40HC', '1', 'Ocean freight', 1700, 'USD'),
  line('S1', 'Sea Line', t0, 'CONT0001', 'Shanghai', 'Nhava Sheva', '40HC', '1', 'BAF', 100, 'USD'),
  // 2 base over the card (8%)
  line('S2', 'Sea Line', t0 + D, 'CONT0002', 'Shanghai', 'Nhava Sheva', '40HC', '1', 'Ocean freight', 1836, 'USD'),
  // 3 inside tolerance (1%)
  line('S3', 'Sea Line', t0 + 2 * D, 'CONT0003', 'Shanghai', 'Nhava Sheva', '40HC', '1', 'Ocean freight', 1717, 'USD'),
  // 4 the 40HC rate for a 20 ft box
  line('S4', 'Sea Line', t0 + 3 * D, 'CONT0004', 'Shanghai', 'Nhava Sheva', '20GP', '1', 'Ocean freight', 1700, 'USD'),
  // 5 a charge with no contract basis
  line('S5', 'Sea Line', t0 + 4 * D, 'CONT0005', 'Shanghai', 'Nhava Sheva', '40HC', '1', 'Ocean freight', 1700, 'USD'),
  line('S5', 'Sea Line', t0 + 4 * D, 'CONT0005', 'Shanghai', 'Nhava Sheva', '40HC', '1', 'Peak season surcharge', 250, 'USD'),
  // 6 invoice S1 sent again under the same number, a week later
  line('S1', 'Sea Line', t0 + 7 * D, 'CONT0001', 'Shanghai', 'Nhava Sheva', '40HC', '1', 'Ocean freight', 1700, 'USD'),
  line('S1', 'Sea Line', t0 + 7 * D, 'CONT0001', 'Shanghai', 'Nhava Sheva', '40HC', '1', 'BAF', 100, 'USD'),
  // 7 two containers: the card's rate times two is right
  line('S7', 'Sea Line', t0 + 5 * D, 'CONT0007', 'Shanghai', 'Nhava Sheva', '40HC', '2', 'Ocean freight', 3400, 'USD'),
  // 8 after the rate increase, the new rate is right; billed in October on the new rate is over
  line('S8', 'Sea Line', Date.UTC(2026, 10, 20), 'CONT0008', 'Shanghai', 'Nhava Sheva', '40HC', '1', 'Ocean freight', 1900, 'USD', '', Date.UTC(2026, 10, 5)),
  line('S9', 'Sea Line', Date.UTC(2026, 10, 2), 'CONT0009', 'Shanghai', 'Nhava Sheva', '40HC', '1', 'Ocean freight', 1900, 'USD', '', Date.UTC(2026, 9, 20)),
  // 10 demurrage: needs the port dates
  line('SL1', 'Sea Line', t0 + 20 * D, 'CONT0010', 'Shanghai', 'Nhava Sheva', '40HC', '1', 'Demurrage 6 days', 6 * 85 * 84, 'INR'),
  // 11 road monthly invoice: a line twice, GST right, total stated wrong, a unit rate that does not add up
  line('R1', 'Road Co', t0 + 30 * D, 'LR1', 'Pune', 'Chakan', '32 ft MXL', '1', 'Freight', 20000, 'INR', '86200'),
  line('R1', 'Road Co', t0 + 30 * D, 'LR2', 'Pune', 'Chakan', '32 ft MXL', '1', 'Freight', 20000, 'INR', '86200'),
  line('R1', 'Road Co', t0 + 30 * D, 'LR2', 'Pune', 'Chakan', '32 ft MXL', '1', 'Freight', 20000, 'INR', '86200'),
  line('R1', 'Road Co', t0 + 30 * D, '', 'Pune', 'Chakan', '', '', 'IGST 18%', 10800, 'INR', '86200'),
  // 12 GST on the wrong base
  line('R2', 'Road Co', t0 + 60 * D, 'LR3', 'Pune', 'Chakan', '32 ft MXL', '1', 'Freight', 20000, 'INR'),
  line('R2', 'Road Co', t0 + 60 * D, '', 'Pune', 'Chakan', '', '', 'IGST 18%', 3960, 'INR'),
  // 13 GST from a reverse-charge carrier
  line('H1', 'RCM Haulage', t0 + 30 * D, 'LR9', 'Pune', 'Nashik', '', '1', 'Freight', 15000, 'INR'),
  line('H1', 'RCM Haulage', t0 + 30 * D, '', 'Pune', 'Nashik', '', '', 'CGST+SGST 5%', 750, 'INR'),
  // 14 no rate card for this carrier and lane
  line('U1', 'Unknown Movers', t0, 'LR50', 'Pune', 'Goa', '', '1', 'Freight', 30000, 'INR'),
  // 15 no rate for this truck
  line('R3', 'Road Co', t0 + 61 * D, 'LR4', 'Pune', 'Chakan', 'Tata 407', '1', 'Freight', 9000, 'INR'),
  // 16 the same references and total as R2, under a new number
  line('R2-A', 'Road Co', t0 + 70 * D, 'LR3', 'Pune', 'Chakan', '32 ft MXL', '1', 'Freight', 20000, 'INR'),
  line('R2-A', 'Road Co', t0 + 70 * D, '', 'Pune', 'Chakan', '', '', 'IGST 18%', 3960, 'INR'),
  // 17 quantity times unit rate does not make the amount
  line('R4', 'Road Co', t0 + 62 * D, 'LR5', 'Pune', 'Chakan', '32 ft MXL', '1', 'Loading', 1800, 'INR', '', undefined, '1500'),
];
const rowOf = (inv: string, charge: string, ref = '') => invRows.findIndex((r) => r[0] === inv && r[9] === charge && (!ref || r[3] === ref)) + 1;
const shipRows = [
  ['Reference', 'Carrier', 'Origin', 'Destination', 'Mode', 'Equipment', 'Containers', 'Sailed', 'Discharged', 'Gate out', 'Delivered', 'POD'],
  ['CONT0010', 'Sea Line', 'Shanghai', 'Nhava Sheva', 'ocean', '40HC', '1', d(t0), d(t0 + 15 * D), d(t0 + 19 * D), d(t0 + 19 * D), 'yes'],
  ['CONT0002', 'Sea Line', 'Shanghai', 'Nhava Sheva', 'ocean', '40HC', '1', d(t0), '', '', '', 'yes'],
];
const pack = guessProspect({ invoices: invRows, rates: rateRows }, false, ['inv.csv', 'rates.csv']);
const frozen = JSON.stringify(pack);
const rep = auditProspect(pack, now);
ok('the audit does not change what it was given', JSON.stringify(pack) === frozen);
ok('the files read with no row refused', !pack.errors.invoices.length && !pack.errors.rates.length, JSON.stringify(pack.errors));
const at = (row: number) => rep.findings.filter((f) => (f.rows ?? [f.row]).includes(row));
const kindAt = (row: number) => at(row).map((f) => f.kind);
ok('a clean invoice has no finding', !at(rowOf('S1', 'Ocean freight')).length && !at(rowOf('S1', 'BAF')).length);
ok('base freight over the card is found, with the card’s figure', kindAt(rowOf('S2', 'Ocean freight')).includes('rate') && at(rowOf('S2', 'Ocean freight'))[0].expected === 1700 && Math.abs(at(rowOf('S2', 'Ocean freight'))[0].recoverable - 136) < 0.01, JSON.stringify(at(rowOf('S2', 'Ocean freight'))));
ok('a difference inside the tolerance passes', !at(rowOf('S3', 'Ocean freight')).length);
ok('the 40 ft rate billed for a 20 ft box is found', kindAt(rowOf('S4', 'Ocean freight')).includes('rate'));
ok('a charge the contract does not allow is found, resting on the rate sheet', at(rowOf('S5', 'Peak season surcharge'))[0]?.kind === 'nobasis' && at(rowOf('S5', 'Peak season surcharge'))[0]?.basis === 'ratesheet');
const dupRows = invRows.map((r, i) => (r[0] === 'S1' && r[2] === d(t0 + 7 * D) ? i + 1 : 0)).filter(Boolean);
ok('an invoice received twice is one finding, over every line', dupRows.length === 2 && rep.findings.filter((f) => f.rows?.includes(dupRows[0])).length === 1 && dupRows.every((r) => kindAt(r).includes('duplicate')) && !kindAt(rowOf('S1', 'Ocean freight')).length);
ok('two containers at the card rate pass', !at(rowOf('S7', 'Ocean freight')).length);
ok('the rate in force on the service date is used: the new rate after the increase passes', !at(rowOf('S8', 'Ocean freight')).length);
ok('the new rate billed before the increase is found', kindAt(rowOf('S9', 'Ocean freight')).includes('rate'));
ok('demurrage without port dates is listed as not checked, with why', rep.unchecked.some((u) => u.row === rowOf('SL1', 'Demurrage 6 days') && /shipment export/.test(u.reason)));
const lr2 = invRows.map((r, i) => (r[0] === 'R1' && r[3] === 'LR2' ? i + 1 : 0)).filter(Boolean);
ok('the same line twice on one invoice is found once', !kindAt(lr2[0]).length && kindAt(lr2[1]).includes('duplicate'));
ok('an invoice total above its lines is found', rep.findings.some((f) => f.kind === 'arithmetic' && f.charge === 'Invoice total' && Math.abs(f.recoverable - 15400) < 0.01), JSON.stringify(rep.findings.filter((f) => f.kind === 'arithmetic')));
ok('GST at the right rate passes; GST on the wrong base is found', !at(rowOf('R1', 'IGST 18%')).length && kindAt(rowOf('R2', 'IGST 18%')).includes('gst'));
ok('GST from a reverse-charge carrier is found', kindAt(rowOf('H1', 'CGST+SGST 5%')).includes('gst'));
ok('no rate card for the carrier and lane: not checked, with why', rep.unchecked.some((u) => u.row === rowOf('U1', 'Freight') && /No rate card/.test(u.reason)));
ok('no rate for the truck: not checked rather than priced on another truck', rep.unchecked.some((u) => u.row === rowOf('R3', 'Freight') && /no rate for/.test(u.reason)), JSON.stringify(rep.unchecked));
ok('another number for the same references and total: its freight is found billed twice, and it is not listed a second time to ask about (#1636)', !rep.queries.some((q) => q.kind === 'near-duplicate' && q.invoice === 'R2-A') && rep.findings.some((f) => f.invoice === 'R2-A' && f.kind === 'duplicate' && f.ref === 'LR3'));
ok('a line whose quantity times unit rate is less than its amount is found', at(rowOf('R4', 'Loading'))[0]?.kind === 'arithmetic' && Math.abs(at(rowOf('R4', 'Loading'))[0].recoverable - 300) < 0.01, JSON.stringify(at(rowOf('R4', 'Loading'))));
ok('the recoverable amount is the findings added up, and the queries are kept apart', rep.recoverableInr === rep.findings.reduce((a, f) => a + f.recoverableInr, 0) && rep.queriesInr === rep.queries.filter((q) => q.kind === 'near-duplicate').reduce((a, q) => a + q.amountInr, 0));
ok('billed equals checked plus not checked', Math.abs(rep.billedInr - rep.checkedInr - rep.uncheckedInr) <= rep.counts.lines);
ok('without a shipment export, no holds, and the assumptions say so', !rep.queries.some((q) => q.kind === 'hold') && rep.assumptions.some((a) => /Without a shipment export/.test(a)));
ok('the share of lines with a finding carries its range', rep.lineErrors.n > 0 && rep.lineErrors.range[0] <= rep.lineErrors.k / rep.lineErrors.n && /range/.test(rep.lineErrors.text));

const withShip = guessProspect({ invoices: invRows, rates: rateRows, shipments: shipRows }, false);
const rep2 = auditProspect(withShip, now);
const dem = rep2.findings.find((f) => f.row === rowOf('SL1', 'Demurrage 6 days'));
// discharged on day 15, out by the end of day 19: 5 days, 4 free, 1 chargeable; 6 billed
ok('with the port dates, demurrage beyond them is found, giving the carrier the longest stay the dates allow', dem?.kind === 'time' && Math.abs((dem.expected ?? 0) - 85 * 84.5) < 200, JSON.stringify(dem));
ok('with the export, base freight before delivery is a hold to ask about', rep2.queries.some((q) => q.kind === 'hold' && q.ref === 'CONT0002'));

// ---- a credit note after the original invoice (simulated) ----
const creditRows = [
  H,
  line('C1', 'Road Co', t0 + 80 * D, 'LR-C', 'Pune', 'Chakan', '32 ft MXL', '1', 'Freight', 20000),
  line('C1', 'Road Co', t0 + 80 * D, 'LR-C', 'Pune', 'Chakan', '', '1', 'Loading', 1800),
  line('C1', 'Road Co', t0 + 80 * D, '', 'Pune', 'Chakan', '', '', 'IGST 18%', 3924),
  // the credit note: same reference and charges, negative freight, loading (twice, as exports repeat it) and GST
  line('CN1', 'Road Co', t0 + 90 * D, 'LR-C', 'Pune', 'Chakan', '32 ft MXL', '1', 'Freight', -20000),
  line('CN1', 'Road Co', t0 + 90 * D, 'LR-C', 'Pune', 'Chakan', '', '1', 'Loading', -1800),
  line('CN1', 'Road Co', t0 + 90 * D, 'LR-C', 'Pune', 'Chakan', '', '1', 'Loading', -1800),
  line('CN1', 'Road Co', t0 + 90 * D, '', 'Pune', 'Chakan', '', '', 'IGST 18%', -3924),
];
const creditRep = auditProspect(guessProspect({ invoices: creditRows, rates: rateRows }, true), now);
ok('a credit note is not billed twice and adds no finding', !creditRep.findings.length && !creditRep.queries.length, JSON.stringify(creditRep.findings));
ok('a credit note leaves the recoverable amount at zero and billed net of the credit', creditRep.recoverableInr === 0 && creditRep.billedInr === -1800, `${creditRep.recoverableInr} ${creditRep.billedInr}`);
// the same credit note as an accounting export writes it: amounts in parentheses, no minus sign (#1304)
const parenRows = creditRows.map((r) => (r[0] === 'CN1' ? r.map((c, i) => (i === 10 ? `(${c.slice(1)})` : c)) : r));
const parenPack = guessProspect({ invoices: parenRows, rates: rateRows }, true);
const parenRep = auditProspect(parenPack, now);
ok('a credit note with amounts in parentheses reads and offsets the original', !parenPack.errors.invoices.length && !parenRep.findings.length && parenRep.billedInr === -1800, JSON.stringify(parenPack.errors.invoices));

// ---- the report as a workbook ----
const sheets = reportSheets(rep, 'Acme Imports');
ok('the workbook has a summary, findings, queries and what was not checked', sheets.map((s) => s.title).join('|') === 'Recovery summary|Findings|Worth asking about|Not checked');
ok('the workbook is written for the prospect: no internal columns, and it says whose data it is', sheets.every((s) => s.audience === 'client' && exportColumns(s).length === s.columns.length && noteLines(s, now)[2].includes('not stored')));
const sim = reportSheets(auditProspect({ ...pack, simulated: true } as ProspectPack, now), 'Sample');
ok('a sample pack’s workbook says it is sample data', noteLines(sim[0], now)[2].startsWith('Simulated data'));

// ---- nothing is written anywhere ----
const src = readFileSync('src/kernel/prospect.ts', 'utf8') + readFileSync('src/kernel/prospectsample.ts', 'utf8');
const ui = ['src/ui/InvoiceCheck.tsx', 'src/ui/ProspectAudit.tsx', 'src/check/Check.tsx', 'src/check/main.tsx'].map((f) => readFileSync(f, 'utf8')).join('\n');
ok('the check itself is given no kernel, so it has nothing to write with', !/from '@\/kernel\/(kernel|store|work|providers|ai)/.test(readFileSync('src/ui/InvoiceCheck.tsx', 'utf8') + readFileSync('src/check/Check.tsx', 'utf8')));
ok('the audit never reaches the store', !/from '\.\/(store|kernel|work|providers)/.test(src) && !/fetch\(|localStorage|indexedDB/.test(src));
ok('the screen writes nothing: no events, no store, no browser storage, no network', !/\.record\(|\.put\(|publishCards|importReference|localStorage|sessionStorage|indexedDB|fetch\(|use\('db'\)/.test(ui));
ok('the screen warns before the page closes with a prospect’s data', /beforeunload/.test(ui));

// ---- the sample pack ----
const sp = sampleProspect(now);
const spr = auditProspect(guessProspect(sp, true), now);
const found = new Map<number, string[]>();
for (const f of spr.findings) found.set(f.row, [...(found.get(f.row) ?? []), f.kind]);
for (const q of spr.queries) if (q.row != null) found.set(q.row, [...(found.get(q.row) ?? []), q.kind]);
const want = sp.planted.filter((p) => p.kind !== 'within_tolerance');
const miss = want.filter((p) => !found.has(p.row));
ok('the sample pack: every planted problem is found', !miss.length, miss.map((p) => `${p.kind} row ${p.row}`).join(', '));
ok('the sample pack: the differences inside tolerance pass', sp.planted.filter((p) => p.kind === 'within_tolerance').every((p) => !spr.findings.some((f) => f.row === p.row)));
ok('the sample pack is marked as sample data', spr.simulated && spr.assumptions.some((a) => /Sample data/.test(a)));

// ---- the synthetic 4PL business as a prospect's files ----
const syn = buildSynth4pl({ seed: 7, now, scale: 0.5 });
const files = prospectFiles(syn);
const a = scoreProspect(files, false, now);
const b = scoreProspect(files, true, now);
const rate = (x: { caught: number; missed: number }) => x.caught / Math.max(1, x.caught + x.missed);
ok('synthetic business, invoices and rate cards only: 95% or more of planted problems caught', rate(a) >= 0.95, `${a.caught} of ${a.caught + a.missed}; missed ${Object.entries(a.byKind).filter(([, v]) => v.missed).map(([k, v]) => `${k} ${v.missed}: ${v.misses.join('; ')}`).join(' / ')}`);
ok('synthetic business: wrong alarms on 1% of clean invoices or fewer', a.falseAlarms / a.cleanInvoices <= 0.01, `${a.falseAlarms} of ${a.cleanInvoices}: ${a.falseExamples.join(' / ')}`);
for (const k of CATCHABLE.filter((x) => x !== 'base_overcharge')) ok(`synthetic business: every ${k.replace(/_/g, ' ')} caught`, (a.byKind[k]?.missed ?? 0) === 0, JSON.stringify(a.byKind[k]));
ok('synthetic business: differences inside tolerance pass', a.withinTolPassed === a.withinTol, `${a.withinTolPassed} of ${a.withinTol}`);
ok('synthetic business with the shipment export: demurrage, billing before delivery and missing proof of delivery caught too', ['demurrage_inflated', 'billed_before_delivery', 'billed_without_pod'].every((k) => !b.byKind[k] || b.byKind[k].missed === 0) && rate(b) >= 0.95, JSON.stringify(b.byKind));
ok('synthetic business with the export: wrong alarms on 1% of clean invoices or fewer', b.falseAlarms / b.cleanInvoices <= 0.01, `${b.falseAlarms} of ${b.cleanInvoices}: ${b.falseExamples.join(' / ')}`);
console.log(`synthetic business: without export ${a.caught} of ${a.caught + a.missed} caught, ${a.falseAlarms} of ${a.cleanInvoices} clean invoices flagged; with export ${b.caught} of ${b.caught + b.missed}, ${b.falseAlarms} flagged`);
done();
