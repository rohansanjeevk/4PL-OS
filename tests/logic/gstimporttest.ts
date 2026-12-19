// GST details from a spreadsheet (#435, after #384): GSTIN, GST state and Reverse charge columns on the clients and
// carriers sheets. Each row is checked offline and its problems named by row; a state is read by name or code; a
// column left out keeps what is on record, a blank cell clears it; the export imports again unchanged.
import * as XLSX from 'xlsx';
import { ok, done } from './_ok';
import { guessMapping, sheetRows, toWorkbook } from '../../src/kernel/sheets';
import { gstStateOf, readClients, readParties, refSheet, refTemplate, type RefKnown } from '../../src/kernel/refsheets';
import { gstinCheckChar } from '../../src/kernel/gst';
import type { Client, Party } from '../../src/kernel/ref';

const now = Date.UTC(2026, 11, 19, 9);
const mk = (first14: string) => first14 + gstinCheckChar(first14);
const KA = mk('29AABCA5678P1Z'), MH = '27AAPFU0939F1ZV', BADCHECK = '27AAPFU0939F1ZW';
const known = <T extends { id: string; name: string }>(list: T[]): RefKnown<T> => ({ list, builtin: () => false, taken: (id) => list.some((x) => x.id === id) });
const read = (rows: string[][], k: RefKnown<Client>) => readClients(rows, guessMapping(rows[0], 'clients'), k);

// 1. the columns are guessed from their names
const head = ['Customer', 'GST No', 'State', 'RCM'];
const m = guessMapping(head, 'clients');
ok('GSTIN, state and reverse charge columns are guessed from header names', m.gstin === 'GST No' && m.state === 'State' && m.reverseCharge === 'RCM', JSON.stringify(m));

// 2. rows: good and bad GSTINs, states by name or code, reverse charge
const none = known<Client>([]);
const r = read(
  [
    head,
    ['Harbourline Foods', KA.toLowerCase(), '', 'yes'],
    ['Saffron Textiles', '', 'Gujarat', ''],
    ['Delhi Traders', '', '7', 'no'],
    ['Typo Co', BADCHECK, '', ''],
    ['Short Co', '27AAPFU0939F1Z', '', ''],
    ['Wrong State Co', KA, 'Maharashtra', ''],
    ['Nowhere Co', '', 'Atlantis', ''],
    ['No Gstin Co', '', 'Kerala', 'yes'],
    ['Maybe Co', MH, '', 'perhaps'],
  ],
  none,
);
const rec = (name: string) => r.write.find((w) => w.rec.name === name)?.rec;
const err = (row: number) => r.errors.filter((e) => e.row === row).map((e) => e.msg).join(' ');
ok('a valid GSTIN is kept, cleaned to capitals, with reverse charge', rec('Harbourline Foods')?.gstin === KA && rec('Harbourline Foods')?.reverseCharge === true && rec('Harbourline Foods')?.state === undefined);
ok('a state by name', rec('Saffron Textiles')?.state === '24' && rec('Saffron Textiles')?.gstin === undefined);
ok('a state by code, even with the leading zero lost', rec('Delhi Traders')?.state === '07' && rec('Delhi Traders')?.reverseCharge === undefined);
ok('a wrong check character is named on its row', /GSTIN: the last character does not match/.test(err(5)), err(5));
ok('a short GSTIN says how long it is', /15 characters; this one has 14/.test(err(6)), err(6));
ok('a GSTIN from another state than the one given is refused', /registered in Karnataka, not Maharashtra/.test(err(7)), err(7));
ok('an unknown state is named', /GST state "Atlantis" is not a state name or GST state code/.test(err(8)), err(8));
ok('reverse charge without a GSTIN is refused', /needs the GSTIN/.test(err(9)), err(9));
ok('reverse charge must be yes or no', /reverse charge "perhaps" is not yes or no/.test(err(10)), err(10));
ok('only the good rows are written', r.write.length === 3 && new Set(r.errors.map((e) => e.row)).size === 6, JSON.stringify(r.errors));
ok('state codes and names are both read', gstStateOf('27') === '27' && gstStateOf('tamil nadu') === '33' && gstStateOf('25') === undefined && gstStateOf('X') === undefined);

