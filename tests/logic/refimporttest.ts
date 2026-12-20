// Reference data from a spreadsheet (#371): the column mapping is guessed from header names; every bad row is
// named with its row number before anything is written; a re-import matches by id, code or name and counts what
// is added, changed and left alone; built-in records cannot be changed; a supplier goes on the sites sheet; a site
// takes its country's time zone only when that is unambiguous; the export and template import again as they are.
// Lanes (one row per leg) are checked by the lane book's own laneErrors, and a workbook that adds new sites and the
// lanes between them in one run checks those lanes against the sites it adds.
import * as XLSX from 'xlsx';
import { ok, done } from './_ok';
import { guessMapping, sheetRows, toWorkbook } from '../../src/kernel/sheets';
import { laneSheet, readClients, readLanes, readParties, readSites, readWorkbook, refSheet, refTemplate, sampleRefRows, sheetKindOf, SUPPLIER_TO_SITES, type RefKnown } from '../../src/kernel/refsheets';
import { laneErrors, type Lane } from '../../src/kernel/lanes';
import { PROFILES } from '../../src/kernel/samplelanes';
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
// a point outside the country given (#481): swapped latitude and longitude is the common spreadsheet mistake
const swapped = readSites(
  [
    sh,
    ['Surat plant', 'plant', 'IN-SRT-01', 'IN', '72.83', '21.17', 'Asia/Kolkata'], // Surat is 21.17, 72.83: swapped, a point in the Arctic
    ['Surat plant', 'plant', 'IN-SRT-02', 'IN', '21.17', '72.83', 'Asia/Kolkata'],
    ['Hamburg DC', 'dc', 'IN-HAM-01', 'IN', '53.55', '9.99', 'Asia/Kolkata'], // in Germany, not India, and not a swap
    ['Reykjavik DC', 'dc', 'IS-REK-01', 'IS', '64.15', '-21.94', 'Atlantic/Reykjavik'],
    ['Faraway DC', 'dc', 'ZZ-FAR-01', 'ZZ', '0', '0', 'UTC'], // no box on record for ZZ: not checked
  ],
  sm,
  ks,
);
ok('swapped latitude and longitude are named as such, and the row is not written', swapped.errors.some((e) => e.row === 2 && /not in India \(IN\): are latitude and longitude swapped\?/.test(e.msg)) && !swapped.write.some((w) => w.rec.code === 'IN-SRT-01'), JSON.stringify(swapped.errors));
ok('the same point the right way round is accepted', swapped.write.some((w) => w.rec.code === 'IN-SRT-02' && w.rec.lat === 21.17 && w.rec.lon === 72.83), JSON.stringify(swapped.write.map((w) => w.rec)));
ok('a point in another country is named without the swap hint', swapped.errors.some((e) => e.row === 4 && /not in India \(IN\): check the country and the coordinates/.test(e.msg)), JSON.stringify(swapped.errors));
ok('a valid site in a less common country passes, and a country with no box is not checked', swapped.write.some((w) => w.rec.code === 'IS-REK-01') && swapped.write.some((w) => w.rec.code === 'ZZ-FAR-01'), JSON.stringify(swapped.errors));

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

