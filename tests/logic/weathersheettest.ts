// Direct boundary checks for the weather-warning sheet reader (src/kernel/weathersheet.ts). weathertest.ts covers
// the happy-path import, name matching and duplicates; these pin the edges it does not: missing columns, empty
// sheets, an explicit end time, the issued default, area-only and partial-area rows, ordering, the 21-day limit,
// and the sample rows at the India-time midnight boundary.
import { ok, done } from './_ok';
import { readWarnings, sampleWeatherRows } from '../../src/kernel/weathersheet';

const D = 864e5;
const now = Date.UTC(2026, 11, 16, 4, 30); // 16 Dec 2026, 10:00 in India
const head = ['Region', 'Places', 'Kind', 'Level', 'Valid from', 'Valid to', 'Source', 'Issued', 'Lat', 'Lon', 'Km'];
const map = { region: 'Region', places: 'Places', kind: 'Kind', level: 'Level', from: 'Valid from', to: 'Valid to', source: 'Source', issued: 'Issued', lat: 'Lat', lon: 'Lon', km: 'Km' };
const row = (p: Partial<Record<string, string>> = {}) => {
  const r: Record<string, string> = { Region: 'Pune district', Places: 'PNQ', Kind: 'Heavy rain', Level: 'Orange', 'Valid from': '17-12-2026', 'Valid to': '19-12-2026', Source: 'IMD Mumbai', Issued: '', Lat: '', Lon: '', Km: '', ...p };
  return head.map((h) => r[h]);
};

const missing = readWarnings([head, row()], {}, now);
ok('an unmapped sheet names every missing required column at row 1 and imports nothing', missing.warnings.length === 0 && missing.rows === 1 && missing.errors.length === 1 && missing.errors[0].row === 1 && /Missing columns: Region, Kind, Level, Valid from, Valid to, Source/.test(missing.errors[0].msg), JSON.stringify(missing.errors));
const empty = readWarnings([head], map, now);
ok('a header-only sheet is empty, not an error', empty.rows === 0 && empty.warnings.length === 0 && empty.errors.length === 0);

const timed = readWarnings([head, row({ 'Valid to': '19-12-2026 06:00' })], map, now);
ok('an explicit end time is kept as written, with no extra day', timed.errors.length === 0 && timed.warnings[0].to - timed.warnings[0].from === 2 * D + 6 * 36e5, JSON.stringify(timed.errors));
ok('a blank issued time defaults to now', timed.warnings[0].issuedAt === now);
const badIssued = readWarnings([head, row({ Issued: 'someday' })], map, now);
ok('an unreadable issued time rejects the row by number', badIssued.warnings.length === 0 && badIssued.errors.some((e) => e.row === 2 && /unreadable issue time "someday"/.test(e.msg)), JSON.stringify(badIssued.errors));

const area = readWarnings([head, row({ Region: 'Western ghats', Places: '', Lat: '18.75', Lon: '73.4', Km: '25' })], map, now);
ok('an area-only row imports with its centre and radius and no name match', area.errors.length === 0 && area.warnings[0].places.length === 0 && area.warnings[0].area?.km === 25 && Object.keys(area.named).length === 0, JSON.stringify(area.errors));
const partial = readWarnings([head, row({ Region: 'Western ghats', Places: '', Lat: '18.75' })], map, now);
ok('a partial area is rejected, not silently dropped', partial.warnings.length === 0 && partial.errors.some((e) => e.row === 2 && /radius/.test(e.msg)), JSON.stringify(partial.errors));

const sorted = readWarnings([head, row({ Region: 'Chennai coast', Places: 'INMAA', Kind: 'Cyclone', Level: 'Red', 'Valid from': '20-12-2026', 'Valid to': '21-12-2026' }), row()], map, now);
ok('warnings come back soonest first, whatever the sheet order', sorted.errors.length === 0 && sorted.warnings.map((w) => w.region).join() === 'Pune district,Chennai coast', JSON.stringify(sorted.errors));

const exact = readWarnings([head, row({ 'Valid to': '06-01-2027' })], map, now);
ok('a warning of exactly 21 days (date-only end included) passes', exact.errors.length === 0 && exact.warnings[0].to - exact.warnings[0].from === 21 * D, JSON.stringify(exact.errors));
const over = readWarnings([head, row({ 'Valid to': '07-01-2027' })], map, now);
ok('one day past 21 is rejected', over.warnings.length === 0 && over.errors.some((e) => /up to 21 days/.test(e.msg)), JSON.stringify(over.errors));
const backwards = readWarnings([head, row({ 'Valid from': '19-12-2026', 'Valid to': '18-12-2026' })], map, now);
ok('ending before it starts is rejected', backwards.warnings.length === 0 && backwards.errors.some((e) => /end after it starts/.test(e.msg)), JSON.stringify(backwards.errors));

const sample = sampleWeatherRows(now);
ok('the sample sheet is a header plus three made-up rows issued today in India', sample.length === 4 && sample[0].join() === 'Region,Places,Kind,Level,Valid from,Valid to,Source,Issued' && sample.slice(1).every((r) => r[7] === '16-12-2026' && /made up/i.test(r[6])));
const afterMidnightIst = sampleWeatherRows(Date.UTC(2026, 11, 16, 18, 45)); // 17 Dec, 00:15 in India
ok('just after India-time midnight the sample is issued on the new India date', afterMidnightIst[1][7] === '17-12-2026' && afterMidnightIst[1][4] === '18-12-2026', afterMidnightIst[1].join());

done();
