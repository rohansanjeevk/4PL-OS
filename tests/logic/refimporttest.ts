// Reference data from a spreadsheet (#371): the column mapping is guessed from header names; every bad row is
// named with its row number before anything is written; a re-import matches by id, code or name and counts what
// is added, changed and left alone; built-in records cannot be changed; a supplier goes on the sites sheet; a site
// takes its country's time zone only when that is unambiguous; the export and template import again as they are.
import * as XLSX from 'xlsx';
import { ok, done } from './_ok';
import { guessMapping, sheetRows, toWorkbook } from '../../src/kernel/sheets';
import { readClients, readParties, readSites, refSheet, refTemplate, sampleRefRows, SUPPLIER_TO_SITES, type RefKnown } from '../../src/kernel/refsheets';
import { CLIENTS, LOCATIONS, PARTIES, type Client, type Location, type Party } from '../../src/kernel/ref';

const known = <T extends { id: string }>(builtin: T[], added: (T & { removed?: boolean })[] = []): RefKnown<T & { name: string }> => {
  const ids = new Set(builtin.map((x) => x.id));
  const list = [...builtin, ...added] as (T & { name: string; removed?: boolean })[];
  return { list, builtin: (id) => ids.has(id), taken: (id) => list.some((x) => x.id === id) };
};
const now = Date.UTC(2026, 11, 18, 9, 30);

// ---------- clients ----------
const ch = ['Customer', 'Display name', 'Tier'];
const cm = guessMapping(ch, 'clients');
ok('client columns are guessed from header names that differ from ours', cm.name === 'Customer' && cm.short === 'Display name' && cm.sla === 'Tier' && cm.id === '', JSON.stringify(cm));
const acme: Client & { removed?: boolean } = { id: 'ACME-FOODS', name: 'Acme Foods Pvt Ltd', short: 'Acme', sla: 'standard' };
const kc = known<Client>(CLIENTS, [acme, { id: 'GONE', name: 'Gone Traders', short: 'Gone', sla: 'standard', removed: true }]);
const rc = readClients(
  [
    ch,
    ['Acme Foods Pvt Ltd', 'Acme', 'standard'], // 2: the same: left alone
    ['Kestrel Home Appliances', 'Kestrel', 'standard'], // 3: built in, the same: left alone
    ['Aurum Pharma', 'Aurum', 'standard'], // 4: built in, different: a problem
    ['Harbourline Foods', '', 'Premium'], // 5: new
    ['Harbourline Foods', '', 'premium'], // 6: the same as row 5
    ['Gone Traders', 'Gone', 'standard'], // 7: removed: restored
    ['Q', '', 'gold'], // 8: too short, bad tier
    [], // blank: skipped
    ['Nimbus Electronics', '', ''], // 10: new, standard
  ],
  cm,
  kc,
);
ok('a re-import counts what is added, changed and left alone', rc.counts.added === 2 && rc.counts.changed === 1 && rc.counts.unchanged === 2, JSON.stringify(rc.counts));
ok('only rows that differ are written', rc.write.map((w) => w.row).join(',') === '5,7,10', rc.write.map((w) => w.row).join(','));
ok('every bad row is named with its spreadsheet row number', rc.errors.some((e) => e.row === 4 && /built in/.test(e.msg)) && rc.errors.some((e) => e.row === 6 && /same record as row 5/.test(e.msg)) && rc.errors.some((e) => e.row === 8 && /too short/.test(e.msg)) && rc.errors.some((e) => e.row === 8 && /gold/.test(e.msg)), JSON.stringify(rc.errors));
ok('a new client gets a short id that is not taken, a short name and its tier', rc.write[0].rec.id.startsWith('HARBOURLINE') && !kc.taken(rc.write[0].rec.id) && rc.write[0].rec.short === 'Harbourline' && rc.write[0].rec.sla === 'premium' && rc.write[2].rec.sla === 'standard');
ok('a removed client named again is restored', rc.write[1].status === 'change' && rc.write[1].rec.id === 'GONE' && rc.write[1].changes.includes('restored'));
const byId = readClients([['Id', 'Client name', 'Short name', 'Service level'], ['acme-foods', 'Acme Foods Pvt Ltd', 'Acme', 'premium']], guessMapping(['Id', 'Client name', 'Short name', 'Service level'], 'clients'), kc);
ok('a row with an id updates that record and names the fields that change', byId.counts.changed === 1 && byId.write[0].rec.id === 'ACME-FOODS' && byId.write[0].changes.join() === 'Service level', JSON.stringify(byId.write));
ok('a missing required column is one clear problem', readClients([['Short name'], ['A']], guessMapping(['Short name'], 'clients'), kc).errors[0]?.msg === 'Missing columns: Client name');
const two = readClients([['Client name'], ['Acme Foods Asia'], ['Acme Foods Asia Pacific']], guessMapping(['Client name'], 'clients'), kc);
ok('two new rows never get the same id', two.write.length === 2 && two.write[0].rec.id !== two.write[1].rec.id && !two.write.some((w) => w.rec.id === 'ACME-FOODS'), two.write.map((w) => w.rec.id).join());

