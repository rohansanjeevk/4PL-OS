// Connect your data (#1204): awkward shipment spreadsheets read into shipments. Real workbooks are built and read back,
// so merged cells, date cells and typed dates go through SheetJS as a person's file would.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as XLSX from 'xlsx';
import { ok, done } from './_ok';
import { cleanRows, dateStyle, findTable, plainNumber, questions, readDate, sheetTable, suggestMatches, unitIn, withCurrency, type Answers } from '../../src/kernel/sheetclean';
import { importEvents, matchPlace, modeOf, readShipments, SHIPMENT_FIELDS, SHIPMENT_SPEC, untouched, withdrawEvents, type NamePick, type ShipSheetInput } from '../../src/kernel/shipsheet';
import { gazetteerFrom } from '../../src/kernel/places';
import { parseCsv } from '../../src/kernel/intake';
import { applyReference, LOC, PARTY } from '../../src/kernel/ref';
import { project } from '../../src/kernel/projector';
import { projectReference } from '../../src/kernel/work';
import { liveShips } from '../../src/kernel/livemap';
import { connectionPlan, feedSources, noFeedServer, sourceFor, sourceId, unlocks, type DataSource } from '../../src/kernel/datafeeds';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 23, 6);
const g = gazetteerFrom(JSON.parse(gunzipSync(readFileSync('src/assets/places.gz.wasm')).toString('utf8')));
applyReference({ clients: [], parties: [], locations: [], lanes: [] }, false); // the live workspace: no sample clients

type Cell = string | number | Date | null;
const book = (rows: Cell[][], merges: string[] = []) => {
  const ws = XLSX.utils.aoa_to_sheet(rows, { cellDates: true, UTC: true } as XLSX.AOA2SheetOpts);
  ws['!merges'] = merges.map((m) => XLSX.utils.decode_range(m));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Report');
  const back = XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array', cellDates: true });
  return sheetTable(XLSX, back.Sheets.Report);
};
const open = (raw: string[][], remembered = {}) => {
  const t = findTable(raw, SHIPMENT_FIELDS);
  const matches = suggestMatches(t, SHIPMENT_FIELDS, SHIPMENT_SPEC, remembered);
  const mapping = Object.fromEntries(matches.map((m) => [m.field.key, m.column]));
  return { t, matches, mapping, qs: questions(t, mapping, SHIPMENT_SPEC) };
};
const read = (raw: string[][], a: Answers = {}, more: Partial<ShipSheetInput> = {}) => {
  const o = open(raw);
  return { ...o, r: readShipments({ clean: cleanRows(o.t, o.mapping, SHIPMENT_SPEC, a), mapping: o.mapping, fixed: {}, picks: {}, gaz: g, ships: [], withdrawn: new Set(), now: NOW, ...more }) };
};
const msgs = (r: { refused: { row: number; msg: string }[] }) => r.refused.map((x) => `${x.row}: ${x.msg}`).join(' | ');

