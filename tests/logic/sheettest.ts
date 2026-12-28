// Spreadsheets in and out (#317): the column mapping is guessed from header names; every bad row is named with
// its own row number; orders, rate cards and carrier scorecards come out in the shapes the existing paths write;
// an exported workbook reopens with the same figures, says whether it is simulated, and a client's never carries
// margin, revenue or cost; a workbook this OS exported imports again as it is.
import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { SHEET_KINDS, exportColumns, guessMapping, normHeader, orderSheet, projectReported, rateCardSheet, readBack, readOrders, readRateCards, readScorecards, reportedRange, sheetRows, sampleOrderRows, sampleRateRows, sampleScoreRows, sheetDate, tableSheet, toRecords, toWorkbook, type SheetSpec } from '../../src/kernel/sheets';
import { sampleOrders } from '../../src/kernel/orders';
import { PROFILES } from '../../src/kernel/sim';
import { PARTIES } from '../../src/kernel/ref';
import type { CardState } from '../../src/kernel/audit';

const D = 864e5;
const now = Date.UTC(2026, 11, 18, 9, 30);

// ---------- orders ----------
const head = ['PO number', 'Customer', 'Ship from', 'Ship to', 'Cargo ready', 'Due date', 'Incoterm', 'SKU', 'Description', 'Quantity', 'Gross weight kg', 'CBM'];
const m = guessMapping(head, 'orders');
ok('the mapping is guessed from header names that differ from ours', m.po === 'PO number' && m.client === 'Customer' && m.origin === 'Ship from' && m.destination === 'Ship to' && m.ready === 'Cargo ready' && m.required === 'Due date' && m.weight === 'Gross weight kg' && m.volume === 'CBM' && m.qty === 'Quantity', JSON.stringify(m));
const orderRows = [
  head,
  ['PO-1', 'Kestrel', 'CNSHA', 'BHW', '05-01-2027 10:00', '30-01-2027', 'FOB', 'A1', 'Kettles', '100', '1200', '8'],
  ['PO-1', 'Kestrel', 'CNSHA', 'BHW', '05-01-2027 10:00', '30-01-2027', 'FOB', 'A2', 'Toasters', '50', '800', '4.5'],
  [],
  ['PO-2', 'Nobody Ltd', 'CNSHA', 'BHW', '05-01-2027 10:00', '30-01-2027', 'FOB', 'B1', 'Fans', '10', '100', '1'],
  ['PO-3', 'Kestrel', 'Atlantis', 'BHW', 'soon', '30-01-2027', 'FOB', 'C1', 'Fans', '10', 'heavy', '1'],
  ['', 'Kestrel', 'CNSHA', 'BHW', '05-01-2027', '30-01-2027', 'FOB', 'D1', 'Fans', '1', '1', '1'],
];
const ro = readOrders(orderRows, m, new Set(), 'dmy');
ok('rows with the same PO become one order with summed weight and volume', ro.orders.length === 1 && ro.orders[0].lines.length === 2 && ro.orders[0].weightKg === 2000 && ro.orders[0].volumeCbm === 12.5);
ok('every bad row is named with its spreadsheet row number', ro.errors.some((e) => e.row === 5 && /unknown client/.test(e.msg)) && ro.errors.some((e) => e.row === 6 && /unknown place "Atlantis"/.test(e.msg)) && ro.errors.some((e) => e.row === 6 && /weight/.test(e.msg)) && ro.errors.some((e) => e.row === 7 && /no PO/.test(e.msg)), JSON.stringify(ro.errors));
ok('a blank row is skipped but keeps the numbering', ro.rows === 5);
ok('an order already on record is not created twice', readOrders(orderRows, m, new Set([ro.orders[0].id]), 'dmy').errors.some((e) => /already exists/.test(e.msg)));
ok('a missing required column is one clear problem', readOrders(orderRows.map((r) => r.slice(0, 10)), guessMapping(head.slice(0, 10), 'orders'), new Set()).errors[0]?.msg.includes('Missing columns: Weight kg, Volume cbm. Choose matching columns'));
const sample = sampleOrderRows(sampleOrders(3, now, 7));
const rs = readOrders(sample, guessMapping(sample[0], 'orders'), new Set());
ok('the sample order file imports, with exactly its one bad row named', rs.orders.length === 3 && rs.errors.length === 1 && /unknown client/.test(rs.errors[0].msg), JSON.stringify(rs.errors));