// ---------- carriers and warehouses ----------
const ph = ['Carrier name', 'Type', 'SCAC', 'Status feed'];
const pm = guessMapping(ph, 'parties');
ok('carrier columns are guessed', pm.name === 'Carrier name' && pm.kind === 'Type' && pm.code === 'SCAC' && pm.feed === 'Status feed', JSON.stringify(pm));
const kp = known<Party>(PARTIES);
const rp = readParties(
  [
    ph,
    ['Konkan Roadways', 'road haulier', 'KRW', ''],
    ['Maersk', 'ocean', 'MAEU', 'DCSA T&T 2.2'], // built in, the same: left alone
    ['Precision Castings', 'supplier', '', ''],
    ['Sky Cargo', 'rocket', 'SKY', ''],
    ['Chakan Warehousing', '3PL', '', 'WMS CSV'],
  ],
  pm,
  kp,
);
ok('carriers and warehouses are read with their type, code and feed', rp.counts.added === 2 && rp.counts.unchanged === 1 && rp.write[0].rec.kind === 'road' && rp.write[0].rec.code === 'KRW' && rp.write[0].rec.feed === 'Manual / email' && rp.write[1].rec.kind === 'warehouse', JSON.stringify(rp.write.map((w) => w.rec)));
ok('a supplier row says suppliers go on the sites sheet', rp.errors.some((e) => e.row === 4 && e.msg === SUPPLIER_TO_SITES));
ok('an unknown type is a problem on its row', rp.errors.some((e) => e.row === 5 && /not ocean, air, road or warehouse/.test(e.msg)));
const byCode = readParties([ph, ['Konkan Road Lines', 'road', 'KRW', '']], pm, known<Party>(PARTIES, [rp.write[0].rec]));
ok('a re-import matches a carrier by its code and changes its name', byCode.counts.changed === 1 && byCode.write[0].rec.id === rp.write[0].rec.id && byCode.write[0].changes.join() === 'Name');