// ---- cells
ok('a day above 12 settles which way round', readDate('13/04/2026').iso === '2026-04-13' && readDate('04/13/2026').iso === '2026-04-13');
ok('03/04 alone is ambiguous', !!readDate('03/04/2026').ambiguous && readDate('03/04/2026', 'mdy').iso === '2026-03-04' && readDate('03/04/2026', 'dmy').iso === '2026-04-03');
ok('05/05 is not', readDate('05/05/2026').iso === '2026-05-05');
ok('names of months, both orders', readDate('18-Dec-26').iso === '2026-12-18' && readDate('Dec 18, 2026').iso === '2026-12-18' && readDate('Fri 18th December 2026').iso === '2026-12-18');
ok('an afternoon time stays in the afternoon', readDate('18/12/2026 2:30 PM').iso === '2026-12-18 14:30' && readDate('18/12/2026 12:05 am').iso === '2026-12-18 00:05');
ok('Excel day numbers', readDate('46374').iso === '2026-12-18' && readDate('46374.5').iso === '2026-12-18 12:00', JSON.stringify(readDate('46374.5')));
ok('nonsense and impossible dates are not read', !readDate('31/02/2026').iso && !readDate('next week').iso && !readDate('18/12/2026 or 19').iso);
ok('a column that contradicts itself is mixed', dateStyle([{ row: 2, v: '13/04/2026' }, { row: 3, v: '04/13/2026' }]).state === 'mixed');
const sourceDates = { headers: ['Date'], headerRow: 1, rows: [['Date'], ['13/04/2026'], ['03/04/2026']], skipped: [], records: 2 };
const autoDates = cleanRows(sourceDates, { date: 'Date' }, { dates: ['date'], numbers: [] }, {});
const savedDates = cleanRows(sourceDates, { date: 'Date' }, { dates: ['date'], numbers: [] }, { 'date:Date': 'mdy' });
ok('a saved source date order takes precedence for ambiguous cells', autoDates.rows[2][0] === '2026-04-03' && savedDates.rows[2][0] === '2026-03-04' && savedDates.rows[1][0] === '2026-04-13');
ok('numbers as written in India, the US and Europe', plainNumber('1,23,456') === 123456 && plainNumber('8,400.5') === 8400.5 && plainNumber('8.400,50') === 8400.5 && plainNumber('12,5') === 12.5 && plainNumber('8.400', true) === 8400);
ok('units named, and "ton" left open', unitIn('Gross Wt (KGS)') === 'kg' && unitIn('12.5MT') === 't' && unitIn('18000lbs') === 'lb' && unitIn('Weight (tons)') === undefined);
ok('modes', modeOf('FCL') === 'ocean' && modeOf('Air Freight') === 'air' && modeOf('FTL') === 'road' && modeOf('By Rail') === 'rail' && modeOf('Express') === undefined);

