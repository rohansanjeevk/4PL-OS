// Held out before the resolver change: catalogue codes and names, made-up street addresses, and ambiguous numeric dates.
import { LOCATIONS } from '../../src/kernel/ref';
export type PlaceCase = { raw: string; expected?: string };
export const places: PlaceCase[] = LOCATIONS.slice(0, 21).flatMap(l => [
  { raw: l.code, expected: l.id },
  { raw: l.name, expected: l.id },
  { raw: `Unit 7, ${l.name} Road, Example district` },
]);
places.push(...['M', 'S', 'Delhi Road, Pune', 'New York Street, London', 'Hamburg Avenue 12, Berlin', 'Mumbai Port'].map(raw => ({ raw })));
export const dates = Array.from({ length: 12 }, (_, i) => i + 1).flatMap(a => Array.from({ length: 12 }, (_, i) => i + 1).filter(b => a !== b).map(b => `${String(a).padStart(2, '0')}/${String(b).padStart(2, '0')}/2027`));