// ---------- sites ----------
const sh = ['Site name', 'Type', 'Code', 'Country', 'Lat', 'Lon', 'Time zone'];
const sm = guessMapping(sh, 'sites');
ok('site columns are guessed', sm.name === 'Site name' && sm.kind === 'Type' && sm.lat === 'Lat' && sm.lon === 'Lon' && sm.tz === 'Time zone' && sm.country === 'Country', JSON.stringify(sm));
const ks = known<Location>(LOCATIONS);
const rs = readSites(
  [
    sh,
    ['Chakan DC', 'distribution centre', 'IN-CHK-01', 'in', '18.76', '73.86', ''],
    ['Precision Castings (supplier)', 'supplier', 'IN-PCS-01', 'IN', '22.31', '73.18', ''],
    ['Antwerp consignee', 'consignee', 'BE-ANR-01', 'BE', '51.22', '4.40', 'Europe/Brussels'],
    ['Dallas DC', 'dc', 'US-DAL-01', 'US', '32.78', '-96.80', ''],
    ['Lisbon DC', 'dc', 'PT-LIS-01', 'PT', '38.7', '-9.1', ''],
    ['Nowhere', 'dc', 'X', 'IND', '95', 'east', 'Mars/Base'],
    ['Nhava Sheva (JNPT)', 'port', 'INNSA', 'IN', '18.95', '72.95', 'Asia/Kolkata'], // built in, the same
  ],
  sm,
  ks,
);
ok('sites are read with their type, country, position and zone', rs.counts.added === 3 && rs.counts.unchanged === 1 && rs.write[0].rec.kind === 'dc' && rs.write[0].rec.country === 'IN' && rs.write[0].rec.lat === 18.76 && rs.write[2].rec.kind === 'customer', JSON.stringify(rs.write.map((w) => w.rec)));
ok('a supplier is a plant on the sites sheet', rs.write[1].rec.kind === 'plant');
ok("a site takes its country's zone when the places on record there agree", rs.write[0].rec.tz === 'Asia/Kolkata' && rs.write[2].rec.tz === 'Europe/Brussels');
ok('a country with several zones, or none on record, needs a time zone column', rs.errors.some((e) => e.row === 5 && /time zone/i.test(e.msg)) && rs.errors.some((e) => e.row === 6 && /time zone/i.test(e.msg)));
ok('a bad country, position and zone are each named', ['two-letter', 'latitude', 'longitude', 'Mars/Base'].every((w) => rs.errors.some((e) => e.row === 7 && e.msg.includes(w))), JSON.stringify(rs.errors));

// ---------- template, export and sample files ----------
const roundTrip = <T extends { id: string; name: string }>(kind: 'clients' | 'parties' | 'sites', list: T[], read: (rows: string[][]) => { counts: { added: number; changed: number; unchanged: number }; errors: unknown[] }) => {
  const wb = XLSX.read(XLSX.write(toWorkbook(XLSX, refSheet(kind, list, false), now), { type: 'array', bookType: 'xlsx' }), { type: 'array', cellDates: true });
  return read(sheetRows(XLSX, wb.Sheets[wb.SheetNames[0]]));
};
const ex = roundTrip('sites', LOCATIONS, (rows) => readSites(rows, guessMapping(rows.find((r) => r.filter(Boolean).length >= 2)!, 'sites'), ks));
ok('an exported sites workbook imports again with every row left alone', ex.counts.unchanged === LOCATIONS.length && ex.counts.added === 0 && ex.errors.length === 0, JSON.stringify(ex));
const exc = roundTrip('clients', [...CLIENTS, acme], (rows) => readClients(rows, guessMapping(rows.find((r) => r.filter(Boolean).length >= 2)!, 'clients'), kc));
ok('an exported clients workbook imports again unchanged', exc.counts.unchanged === CLIENTS.length + 1 && exc.errors.length === 0, JSON.stringify(exc));
const tw = toWorkbook(XLSX, refTemplate('parties'), now);
const trows = sheetRows(XLSX, tw.Sheets[tw.SheetNames[0]]);
ok('the template has the importer’s columns, says where suppliers go, and maps itself', /Suppliers go on the sites sheet/.test(trows[1][0]) && Object.values(guessMapping(trows[5], 'parties')).every(Boolean), JSON.stringify(trows.slice(0, 6)));
const sp = readParties(sampleRefRows('parties', 3), guessMapping(sampleRefRows('parties', 3)[0], 'parties'), kp);
const ss = readSites(sampleRefRows('sites', 3), guessMapping(sampleRefRows('sites', 3)[0], 'sites'), ks);
const sc = readClients(sampleRefRows('clients', 3), guessMapping(sampleRefRows('clients', 3)[0], 'clients'), kc);
ok('each sample file imports with exactly its one bad row named', [sp, ss, sc].every((r) => r.write.length === 3 && new Set(r.errors.map((e) => e.row)).size === 1), JSON.stringify([sp.errors, ss.errors, sc.errors]));

done();
