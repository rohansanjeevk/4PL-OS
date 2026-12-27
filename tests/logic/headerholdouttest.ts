import { ok, done } from './_ok';
import { findTable, suggestMatches } from '../../src/kernel/sheetclean';
import { projectProducts, readProducts } from '../../src/kernel/product';
import { guessMapping, headerMatchKey, normHeader, SHEET_KINDS, type SheetKind } from '../../src/kernel/sheets';
import { held, outcome } from './headerholdout';
// Recorded from main before #1461, on this independent synthetic set.
const before = ['missed','missed','missed','missed','missed','missed','missed','missed','right','missed','missed','missed','right','right'] as const;
const after = held.map(x => outcome(x.kind, x.heading, x.expected));
const count = (values: readonly string[]) => ({ right: values.filter(x => x === 'right').length, wrong: values.filter(x => x === 'wrong').length, missed: values.filter(x => x === 'missed').length });
ok('held-out baseline is fixed and the new mapping improves it', JSON.stringify(count(before)) === JSON.stringify({ right: 3, wrong: 0, missed: 11 }) && JSON.stringify(count(after)) === JSON.stringify({ right: 14, wrong: 0, missed: 0 }), `${JSON.stringify(count(before))} -> ${JSON.stringify(count(after))}`);
ok('no missed heading is newly mapped to the wrong field', before.every((x, i) => x !== 'missed' || after[i] !== 'wrong'));
const unknown: [SheetKind, string][] = [['market', 'INDEX'], ['lanes', 'Lane'], ['lanes', 'Route'], ['rates', 'From'], ['rates', 'To'], ['products', 'Commodity'], ['market', 'ROAD'], ['rates', 'INR']];
ok('short ambiguous headings and values are left for a person to map', unknown.every(([kind, h]) => !Object.values(guessMapping([h], kind)).includes(h)));
ok('site number is not silently read as a site name', guessMapping(['Site #'], 'sites').id === 'Site #' && !guessMapping(['Site #'], 'sites').name);
ok('unrecognised notes are not stripped into a misleading match', !Object.values(guessMapping(['Currency (forecast)'], 'rates')).includes('Currency (forecast)'));
const suggestions = unknown.map(([kind, h]) => {
  const fields = SHEET_KINDS[kind].fields;
  const table = findTable([[h], ['MADE UP']], fields);
  return suggestMatches(table, fields, { dates: [], numbers: [] }).filter(x => x.column === h);
});
ok('the guided importer does not silently suggest those ambiguous headings', suggestions.every(x => x.length === 0), JSON.stringify(suggestions));
const dimensionRows = [['SKU','Package type','Length (cm)','Width (cm)','Height (cm)'], ['MADE-UP-1','carton','140','20','85']];
const dimensions = readProducts(dimensionRows, guessMapping(dimensionRows[0], 'products'), projectProducts([])).products[0];
ok('parenthesised centimetres still change the imported dimension units', dimensions?.l === 1.4 && dimensions.w === 0.2 && dimensions.h === 0.85);
const scoped = guessMapping(['Carrier','From','To','Rate','Valid from','Valid to'], 'rates');
ok('a complete rate sheet disambiguates its lane from its dated validity', scoped.origin === 'From' && scoped.destination === 'To' && scoped.validFrom === 'Valid from' && scoped.validTo === 'Valid to');
const collisions: string[] = [];
for (const [kind, spec] of Object.entries(SHEET_KINDS)) {
  const seen = new Map<string, string>();
  for (const f of spec.fields) for (const label of [f.label, ...f.aliases]) {
    const key = headerMatchKey(label), old = seen.get(key);
    if (old && old !== f.key) collisions.push(`${kind}:${label}:${old}/${f.key}`);
    seen.set(key, f.key);
  }
}
ok('the new header key does not merge aliases for different fields', collisions.length === 0, collisions.join(', '));
ok('value normalisation does not discard text in brackets', normHeader('road (air)') === 'roadair');
done();
