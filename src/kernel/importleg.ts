// Which leg brings a shipment's goods into the customs territory they are going to (#1186). A leaf, so the simulator's
// papers and the customs check read it the same way without the first screen carrying the check.
import type { Mode } from './types';
import { LOC } from './ref';

const EU = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' '));
/** The customs territory a place is in: the EU is one. */
export const territory = (place: string) => {
  const c = LOC[place]?.country;
  return c && EU.has(c) ? 'EU' : c;
};
/** Undefined when nothing is imported by sea or air. */
export function importLegOf<L extends { mode: Mode; from: string; to: string }>(legs: readonly L[], destination: string): L | undefined {
  const into = territory(destination);
  if (!into) return undefined;
  return legs.find((l) => (l.mode === 'ocean' || l.mode === 'air') && territory(l.to) === into && !!territory(l.from) && territory(l.from) !== into);
}
