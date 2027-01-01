// #463. Smart Freight Centre, GLEC Framework v3.3 (October 2026), p. 6.
// No commercial redistribution permission assumed. Only team-entered rows.
import type { KernelEvent, LegPlan, Mode } from './types';
import type { FamilyId } from './eventfamily';

export interface Factor {
  mode: Exclude<Mode, 'warehouse'>;
  partyId?: string; // absent for an authorized GLEC default
  source: string; // private table reference or carrier document
  version: string;
  month: string;
  grams: number; // well-to-wheel g CO2e per tonne-km
  vehicle?: string;
  loadPct?: number;
  trade?: string; // directed origin-destination country pair
  vesselTeu?: number;
  equipment?: string;
  aircraft?: 'freighter' | 'belly';
}
export type EmissionFactorEvent = { type: 'EMISSION_FACTOR_SET'; row: Factor; removed?: boolean };

/** Security-pack family of each EmissionFactorEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const EMISSION_FACTOR_EVENT_FAMILY: Record<EmissionFactorEvent['type'], FamilyId> = {
  EMISSION_FACTOR_SET: 'terms',
};

const norm = (s: unknown) => typeof s === 'string' ? s.trim().toUpperCase() : '';
const positive = (n: number) => Number.isFinite(n) && n > 0;
export function validFactor(r: Factor) {
  return !!r && ['road', 'ocean', 'air'].includes(r.mode) && positive(r.grams) &&
    !!norm(r.source) && /^\d+(\.\d+)*$/.test(r.version) && /^\d{4}-(0[1-9]|1[0-2])$/.test(r.month) &&
    (r.partyId === undefined || !!norm(r.partyId)) &&
    (r.vehicle === undefined || (r.mode === 'road' && !!norm(r.vehicle))) &&
    (r.loadPct === undefined || (r.mode === 'road' && positive(r.loadPct) && r.loadPct <= 100)) &&
    (r.trade === undefined || (r.mode === 'ocean' && /^[A-Z]{2}-[A-Z]{2}$/.test(norm(r.trade)))) &&
    (r.equipment === undefined || (r.mode === 'ocean' && !!norm(r.equipment))) &&
    (r.vesselTeu === undefined || (r.mode === 'ocean' && positive(r.vesselTeu) && Number.isInteger(r.vesselTeu))) &&
    (r.aircraft === undefined || (r.mode === 'air' && ['freighter', 'belly'].includes(r.aircraft)));
}

/** The queues the Emission factors list can be filtered to (#1944): a carrier
 *  figure names its party and takes priority in estimates; a GLEC default has
 *  no party. Filtering changes only what is shown; matching is unchanged. */
export type FactorQueue = 'carrier' | 'glec' | 'road' | 'ocean' | 'air' | 'all';
export function filterFactors<T extends Pick<Factor, 'mode' | 'partyId'>>(rows: readonly T[], queue: FactorQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'carrier') return rows.filter((x) => !!x.partyId);
  if (queue === 'glec') return rows.filter((x) => !x.partyId);
  return rows.filter((x) => x.mode === queue);
}

export function factorKey(r: Factor) {
  return JSON.stringify([r.mode, r.partyId, norm(r.vehicle), r.loadPct, norm(r.trade), r.vesselTeu, norm(r.equipment), r.aircraft]);
}

export function projectFactors(events: readonly KernelEvent[], mode: 'local' | 'shared' | null = 'local') {
  // Until database enforcement exists, shared events may be forged by non-admins.
  if (mode !== 'local') return [];
  const rows = new Map<string, Factor>();
  for (const e of events) {
    if (e.type !== 'EMISSION_FACTOR_SET' || !validFactor(e.row)) continue;
    const key = factorKey(e.row);
    rows.delete(key);
    if (!e.removed) rows.set(key, e.row);
  }
  return [...rows.values()];
}

// Replaced on every workspace fold, including when the next book is empty.
let rows: Factor[] = [];
export function applyFactors(events: readonly KernelEvent[], mode: 'local' | 'shared' | null = 'local') {
  rows = projectFactors(events, mode);
}

export function factorLabel(r: Factor) {
  const selectors = [r.vehicle, r.loadPct && r.loadPct + '% load', r.trade, r.vesselTeu && r.vesselTeu + ' TEU', r.equipment, r.aircraft].filter(Boolean);
  return [r.partyId || 'GLEC', 'v' + r.version, r.month, selectors.join(', ') || r.mode + ' average', r.source].join(' · ');
}

// More specific rows win, then nearest reported load or capacity, then latest entry.
// Never infer a truck class from a number plate, ship size from a box or aircraft from a flight.
export function matchFactor(mode: Mode, partyId: string, trade: string, d: LegPlan['details']) {
  let selected: Factor | undefined;
  let score = -1;
  let distance = Infinity;
  for (const r of rows) {
    if (r.mode !== mode || (r.partyId && partyId !== r.partyId)) continue;
    if (r.vehicle && norm(r.vehicle) !== norm(d.vehicleClass ?? d.truckType ?? d.truckSize ?? d.equipment)) continue;
    if (r.equipment && norm(r.equipment) !== norm(d.equipment)) continue;
    if (r.trade && norm(r.trade) !== norm(trade)) continue;
    if (r.aircraft && norm(r.aircraft) !== norm(d.aircraftType ?? d.cargoType)) continue;
    const target = r.loadPct ?? r.vesselTeu;
    const observed = mode === 'road' ? d.loadFactorPct : d.vesselTeu;
    const n = typeof observed === 'boolean' ? NaN : Number(observed);
    if (target && (!positive(n) || (mode === 'road' && n > 100))) continue;
    const rank = (r.partyId ? 10 : 0) + [r.vehicle, r.trade, r.equipment, r.aircraft, target].filter(Boolean).length;
    const diff = target ? Math.abs(target - n) : 0;
    if (rank > score || (rank === score && diff <= distance)) {
      selected = r;
      score = rank;
      distance = diff;
    }
  }
  return selected;
}