// ---- 1. merged title, odd headers, merged client cells, a total, typed dates with one that settles them, mixed units
const one = book(
  [
    ['ACME FOODS PVT LTD : Shipment tracker', null, null, null, null, null, null, null, null, null],
    ['As on', '22-Dec-2026', null, null, null, null, null, null, null, null],
    ['Consignee A/c', 'Job #', 'Mode of Transport', 'Port of Loading', 'Port of Discharge', 'ETD (planned)', 'ETA (planned)', 'Gross Wt', 'Shipping Line', 'Container No.'],
    ['Acme Foods Pvt Ltd', 'AF-101', 'FCL', 'Nhava Sheva', 'Rotterdam', '14/12/2026', '10/01/2027', '18,400 kg', 'Maersk', 'MSKU1234565'],
    [null, 'AF-102', 'FCL', 'Mundra', 'Felixstowe', '05/12/2026', '02/01/2027', '12.5 MT', 'Hapag-Lloyd', 'HLXU7654321'],
    [null, 'AF-103', 'AIR', 'Mumbai', 'Frankfurt', '24/12/2026', '25/12/2026', '640', 'LH', ''],
    ['Total', null, null, null, null, null, null, '31540', null, null],
  ],
  ['A1:J1', 'A4:A6'],
);
{
  const o = open(one);
  ok('1: the header is found under the title rows', o.t.headerRow === 3 && o.t.records === 3, `${o.t.headerRow} ${o.t.records}`);
  ok('1: the total is skipped, and said', o.t.skipped.length === 1 && o.t.skipped[0].row === 7);
  ok('1: odd headers are matched', o.mapping.origin === 'Port of Loading' && o.mapping.depart === 'ETD (planned)' && o.mapping.weight === 'Gross Wt' && o.mapping.carrier === 'Shipping Line' && o.mapping.container === 'Container No.' && o.mapping.ref === 'Job #', JSON.stringify(o.mapping));
  ok('1: a note in brackets does not make a name doubtful', o.matches.find((m) => m.field.key === 'depart')!.how === 'name');
  const close = open([['Customer A/c', 'Order date', 'From', 'To'], ['Acme', '12-12-2026', 'Pune', 'Nagpur']]).matches;
  ok('1: a close name is marked for a person', close.find((m) => m.field.key === 'client')!.how === 'similar');
  ok('1: a column of dates is never the shipment number', close.find((m) => m.field.key === 'ref')!.column === '', close.find((m) => m.field.key === 'ref')!.column);
  // AF-102's 05/12 could be 12 May: but 14/12 and 24/12 settle the departure column; the arrival column has 25/12
  ok('1: only the weight with no unit is asked', o.qs.map((q) => q.id).join() === 'unit', o.qs.map((q) => q.id).join());
  const m = { ...o.mapping, client: 'Consignee A/c' };
  const { r } = read(one, { unit: 'kg' }, { mapping: m });
  ok('1: three shipments ready', r.ready.length === 3 && !r.refused.length, msgs(r));
  ok('1: the merged client covers its rows', r.ready.every((s) => s.input.clientId === r.add.clients[0].id) && r.add.clients.length === 1);
  ok('1: tonnes become kilograms', r.ready.find((s) => s.rows[0] === 5)!.input.weightKg === 12500 && r.ready.find((s) => s.rows[0] === 4)!.input.weightKg === 18400);
  ok('1: Mumbai by air is the airport, Felixstowe a new port', r.ready.find((s) => s.rows[0] === 6)!.input.legs[0].from === 'BOM' && r.add.locations.length === 1 && r.add.locations[0].kind === 'port' && r.add.locations[0].country === 'GB', r.add.locations.map((l) => l.name).join());
  ok('1: 05/12 is 5 December, at noon in Mundra', new Date(r.ready.find((s) => s.rows[0] === 5)!.input.legs[0].departAt).toISOString() === '2026-12-05T06:30:00.000Z');

  // ---- to the map
  const evs: KernelEvent[] = [
    ...r.add.clients.map((client) => ({ id: 'c', aggregateId: 'r', shipmentId: '_ref', occurredAt: NOW, recordedAt: NOW, source: 'manual', actor: 'me', type: 'REF_CLIENT_SET', client }) as KernelEvent),
    ...r.add.locations.map((location) => ({ id: 'l', aggregateId: 'r', shipmentId: '_ref', occurredAt: NOW, recordedAt: NOW, source: 'manual', actor: 'me', type: 'REF_LOCATION_SET', location }) as KernelEvent),
    ...importEvents(r, { importId: 'i1', now: NOW, me: 'me', count: 0 }),
  ];
  applyReference(projectReference(evs), false);
  const ships = project(evs, NOW);
  const live = liveShips(ships.values(), NOW, new Set());
  // nothing says the two ships left, so the map keeps them at their port, and the import says how many
  ok('1: on the map, and not said to have left', ships.size === 3 && live.map((x) => x.place).sort().join() === 'notStarted,waiting,waiting' && r.unsaid === 2, live.map((x) => x.place).join());
  const said = importEvents(read(one, { unit: 'kg' }, { mapping: m, leftAsPlanned: true }).r, { importId: 'i1', now: NOW, me: 'me', count: 0 });
  const sailing = liveShips(project([...evs.filter((e) => e.shipmentId === '_ref'), ...said], NOW).values(), NOW, new Set());
  ok('1: once a person says they left as planned, they are at sea', sailing.filter((x) => x.place === 'moving').length === 2 && said.filter((e) => e.type === 'MILESTONE').every((e) => /confirmed by the person/.test((e as { note?: string }).note ?? '')), sailing.map((x) => x.place).join());
  ok('1: no actual time was made up', evs.every((e) => e.type !== 'MILESTONE'));

  // the same file again adds nothing
  const again = read(one, { unit: 'kg' }, { mapping: m, ships: ships.values() }).r;
  ok('1: the same file again adds nothing', again.ready.length === 0 && again.already.length === 3 && !again.updates.length, `${again.ready.length} ${again.already.length} ${msgs(again)}`);

  // next week's file: one left, one moved
  const later = one.map((x) => [...x]);
  later[2].push('ATD');
  later[3].push('15/12/2026');
  later[4][6] = '09/01/2027';
  const up = read(later, { unit: 'kg' }, { mapping: { ...m, departed: 'ATD' }, ships: ships.values() }).r;
  ok('1: a later file adds what is new', up.updates.length === 2 && up.already.length === 1 && up.updates.some((u) => u.what.join().includes('left 15 Dec 2026')) && up.updates.some((u) => u.what.join().includes('now expected 9 Jan 2027')), JSON.stringify(up.updates.map((u) => u.what)) + msgs(up));
  const evs2 = [...evs, ...importEvents(up, { importId: 'i2', now: NOW + 1, me: 'me', count: 3 })];
  const s2 = project(evs2, NOW + 1);
  ok('1: the updates are events on the same shipments', s2.size === 3 && [...s2.values()].some((s) => s.legs[0].milestones.find((x) => x.code === 'DEPARTED')!.act != null) && [...s2.values()].some((s) => s.legs[0].milestones.find((x) => x.code === 'ARRIVED')!.est != null));

  // taken back out, then imported again
  const ids = [...s2.keys()];
  ok('1: an untouched import can be taken out', [...s2.values()].every(untouched));
  const evs3 = [...evs2, ...withdrawEvents(ids, s2, { importId: 'i1', reason: 'wrong file', now: NOW + 2, me: 'me' })];
  ok('1: and leaves every screen, with its events kept', project(evs3, NOW + 2).size === 0 && evs3.length > evs2.length);
  const back = read(one, { unit: 'kg' }, { mapping: m, withdrawn: new Set(ids) }).r;
  ok('1: imported again after that, the shipments are new', back.ready.length === 3 && back.ready.every((s) => !ids.includes(s.id)));
  const touched = [...s2.values()][0] as ShipmentState;
  ok('1: one that somebody worked on stays', !untouched({ ...touched, events: [...touched.events, { ...touched.events[0], type: 'EXC_COMMENT', exceptionId: 'x', text: 'y' } as KernelEvent] }));
}

