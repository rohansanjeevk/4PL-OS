// Weather warnings from a sheet (#418), through the #317 importer: one row per warning. A region with no places and
// no area is matched to places by name ("Pune district" finds Pune plant), and the preview says which.
import { missingFields, sheetDate, toRecords, type RowError, type SheetMapping } from './sheets';
import { findPlaces, placesNamed, readKind, readLevel, warningErrors, warningId, type WeatherWarning } from './weather';

const H = 36e5,
  D = 864e5;

/** Read a sheet of warnings: one row per warning, dates in India time. */
export function readWarnings(rows: string[][], m: SheetMapping, now: number): { warnings: WeatherWarning[]; errors: RowError[]; rows: number; named: Record<string, string[]> } {
  const { records } = toRecords(rows);
  const missing = missingFields(m, 'weather');
  const when = (s: string) => (s ? sheetDate(s, 'Asia/Kolkata') : undefined);
  if (missing.length) return { warnings: [], errors: [{ row: 1, msg: `Missing columns: ${missing.join(', ')}` }], rows: records.length, named: {} };
  const out = new Map<string, WeatherWarning>();
  const errors: RowError[] = [];
  const named: Record<string, string[]> = {};
  for (const { row, r } of records) {
    const g = (k: string) => (m[k] ? (r[m[k]] ?? '').trim() : '');
    const err: string[] = [];
    const region = g('region');
    const kind = readKind(g('kind'));
    const level = readLevel(g('level'));
    if (!kind) err.push(`unknown kind "${g('kind')}" (heavy rain, flood, cyclone, fog or heat)`);
    if (!level) err.push(`unknown level "${g('level')}" (yellow, orange or red)`);
    const from = when(g('from'));
    let to = when(g('to'));
    // a date with no time runs to the end of that day
    if (to != null && !/\d:\d/.test(g('to'))) to += D;
    if (from == null) err.push(`unreadable date "${g('from')}"`);
    if (to == null) err.push(`unreadable date "${g('to')}"`);
    const issuedRaw = g('issued');
    const issuedAt = issuedRaw ? when(issuedRaw) : now;
    if (issuedAt == null) err.push(`unreadable issue time "${issuedRaw}"`);
    const pl = findPlaces(g('places'));
    if (pl.unknown.length) err.push(`no place ${pl.unknown.map((x) => `"${x}"`).join(', ')}`);
    let places = pl.ids;
    const lat = g('lat'),
      lon = g('lon'),
      km = g('km');
    const area = lat || lon || km ? { lat: Number(lat), lon: Number(lon), km: Number(km) } : undefined;
    if (!places.length && !area && region) {
      places = placesNamed(region);
      if (places.length) named[region] = places;
    }
    const source = g('source');
    if (err.length || from == null || to == null || issuedAt == null || !kind || !level) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    const base = { region, places, ...(area ? { area } : {}), kind, level, from, to, source, issuedAt };
    const w: WeatherWarning = { id: warningId(base), ...base };
    const bad = warningErrors(w);
    if (bad.length) {
      errors.push(...bad.map((msg) => ({ row, msg: msg.replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase()) })));
      continue;
    }
    if (out.has(w.id)) {
      errors.push({ row, msg: 'the same warning twice' });
      continue;
    }
    out.set(w.id, w);
  }
  return { warnings: [...out.values()].sort((a, b) => a.from - b.from), errors, rows: records.length, named };
}

/** Sample warnings for the sandbox (the screen gates the button on canSimulate); made up, and the source says so. */
export function sampleWeatherRows(now: number): string[][] {
  const d = (t: number) => new Date(t + 5.5 * H).toISOString().slice(0, 10).split('-').reverse().join('-');
  return [
    ['Region', 'Places', 'Kind', 'Level', 'Valid from', 'Valid to', 'Source', 'Issued'],
    ['Pune district', 'PNQ', 'Heavy rain', 'Orange', d(now + D), d(now + 3 * D), 'Practice: made up', d(now)],
    ['Chennai coast', 'INMAA; MAA', 'Cyclone', 'Red', d(now + 2 * D), d(now + 4 * D), 'Practice: made up', d(now)],
    ['Delhi NCR', 'DEL; GGN', 'Dense fog', 'Yellow', d(now + 4 * D), d(now + 5 * D), 'Practice: made up', d(now)],
  ];
}