// ---------- lanes ----------
const lh = ['Route id', 'Route name', 'Step', 'Mode', 'Origin', 'Destination', 'Transit hours', 'Dwell hours', 'Customs', 'Clients'];
const lm = guessMapping(lh, 'lanes');
ok('lane columns are guessed', lm.laneId === 'Route id' && lm.label === 'Route name' && lm.seq === 'Step' && lm.from === 'Origin' && lm.to === 'Destination' && lm.transitH === 'Transit hours' && lm.dwellH === 'Dwell hours' && lm.customs === 'Customs' && lm.clients === 'Clients', JSON.stringify(lm));
const kl = { lanes: [] as Lane[], places: LOCATIONS, clients: CLIENTS };
const rl = readLanes(
  [
    lh,
    ['sha-bhw', 'Shanghai to Bhiwandi', '2', 'road', 'Nhava Sheva (JNPT)', 'IN-BHW-01', '6', '', '', ''], // 2: leg 2 first in the file
    ['SHA-BHW', '', '1', 'sea', 'CNSHA', 'INNSA', '336', '', 'yes', 'Kestrel; AUR'], // 3: leg 1
    ['BAD-JOIN', 'Does not join', '1', 'road', 'PNQ', 'BHW', '10', '', '', ''], // 4
    ['BAD-JOIN', '', '2', 'road', 'GGN', 'DEL', '8', '', '', ''], // 5: starts where leg 1 did not end
    ['NOWHERE', 'Unknown places', '1', 'road', 'Atlantis', 'BHW', 'ten', '', 'maybe', 'Nobody'], // 6
    ['WH-STAY', 'Store at Bhiwandi', '1', 'warehouse', 'BHW', '', '', '72', '', ''], // 7: a stay; To may be blank
    ['NO-HOURS', 'No transit time', '1', 'air', 'BOM', 'FRA', '', '', '', ''], // 8
  ],
  lm,
  kl,
);
const sha = rl.write.find((w) => w.rec.id === 'SHA-BHW')?.rec;
ok('rows with the same lane id make one lane, in the order of the Leg column', !!sha && sha.legs.length === 2 && sha.legs[0].from === 'CNSHA' && sha.legs[0].customs === true && sha.legs[0].transitH === 336 && sha.legs[1].to === 'BHW' && sha.label === 'Shanghai to Bhiwandi', JSON.stringify(sha));
ok('clients are named by id, short name or name', JSON.stringify(sha?.clients) === '["KES","AUR"]', JSON.stringify(sha?.clients));
ok('a warehouse stay is read with its dwell hours', rl.write.some((w) => w.rec.id === 'WH-STAY' && w.rec.legs[0].to === 'BHW' && w.rec.legs[0].dwellH === 72));
ok("the lane book's own check is shown on the row of the leg it is about", rl.errors.some((e) => e.row === 5 && /lane BAD-JOIN: it starts at/.test(e.msg)), JSON.stringify(rl.errors));
ok('row problems name their row and leave the lane out', ['unknown place "Atlantis"', 'transit hours "ten"', 'customs "maybe"', 'unknown client "Nobody"'].every((w) => rl.errors.some((e) => e.row === 6 && e.msg.includes(w))) && !rl.write.some((w) => w.rec.id === 'NOWHERE'), JSON.stringify(rl.errors));
ok('a moving leg with no transit time is refused by the lane check', rl.errors.some((e) => e.row === 8 && /transit time/.test(e.msg)) && rl.counts.added === 2, JSON.stringify(rl.counts));
ok('every lane written passes laneErrors', rl.write.every((w) => laneErrors(w.rec).length === 0));
const again = readLanes([lh, ['SHA-BHW', 'Shanghai to Bhiwandi', '1', 'ocean', 'CNSHA', 'INNSA', '336', '', 'yes', 'KES;AUR'], ['SHA-BHW', '', '2', 'road', 'INNSA', 'BHW', '8', '', '', 'Kestrel']], lm, { ...kl, lanes: [sha!] });
ok('a re-import of a lane by id names what changed', again.counts.changed === 1 && again.write[0].changes.join() === 'Legs', JSON.stringify(again.write[0]?.changes));
const exl = (() => {
  const wb = XLSX.read(XLSX.write(toWorkbook(XLSX, laneSheet(PROFILES, true), now), { type: 'array', bookType: 'xlsx' }), { type: 'array', cellDates: true });
  const rows = sheetRows(XLSX, wb.Sheets[wb.SheetNames[0]]);
  return readLanes(rows, guessMapping(rows[5], 'lanes'), { ...kl, lanes: PROFILES });
})();
ok('the exported lane book imports again with every lane left alone', exl.counts.unchanged === PROFILES.length && exl.write.length === 0 && exl.errors.length === 0, JSON.stringify({ c: exl.counts, e: exl.errors.slice(0, 3) }));
const sl = readLanes(sampleRefRows('lanes', 3), guessMapping(sampleRefRows('lanes', 3)[0], 'lanes'), kl);
ok('the sample lane file imports with exactly its one bad lane named', sl.write.length === 2 && new Set(sl.errors.map((e) => e.row)).size === 1 && sl.errors.some((e) => /ends where it starts/.test(e.msg)), JSON.stringify(sl.errors));