// ---- 2. every date ambiguous: asked, and nothing is read until it is answered
const two = parseCsv('Shipment report for December\nShipment no;From;To;Mode;Pickup date;Delivery date;Weight kg;Transporter\nT1;Pune;Nagpur;Road;03/04/2026;05/04/2026;8.400,5;TCI Freight\nT2;Pune;Nagpur;Road;04/04/2026;06/04/2026;900;TCI Freight\n');
{
  const o = open(two);
  ok('2: a title line does not spoil a semicolon file', o.t.headers.length === 8 && o.t.headerRow === 2, o.t.headers.join('|'));
  ok('2: both date columns are asked', o.qs.map((q) => q.id).join() === 'date:Pickup date,date:Delivery date' && o.qs[0].options.map((x) => x.label).join() === '3 April (day first),4 March (month first)', JSON.stringify(o.qs.map((q) => q.options)));
  const none = read(two).r;
  ok('2: unanswered, both rows are refused and none is guessed', none.ready.length === 0 && /could be two dates/.test(msgs(none)), msgs(none));
  const yes = read(two, { 'date:Pickup date': 'dmy', 'date:Delivery date': 'dmy' }, { fixed: { client: 'KES' } }).r;
  ok('2: answered, they are read', yes.ready.length === 2 && yes.ready[0].input.weightKg === 8400.5 && new Date(yes.ready[0].input.legs[0].departAt).toISOString().startsWith('2026-04-03'), msgs(yes));
  ok('2: no client column, and none chosen, is said', /whose freight/.test(msgs(read(two, { 'date:Pickup date': 'dmy', 'date:Delivery date': 'dmy' }).r)));
}