// 3. a column left out keeps what is on record; a blank cell in a column that is there clears it
const acme: Client = { id: 'ACME', name: 'Acme Foods', short: 'Acme', sla: 'standard', gstin: KA, reverseCharge: true };
const kc = known<Client>([acme]);
const keep = read([['Client name', 'Short name', 'Service level'], ['Acme Foods', 'Acme', 'standard']], kc);
ok('a file without the GST columns leaves the record alone', keep.counts.unchanged === 1 && keep.write.length === 0);
const keep2 = read([['Client name', 'Short name', 'Service level'], ['Acme Foods', 'Acme', 'premium']], kc);
ok('and a change to another field keeps the GST details', keep2.write[0]?.rec.gstin === KA && keep2.write[0]?.rec.reverseCharge === true);
const clear = read([['Client name', 'Short name', 'Service level', 'GSTIN', 'Reverse charge'], ['Acme Foods', 'Acme', 'standard', '', '']], kc);
ok('blank GSTIN and reverse charge cells clear them, and say what changed', clear.write.length === 1 && clear.write[0].rec.gstin === undefined && clear.write[0].rec.reverseCharge === undefined && clear.write[0].changes.join() === 'GSTIN,Reverse charge', JSON.stringify(clear.write[0]?.changes));
const same = read([['Client name', 'GSTIN', 'Reverse charge'], ['Acme Foods', KA, 'Y']], kc);
ok('the same GST details count as left alone', same.counts.unchanged === 1);

// 4. carriers: reverse charge only for a road haulier
const kp = known<Party>([]);
const pr = readParties(
  [
    ['Carrier name', 'Type', 'GSTIN', 'GST state', 'Reverse charge'],
    ['Konkan Roadways', 'road haulier', KA, '', 'yes'],
    ['Bluefin Lines', 'ocean', '', 'Maharashtra', 'yes'],
    ['Chakan Warehousing', 'warehouse', MH, '27', ''],
  ],
  guessMapping(['Carrier name', 'Type', 'GSTIN', 'GST state', 'Reverse charge'], 'parties'),
  kp,
);
ok('a road haulier may be reverse charge', pr.write.find((w) => w.rec.name === 'Konkan Roadways')?.rec.reverseCharge === true);
ok('an ocean carrier may not', /reverse charge applies only to a road haulier/.test(pr.errors.filter((e) => e.row === 3).map((e) => e.msg).join(' ')));
ok('a GSTIN with its matching state code is fine', pr.write.find((w) => w.rec.name === 'Chakan Warehousing')?.rec.state === '27');

// 5. templates and exports carry the columns, and the export imports again unchanged
const roundTrip = (kind: 'clients' | 'parties', list: (Client | Party)[]) => {
  const wb = XLSX.read(XLSX.write(toWorkbook(XLSX, refSheet(kind, list, false), now), { type: 'array', bookType: 'xlsx' }), { type: 'array', cellDates: true });
  return sheetRows(XLSX, wb.Sheets[wb.SheetNames[0]]);
};
const clients: Client[] = [acme, { id: 'SAF', name: 'Saffron Textiles', short: 'Saffron', sla: 'premium', state: '07' }, { id: 'NIM', name: 'Nimbus', short: 'Nimbus', sla: 'standard' }, { id: 'MHX', name: 'Mahim Exports', short: 'Mahim', sla: 'standard', gstin: MH, state: '27' }];
const rows = roundTrip('clients', clients);
const hdr = rows.find((x) => x.filter(Boolean).length >= 2)!;
ok('the clients export has the GST columns, with the state by name', ['GSTIN', 'GST state', 'Reverse charge'].every((h) => hdr.includes(h)) && rows.some((x) => x.includes('Delhi')) && rows.some((x) => x.includes('yes')), JSON.stringify(hdr));
const back = readClients(rows, guessMapping(hdr, 'clients'), known<Client>(clients));
ok('the clients export imports again with every row left alone', back.counts.unchanged === clients.length && back.errors.length === 0 && back.write.length === 0, JSON.stringify([back.errors, back.write.map((w) => w.changes)]));
const parties: Party[] = [
  { id: 'KRW', name: 'Konkan Roadways', kind: 'road', code: 'KRW', feed: 'Email status', gstin: KA, reverseCharge: true },
  { id: 'BFL', name: 'Bluefin Lines', kind: 'ocean', code: 'BFL', feed: 'DCSA T&T 2.2', state: '27' },
];
const prow = roundTrip('parties', parties);
const pback = readParties(prow, guessMapping(prow.find((x) => x.filter(Boolean).length >= 2)!, 'parties'), known<Party>(parties));
ok('the carriers export imports again unchanged', pback.counts.unchanged === parties.length && pback.errors.length === 0, JSON.stringify([pback.errors, pback.write.map((w) => w.changes)]));
const tw = toWorkbook(XLSX, refTemplate('clients'), now);
const trows = sheetRows(XLSX, tw.Sheets[tw.SheetNames[0]]);
const thead = trows.find((x) => x.filter(Boolean).length >= 2)!;
ok('the clients template has the GST columns, says they are optional, and maps itself', ['GSTIN', 'GST state', 'Reverse charge'].every((h) => thead.includes(h)) && /GSTIN, GST state .* optional/.test(trows[1][0]) && Object.values(guessMapping(thead, 'clients')).every(Boolean), JSON.stringify(trows.slice(0, 6)));

done();