// ---------- a whole workbook: new sites and the lanes between them, in one run ----------
ok('a sheet is recognised by its name, or else by its columns', sheetKindOf('Our sites', []) === 'sites' && sheetKindOf('Routes', []) === 'lanes' && sheetKindOf('Sheet3', lh) === 'lanes' && sheetKindOf('Sheet1', ['Client name']) === 'clients' && sheetKindOf('Sheet9', ['Foo', 'Bar']) === null);
const wbk = { clients: kc, parties: kp, sites: ks, lanes: [] as Lane[] };
const book = [
  { name: 'Clients', rows: [['Client name', 'Short name'], ['Harbourline Foods Pvt Ltd', 'Harbourline']] },
  { name: 'Sites', rows: [['Name', 'Type', 'Code', 'Country', 'Latitude', 'Longitude'], ['Chakan DC', 'dc', 'IN-CHK-01', 'IN', '18.76', '73.86'], ['Ranjangaon plant', 'plant', 'IN-RJN-01', 'IN', '18.75', '74.25']] },
  { name: 'Lanes', rows: [lh, ['RJN-CHK', 'Ranjangaon to Chakan', '1', 'road', 'IN-RJN-01', 'Chakan DC', '3', '', '', 'Harbourline'], ['CHK-NSA', 'Chakan to Nhava Sheva', '1', 'road', 'IN-CHK-01', 'INNSA', '5', '', '', ''], ['MARS', 'Not yet a site', '1', 'road', 'IN-MARS-01', 'BHW', '5', '', '', '']] },
  { name: 'Notes', rows: [['Prepared by', 'ops'], ['date', 'today']] },
];
const wr = readWorkbook(book, wbk);
const newSite = wr.sites.write.find((w) => w.rec.code === 'IN-RJN-01')!.rec.id;
const rjn = wr.lanes.write.find((w) => w.rec.id === 'RJN-CHK')?.rec;
ok('lanes between sites the same workbook adds are accepted, named by their new ids', wr.sites.counts.added === 2 && wr.lanes.counts.added === 2 && rjn?.legs[0].from === newSite && laneErrors(rjn!, { place: (id) => ks.list.some((l) => l.id === id) || wr.sites.write.some((w) => w.rec.id === id), client: (id) => kc.list.some((c) => c.id === id) || wr.clients.write.some((w) => w.rec.id === id) }).length === 0, JSON.stringify({ s: wr.sites.counts, l: wr.lanes.counts, e: wr.errors }));
ok('a lane may name a client the same workbook adds', rjn?.clients?.[0] === wr.clients.write[0].rec.id);
ok('…which the lane book alone would refuse, since those sites are not on record yet', laneErrors(rjn!).some((e) => /known place/.test(e)));
ok('a place in neither is still a problem, on its sheet and row', wr.errors.some((e) => e.sheet === 'Lanes' && e.row === 4 && /unknown place "IN-MARS-01"/.test(e.msg)), JSON.stringify(wr.errors));
ok('a sheet that is none of the four is named', wr.errors.some((e) => e.sheet === 'Notes' && /not a clients, carriers, sites or lanes sheet/.test(e.msg)));
const noSites = readWorkbook([book[2]], wbk);
ok('without the sites sheet the same lanes are problems', noSites.lanes.counts.added === 0 && noSites.errors.some((e) => /unknown place "IN-RJN-01"/.test(e.msg)));

done();