// ---- 3. real date cells next to typed ones, two-row header, repeated header, legs and split loads, bad rows
const three = book([
  ['', '', '', '', 'Planned', '', 'Actual', '', '', ''],
  ['Shipment', 'Mode', 'Origin', 'Destination', 'Departure', 'Arrival', 'Departure', 'Arrival', 'Weight (kg)', 'Carrier'],
  ['L1', 'Road', 'Ludhiana', 'Mundra', new Date(Date.UTC(2026, 11, 10)), new Date(Date.UTC(2026, 11, 12)), '10-12-2026', '12-12-2026', 9000, 'VRL'],
  ['L1', 'Sea', 'Mundra', 'Jebel Ali', new Date(Date.UTC(2026, 11, 16)), new Date(Date.UTC(2026, 11, 28)), '17-12-2026', '', 9000, 'MAEU'],
  ['S1', 'Road', 'Tiruppur', 'Chennai', '20-12-2026', '21-12-2026', '', '', 1200, 'Speedy Movers'],
  ['S1', 'Road', 'Tiruppur', 'Chennai', '20-12-2026', '21-12-2026', '', '', 800, 'Speedy Movers'],
  ['Shipment', 'Mode', 'Origin', 'Destination', 'Departure', 'Arrival', 'Departure', 'Arrival', 'Weight (kg)', 'Carrier'],
  ['X1', 'Rail', 'Pune', 'Delhi', '20-12-2026', '22-12-2026', '', '', 500, 'TCI'],
  ['X2', 'Road', 'Pune', 'Delhi', '22-12-2026', '20-12-2026', '', '', 500, 'TCI'],
  ['X3', 'Road', 'Pune', 'Delhi', '20-12-2026', '22-12-2026', '', '', '', 'TCI'],
  ['X4', 'Road', 'Pune', 'Zzyzx Yard 9', '20-12-2026', '22-12-2026', '', '', 100, 'TCI'],
  ['X5', 'Sea', 'Mundra', 'Jebel Ali', '20-12-2026', '30-12-2026', '25-12-2026', '', 100, 'MAEU'],
], ['E1:F1', 'G1:H1']);
{
  const o = open(three);
  ok('3: a two-row header gives each column its own name', o.t.headers.includes('Planned Departure') && o.t.headers.includes('Actual Departure'), o.t.headers.join('|'));
  ok('3: planned and actual go to the right fields', o.mapping.depart === 'Planned Departure' && o.mapping.departed === 'Actual Departure' && o.mapping.arrived === 'Actual Arrival', JSON.stringify(o.mapping));
  ok('3: the repeated header is skipped', o.t.skipped.some((x) => x.row === 7));
  ok('3: nothing to ask: the typed dates settle themselves', !o.qs.filter((q) => q.id.includes('Planned')).length);
  const { r } = read(three, { 'date:Actual Departure': 'dmy', 'date:Actual Arrival': 'dmy' }, { fixed: { client: 'KES' } });
  const l1 = r.ready.find((s) => s.input.refs['Shipment no'] === 'L1')!;
  ok('3: two rows that run on are one shipment with two legs', l1?.input.legs.length === 2 && l1.input.legs[0].to !== undefined, msgs(r));
  ok('3: with the actual times the file gives, and only those', l1.actuals.map((a) => `${a.legSeq}${a.code}`).join() === '1PICKED_UP,1ARRIVED,2DEPARTED', l1.actuals.map((a) => `${a.legSeq}${a.code}`).join());
  const s1 = r.ready.find((s) => s.input.refs['Shipment no'] === 'S1')!;
  ok('3: two rows for one leg are added together', s1?.input.weightKg === 2000 && s1.input.legs.length === 1);
  ok('3: a carrier not on record is added as a road carrier', r.add.parties.length === 1 && r.add.parties[0].kind === 'road' && r.add.parties[0].name === 'Speedy Movers' && !PARTY[r.add.parties[0].id]);
  const by = (n: number) => r.refused.filter((x) => x.row === n).map((x) => x.msg).join('; ');
  ok('3: bad rows say why', /rail/.test(by(8)) && /before it leaves/.test(by(9)) && by(10) === 'no weight' && /not settled/.test(by(11)) && /in the future/.test(by(12)), msgs(r));
  ok('3: and nothing half read goes in', r.ready.length === 2, String(r.ready.length));
  const ask = r.names.find((n) => n.text === 'Zzyzx Yard 9')!;
  ok('3: an unknown place is asked, not placed', !ask.sure && r.names[0].sure === false);
  const picks: Record<string, NamePick> = { [ask.key]: { use: 'DEL' } };
  ok('3: settled by hand, its row goes in', read(three, { 'date:Actual Departure': 'dmy', 'date:Actual Arrival': 'dmy' }, { fixed: { client: 'KES' }, picks }).r.ready.length === 3);
}

// ---- places
const place = (t: string, mode: 'ocean' | 'air' | 'road') => matchPlace(t, mode, 'to', g);
ok('a town with a country', place('Lyon, France', 'road').sure && (place('Lyon, France', 'road').suggest as { add: { country: string } }).add.country === 'FR');
ok('a UN/LOCODE with a space', JSON.stringify(place('NL RTM', 'ocean').suggest) === '{"use":"NLRTM"}');
ok('several towns of one name are asked', !place('Newark', 'road').sure || 'use' in place('Newark', 'road').suggest!, place('Newark', 'road').why);
ok('two airports in one city are asked', !place('Shanghai', 'air').sure && place('Shanghai', 'air').others.length >= 2, place('Shanghai', 'air').why);
ok('a sea shipment is never put at an airport or a town', !place('Pune', 'ocean').sure);
ok('a port under its city’s name is the one on record', JSON.stringify(place('Shanghai', 'ocean').suggest) === '{"use":"CNSHA"}' && !!LOC.CNSHA);