// ---------- rate cards ----------
const rh = ['Vendor', 'POL', 'POD', 'Mode', 'Ccy', 'Per', 'Container type', 'Base rate', 'Effective from', 'Valid until'];
const rm = guessMapping(rh, 'rates');
ok('rate sheet columns are guessed', rm.carrier === 'Vendor' && rm.origin === 'POL' && rm.destination === 'POD' && rm.rate === 'Base rate' && rm.equipment === 'Container type' && rm.validTo === 'Valid until', JSON.stringify(rm));
const prev: CardState = { id: 'rc:MAEU:CNSHA:INNSA', version: 3, partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', mode: 'ocean', ccy: 'USD', basis: 'container', base: { '40HC': 1500 }, charges: [{ code: 'THC', amount: 120, ccy: 'USD', per: 'container' }], demurrage: { freeDays: 5, perDay: 90, ccy: 'USD' }, validFrom: now - 30 * D, validTo: now + D, publishedBy: 'u', publishedAt: 0, history: [] };
const rateRows = [
  rh,
  ['Maersk', 'CNSHA', 'INNSA', 'ocean', 'USD', 'container', '40HC', '1,650', '01-01-2027', '31-12-2027'],
  ['MAEU', 'CNSHA', 'INNSA', '', 'USD', 'container', '20GP', '1100', '01-01-2027', '31-12-2027'],
  ['Maersk', 'CNSHA', 'INNSA', 'air', 'USD', 'kg', '', '3', '01-01-2027', '31-12-2027'],
  ['Unknown Freight Co', 'INNSA', 'BHW', 'road', 'INR', 'trip', '', '40000', '', ''],
  ['Delhivery', 'INNSA', 'BHW', 'road', 'GBP', 'trip', '', '-5', '', ''],
];
const rr = readRateCards(rateRows, rm, new Map([[prev.id, prev]]), now, 'Spreadsheet: rates.xlsx');
const c = rr.cards.find((x) => x.id === prev.id);
ok('rows for one carrier and lane fill one card, the next version, keeping its other charges', rr.cards.length === 1 && !!c && c.version === 4 && c.base['40HC'] === 1650 && c.base['20GP'] === 1100 && c.charges.length === 1 && c.demurrage?.freeDays === 5 && c.source === 'Spreadsheet: rates.xlsx', JSON.stringify(rr.cards));
ok('a mode the carrier does not run, an unknown carrier, a bad currency and a bad rate are named by row', rr.errors.some((e) => e.row === 4 && /does not run air/.test(e.msg)) && rr.errors.some((e) => e.row === 5 && /unknown carrier/.test(e.msg)) && rr.errors.some((e) => e.row === 6 && /currency/.test(e.msg)) && rr.errors.some((e) => e.row === 6 && /rate/.test(e.msg)), JSON.stringify(rr.errors));
const only20 = readRateCards([rh, ['Maersk', 'CNSHA', 'INNSA', '', 'USD', 'container', '20GP', '1000', '', '']], rm, new Map([[prev.id, prev]]), now, 's');
ok('rates for equipment the file leaves out are kept from the current card, and listed as kept', only20.cards[0]?.base['40HC'] === 1500 && only20.cards[0].base['20GP'] === 1000 && only20.kept[prev.id]?.join() === '40HC', JSON.stringify(only20));
const fresh = readRateCards([rh, ['Delhivery', 'INNSA', 'IN-BHW-01', '', '', '', '', '42000', '', '']], rm, new Map(), now, 's');
ok('left-out mode, currency, basis and dates take the carrier mode, INR, its usual basis and a year from now', fresh.cards[0]?.mode === 'road' && fresh.cards[0].ccy === 'INR' && fresh.cards[0].basis === 'trip' && fresh.cards[0].base['*'] === 42000 && fresh.cards[0].version === 1 && fresh.cards[0].validFrom === now && fresh.cards[0].validTo === now + 365 * D, JSON.stringify(fresh));

ok('spreadsheet date forms read: 18 Dec 2026, 18-Dec-26 and 18 Dec 2026 14:30', sheetDate('18 Dec 2026', 'UTC') === Date.UTC(2026, 11, 18) && sheetDate('18-Dec-26', 'UTC') === Date.UTC(2026, 11, 18) && sheetDate('18 Dec 2026 14:30', 'UTC') === Date.UTC(2026, 11, 18, 14, 30), String(sheetDate('18 Dec 2026', 'UTC')));

// ---------- carrier scorecards ----------
const sh = ['Carrier', 'Period start', 'Period end', 'OTD', 'Invoice accuracy', 'Tender acceptance', 'Loads'];
const sm = guessMapping(sh, 'scores');
const sr = readScorecards([sh, ['Maersk', '2026-10-01', '2026-12-31', '93%', '0.97', '', '40'], ['HLCU', '2026-10-01', '2026-12-31', '88', '0.9', '75%', '20'], ['TCI', '2026-10-01', '2026-12-31', '140%', '', '', '3'], ['Nobody', '2026-10-01', '2026-09-01', '90', '', '', '']], sm, 'scores.xlsx');
const mae = sr.scores.find((s) => s.partyId === 'MAEU');
ok('scorecard shares read as percentages: "93%", "88" and, in a column of fractions, 0.97', !!mae && mae.onTimePct === 93 && mae.invoicePct === 97 && mae.tenderPct === undefined && mae.shipments === 40 && sr.scores.find((s) => s.partyId === 'HLCU')?.onTimePct === 88, JSON.stringify(sr.scores));
ok('a share over 100, an unknown carrier and a period that ends before it starts are named by row', sr.errors.some((e) => e.row === 4 && /between 0 and 100/.test(e.msg)) && sr.errors.some((e) => e.row === 5 && /unknown carrier/.test(e.msg)) && sr.errors.some((e) => e.row === 5 && /not after/.test(e.msg)), JSON.stringify(sr.errors));
ok('a reported share has a range from the carrier\'s own count, and none without one', (() => { const g = reportedRange(93, 40); return !!g && g.lo < 93 && g.hi > 93 && g.hi <= 100 && reportedRange(93, undefined) === null; })());
const again = { ...mae!, onTimePct: 91, source: 'scores-v2.xlsx' };
const proj = projectReported([{ type: 'CARRIER_SCORECARD_IMPORTED', score: mae }, { type: 'MILESTONE' }, { type: 'CARRIER_SCORECARD_IMPORTED', score: again }] as { type: string }[]);
ok('a later import of the same carrier and period replaces the earlier one', proj.get('MAEU')?.length === 1 && proj.get('MAEU')![0].onTimePct === 91);

// ---------- export ----------
const spec: SheetSpec = {
  title: 'Lane figures',
  audience: 'internal',
  simulated: true,
  columns: [
    { key: 'lane', label: 'Lane' },
    { key: 'shipments', label: 'Shipments', type: 'number' },
    { key: 'onTime', label: 'On time', type: 'percent', dp: 1 },
    { key: 'revenue', label: 'Revenue', type: 'money' },
    { key: 'margin', label: 'Margin', type: 'money', internal: true },
    { key: 'gp', label: 'Gross profit share', type: 'percent' },
    { key: 'delivered', label: 'Last delivered', type: 'datetime' },
  ],
  rows: [
    { lane: '=HYPERLINK("x")', shipments: 1234, onTime: 91.25, revenue: 1250000.5, margin: 125000, gp: 10, delivered: now - D },
    { lane: 'Shanghai → Nhava Sheva', shipments: 0, onTime: null, revenue: 10, margin: -2, gp: 0, delivered: null },
  ],
};
const bytes = XLSX.write(toWorkbook(XLSX, spec, now), { type: 'array', bookType: 'xlsx' });
const wb = XLSX.read(bytes, { type: 'array' });
const wbf = XLSX.read(bytes, { type: 'array', cellNF: true });
const back = readBack(XLSX, wb, spec.columns);
ok('a workbook reopens with the same figures: numbers stay numbers and dates come back to the minute', back.rows[0].shipments === 1234 && back.rows[0].onTime === 91.25 && back.rows[0].revenue === 1250000.5 && back.rows[0].margin === 125000 && Math.abs((back.rows[0].delivered as number) - (now - D)) < 1000, JSON.stringify(back.rows[0]));
ok('text that looks like a formula stays text', back.rows[0].lane === '=HYPERLINK("x")' && !wb.Sheets[wb.SheetNames[0]].A7?.f);
ok('an empty figure stays empty, not zero', back.rows[1].onTime == null && back.rows[1].shipments === 0);
ok('the workbook says the figures are simulated, and when it was made', back.notes[0] === 'Lane figures' && /^Simulated data/.test(back.notes[2]) && /Exported 2026-12-18 09:30 UTC/.test(back.notes[3]) && wb.Props?.Subject === 'Simulated data', JSON.stringify(back.notes));
ok('cells carry number formats, and the table has a filter', wbf.Sheets[wbf.SheetNames[0]].C7?.z === '0.0"%"' && wbf.Sheets[wbf.SheetNames[0]].B7?.z === '#,##0' && !!wb.Sheets[wb.SheetNames[0]]['!autofilter']);
const live = readBack(XLSX, XLSX.read(XLSX.write(toWorkbook(XLSX, { ...spec, simulated: false }, now), { type: 'array', bookType: 'xlsx' }), { type: 'array' }), spec.columns);
ok('a live workbook says so', live.notes[2] === 'Live workspace data.');
const client = { ...spec, audience: 'client' as const };
const cb = readBack(XLSX, XLSX.read(XLSX.write(toWorkbook(XLSX, client, now), { type: 'array', bookType: 'xlsx' }), { type: 'array' }), spec.columns);
ok('a client workbook drops margin, revenue, profit and internal columns, whatever the caller passed', cb.header.join('|') === 'Lane|Shipments|On time|Last delivered' && !Object.keys(cb.rows[0]).some((k) => /revenue|margin|gp/.test(k)), cb.header.join('|'));
ok('the client column rule catches cost by name too', exportColumns({ audience: 'client', columns: [{ key: 'x', label: 'Cost to serve' }, { key: 'freight_cost_inr', label: 'Freight' }, { key: 'y', label: 'Pieces' }] }).map((x) => x.label).join() === 'Pieces');
const ts = tableSheet({ columns: [{ name: 'shipment', type: 'text' }, { name: 'delivered_at', type: 'datetime' }, { name: 'weight', type: 'number', unit: 'kg' }, { name: 'on_time', type: 'boolean' }], rows: [{ shipment: 'S1', delivered_at: '2026-12-01T10:00:00.000Z', weight: 12.5, on_time: true }] }, { title: 'Shipments', audience: 'client', simulated: false });
ok('a feed table becomes a sheet with dates as dates and units in the column names', ts.rows[0].delivered_at === Date.UTC(2026, 11, 1, 10) && ts.columns[2].label === 'weight (kg)' && ts.rows[0].on_time === 'yes');

// ---------- round trip: export, then import again ----------
const rsheet = rateCardSheet([{ ...prev, base: { '40HC': 1500.75, '20GP': 950 } }], true);
const rbytes = XLSX.write(toWorkbook(XLSX, rsheet, now), { type: 'array', bookType: 'xlsx' });
const rwb = XLSX.read(rbytes, { type: 'array', cellDates: true });
const rrows = sheetRows(XLSX, rwb.Sheets[rwb.SheetNames[0]]);
ok('the note lines on top of an exported workbook are skipped when it is imported', toRecords(rrows).headers[0] === 'Carrier' && toRecords(rrows).records[0].row === 7);
const re = readRateCards(rrows, guessMapping(toRecords(rrows).headers, 'rates'), new Map([[prev.id, prev]]), now, 'again');
ok('exported rate cards import again as the next version with the same rates', re.errors.length === 0 && re.cards.length === 1 && re.cards[0].version === 4 && re.cards[0].base['40HC'] === 1500.75 && re.cards[0].base['20GP'] === 950, JSON.stringify(re));
// values, not what the number format shows
const vws = XLSX.utils.aoa_to_sheet([['Carrier', 'Origin', 'Destination', 'Rate', 'Valid from', 'PO'], ['Maersk', 'CNSHA', 'INNSA', 0, 0, 0]]);
vws.D2 = { t: 'n', v: 3.215, z: '0.00' };
vws.E2 = { t: 'n', v: 46023.5, z: 'dd mmm yyyy hh:mm' };
vws.F2 = { t: 'n', v: 123, z: '000000' };
const vwb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(vwb, vws, 'S');
const vrows = sheetRows(XLSX, XLSX.read(XLSX.write(vwb, { type: 'array', bookType: 'xlsx' }), { type: 'array', cellDates: true }).Sheets.S);
ok('a cell is read by its value: 3.215 shown as 3.22 imports as 3.215; a date as the sheet shows it; a zero-padded PO keeps its zeros', vrows[1][3] === '3.215' && vrows[1][4] === '01-01-2026 12:00' && vrows[1][5] === '000123', JSON.stringify(vrows[1]));
const os = orderSheet(ro.orders, false);
ok('the order sheet has one row per order with its totals', os.rows.length === 1 && os.rows[0].weight === 2000 && os.rows[0].lines === 2);
const lanes = PROFILES.flatMap((p) => p.legs).map((l, i) => {
  const ps = PARTIES.filter((x) => x.kind === l.mode);
  return { partyId: ps[i % ps.length].id, from: l.from, to: l.to, mode: l.mode };
});
const srate = sampleRateRows(lanes, 5);
const srr = readRateCards(srate, guessMapping(srate[0], 'rates'), new Map(), now, 'sample');
ok('the sample rate sheet imports, with exactly its one bad row named', srr.cards.length >= 4 && srr.errors.length === 1 && srr.errors[0].row === srate.length && /unknown carrier/.test(srr.errors[0].msg), JSON.stringify(srr.errors));
const sscore = sampleScoreRows(PARTIES.filter((p) => p.kind !== 'warehouse').map((p) => p.id), now, 5);
const ssr = readScorecards(sscore, guessMapping(sscore[0], 'scores'), 'sample');
ok('the sample scorecard imports, with exactly its one bad row named', ssr.scores.length === 6 && ssr.errors.length === 1 && /between 0 and 100/.test(ssr.errors[0].msg), JSON.stringify(ssr.errors));
// headers a rewritten sheet used in the nightly test run (#530)
const om = guessMapping(['PO no', 'Party', 'Pickup from', 'Ship to', 'Ready by', 'Delivery deadline', 'Desc', 'Weight', 'CBM'], 'orders');
ok('"Delivery deadline" is the required date and "Desc" the description', om.required === 'Delivery deadline' && om.description === 'Desc', JSON.stringify(om));
ok('"Deadline" alone is the required date too', guessMapping(['Deadline'], 'orders').required === 'Deadline');
ok('"Party" is not taken as the client: it can mean the carrier', om.client === '', JSON.stringify(om));
const ram = guessMapping(['Carrier', 'Orig', 'Destn', 'Veh Type', 'Rate'], 'rates');
ok('"Orig", "Destn" and "Veh Type" map to origin, destination and equipment', ram.origin === 'Orig' && ram.destination === 'Destn' && ram.equipment === 'Veh Type', JSON.stringify(ram));
ok('"Dest" is a destination as well', guessMapping(['Dest'], 'rates').destination === 'Dest');
// headers the 2026-12-20 format mining run found missed (#649); ambiguous words stay unmapped
const mined = [
  guessMapping(['Transit Hrs', 'Dwell Hrs', 'From Site', 'Customs Y/N', 'Client Names'], 'lanes'),
  guessMapping(['SWS Y/N', 'Item Description', 'UOM'], 'tariff'),
  guessMapping(['OT%', 'InvAcc %', 'Tender %', 'Total Shipments', 'From Period', 'To Period', 'Carrier Name'], 'scores'),
  guessMapping(['Reverse Charge (Y/N)', 'SLA Tier'], 'clients'),
  guessMapping(['Reverse Charge (Yes/No)', 'Feed Status'], 'parties'),
  guessMapping(['Facility Type', 'Ctry', 'Location Code'], 'sites'),
  guessMapping(['Src', 'Dest', 'Origin (Code)'], 'market'),
  guessMapping(['Diesel Rate', 'Lvl'], 'diesel'),
];
ok('mined headers map: transit/dwell hrs, SWS Y/N, OT%, reverse charge Y/N and the rest', mined[0].transitH === 'Transit Hrs' && mined[0].dwellH === 'Dwell Hrs' && mined[0].from === 'From Site' && mined[0].customs === 'Customs Y/N' && mined[0].clients === 'Client Names' && mined[1].swsApplies === 'SWS Y/N' && mined[1].description === 'Item Description' && mined[1].unit === 'UOM' && mined[2].onTime === 'OT%' && mined[2].invoices === 'InvAcc %' && mined[2].tenders === 'Tender %' && mined[2].shipments === 'Total Shipments' && mined[2].from === 'From Period' && mined[2].to === 'To Period' && mined[2].carrier === 'Carrier Name' && mined[3].reverseCharge === 'Reverse Charge (Y/N)' && mined[3].sla === 'SLA Tier' && mined[4].reverseCharge === 'Reverse Charge (Yes/No)' && mined[4].feed === 'Feed Status' && mined[5].kind === 'Facility Type' && mined[5].country === 'Ctry' && mined[5].code === 'Location Code' && mined[6].source === 'Src' && mined[6].destination === 'Dest' && mined[6].origin === 'Origin (Code)' && mined[7].price === 'Diesel Rate', JSON.stringify(mined));
ok('"Lvl" is a weather level, and ambiguous "RC" / "Y/N" are not taken as reverse charge', guessMapping(['Lvl'], 'weather').level === 'Lvl' && guessMapping(['RC', 'Y/N'], 'clients').reverseCharge === '');
const clashes = Object.entries(SHEET_KINDS).flatMap(([kind, spec]) => {
  const seen = new Map<string, string>();
  return spec.fields.flatMap((f) => [...new Set([f.label, ...f.aliases].map(normHeader))].flatMap((n) => {
    const other = seen.get(n);
    seen.set(n, f.key);
    return other && other !== f.key ? [`${kind}: "${n}" is both ${other} and ${f.key}`] : [];
  }));
});
ok('no header name means two fields within one sheet kind', clashes.length === 0, clashes.join('; '));
// the nightly run job's limit (#530 item 3): a slow free model at the default budget needs the hour
const wf = readFileSync('.github/workflows/test-program.yml', 'utf8');
const runJob = wf.slice(wf.indexOf('\n  run:'), wf.indexOf('\n  scorecard:'));
ok('the nightly test program run job allows 60 minutes', /timeout-minutes:\s*60\b/.test(runJob), runJob.slice(0, 200));
done();
