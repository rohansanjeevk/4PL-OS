// Synthetic held-out headings, not used to choose aliases for #1461.
import { guessMapping, type SheetKind } from '../../src/kernel/sheets';
export const held: { kind: SheetKind; heading: string; expected: string | null }[] = [
  { kind: 'diesel', heading: 'Diesel (Rs/L)', expected: 'price' },
  { kind: 'diesel', heading: 'Week starting (date)', expected: 'week' },
  { kind: 'market', heading: 'Currency (USD/EUR/INR)', expected: 'currency' },
  { kind: 'market', heading: 'Mode (sea, air, road)', expected: 'mode' },
  { kind: 'market', heading: 'Date (DD/MM/YYYY)', expected: 'date' },
  { kind: 'market', heading: 'Value (INR)', expected: 'value' },
  { kind: 'products', heading: 'Fragile (yes/no)', expected: 'fragile' },
  { kind: 'products', heading: 'This side up (yes/no)', expected: 'up' },
  { kind: 'products', heading: 'Length (cm)', expected: 'l' },
  { kind: 'tolls', heading: 'Toll (INR/trip)', expected: 'toll' },
  { kind: 'rates', heading: 'Currency (USD/INR)', expected: 'currency' },
  { kind: 'rates', heading: 'Mode (air/road)', expected: 'mode' },
  { kind: 'market', heading: 'ROAD', expected: null },
  { kind: 'rates', heading: 'INR', expected: null },
];
export function outcome(kind: SheetKind, heading: string, expected: string | null): 'right' | 'wrong' | 'missed' {
  const entry = Object.entries(guessMapping([heading], kind)).find(([, h]) => h === heading);
  return entry ? (entry[0] === expected ? 'right' : 'wrong') : expected === null ? 'right' : 'missed';
}