// ---- master bills shared by two shipments
{
  const lcl = parseCsv('Shipment no,Mode,From,To,ETD,ETA,Weight kg,Carrier,MBL\nA,LCL,INNSA,NLRTM,2026-12-01,2026-12-28,500,MAEU,MB1\nB,LCL,INNSA,NLRTM,2026-12-01,2026-12-28,700,MAEU,MB1\n');
  const r = read(lcl, {}, { fixed: { client: 'KES' } }).r;
  ok('two shipments under one master bill stay two', r.ready.length === 2, msgs(r));
  const first = project(importEvents({ ready: [r.ready[0]], updates: [] }, { importId: 'x', now: NOW, me: 'me', count: 0 }), NOW);
  const next = read(lcl, {}, { fixed: { client: 'KES' }, ships: first.values() }).r;
  ok('and one already here does not hide the other', next.already.length === 1 && next.ready.length === 1);
}
// ---- rates: currency asked only when the file does not say
{
  const F = { dates: ['validFrom', 'validTo'], numbers: ['rate'], currency: 'currency' };
  const t = findTable([['Carrier', 'Origin', 'Destination', 'Rate'], ['MAEU', 'INNSA', 'NLRTM', '1,850'], ['HLCU', 'INNSA', 'NLRTM', '$1,900']], [{ key: 'carrier', label: 'Carrier', aliases: [] }, { key: 'rate', label: 'Rate', aliases: [] }]);
  const m = { carrier: 'Carrier', rate: 'Rate' };
  ok('the currency is asked for the row that leaves it out', questions(t, m, F).map((q) => q.id).join() === 'currency' && /Row 2/.test(questions(t, m, F)[0].detail));
  const w = withCurrency(t, cleanRows(t, m, F, { currency: 'INR' }).rows, m, { currency: 'INR' });
  ok('and a sign in the cell is kept', w.rows[1].at(-1) === 'INR' && w.rows[2].at(-1) === 'USD' && w.rows[2][3] === '1900', JSON.stringify(w.rows));
}
// ---- sources, feeds, the plan
{
  const s: DataSource = { id: sourceId('shipments', 'Weekly report'), name: 'Weekly report', holds: 'shipments', mapping: { origin: 'Port of Loading', depart: 'ETD (planned)' }, answers: { unit: 'kg' } };
  const b = { aggregateId: '_', shipmentId: '_', occurredAt: NOW, recordedAt: NOW, source: 'manual', actor: 'me' };
  const evs = [
    { ...b, id: '1', type: 'DATA_SOURCE_SET', dataSource: s },
    { ...b, id: '2', type: 'DATA_IMPORTED', importId: 'i1', sourceId: s.id, sourceName: s.name, holds: 'shipments', file: 'a.xlsx', columns: ['x'], got: 5, taken: 3, updated: 0, already: 0, refused: 2, reasons: [] },
    { ...b, id: '3', source: 'edi', type: 'MILESTONE', classifier: 'ACT', code: 'DEPARTED', legSeq: 1, at: NOW, locationId: 'INNSA' },
  ] as unknown as KernelEvent[];
  const f = feedSources(evs);
  ok('the list of feeds holds the file and the EDI messages', f.length === 2 && f.find((x) => x.kind === 'sheet')!.runs[0].refused === 2);
  ok('what nobody recorded as refused is left out, not zero', f.find((x) => x.kind === 'edi')!.runs[0].refused === undefined);
  ok('the next file from a source is recognised by its columns', sourceFor([s], 'shipments', ['Port of Loading', 'ETD (planned)', 'x'])?.id === s.id && !sourceFor([s], 'shipments', ['Other']));
  ok('and starts from what was confirmed', open(one, s.mapping).matches.find((m) => m.field.key === 'depart')!.how === 'remembered');
  const none = { shipments: 0, orders: 0, rates: 0, status: false, connection: false };
  const pl = connectionPlan({ systems: ['sap'], arrives: ['mail', 'edi'], carriers: ['MAEU'] }, { artifact: true, canSimulate: false, gmail: false, server: noFeedServer }, none);
  ok('the plan starts with shipments', pl[0].id === 'shipments' && pl[0].state === 'now');
  ok('a route that needs the server says it waits, and for what', pl.filter((x) => ['system', 'tracking', 'schedule'].includes(x.id)).every((x) => x.state === 'waits' && /server/.test(x.note ?? '')));
  ok('nothing is unlocked with no data', unlocks(none).every((u) => !u.on));
}
done();
