// Engraved Ledger's invoice (#1506), with no drawing in it. Each charge is two rulings laid over each other, one line set for the
// agreed amount and one for the billed. The billed one has one line more for each `unit` of money over the agreement (one fewer
// under it), so the two drift apart and together once for each unit: count the dark bands and you have the difference.
import { CHARGE_LABEL, type InvoiceState } from '@/kernel/audit';
import { roundStep } from './hullLayout';

export interface Ruling {
  n: number;
  label: string;
  billed: number; // cents
  agreed: number | null; // null: nothing to hold it against, so only the billed ruling is drawn
  twice: boolean; // billed before, on this number or for the same step
}
export interface Rulings {
  rows: Ruling[];
  unit: number; // cents for one band
  rest: number; // charges with no row of their own, billed as agreed
  more: number; // and those that differ
}

export const ROWS = 5;
const BANDS = 6; // on the charge that differs most

/** Contract figures as `priceSteps` takes them; tax passed through is not checked, so it has no row. */
export function rulings(inv: Pick<InvoiceState, 'matches'>): Rulings {
  const all = inv.matches
    .filter((m) => m.status !== 'pass')
    .map((m): Ruling => ({
      n: m.n,
      label: m.description || CHARGE_LABEL[m.code],
      billed: Math.round(m.amount * 100),
      agreed: m.expected != null ? Math.round(m.expected * 100) : m.status === 'unexpected' || m.status === 'included' ? 0 : null,
      twice: m.status === 'duplicate',
    }));
  const off = (r: Ruling) => (r.agreed == null ? Infinity : Math.abs(r.billed - r.agreed));
  // those that differ most come first to a row; the rows then stand in the invoice's own order
  const rows = [...all].sort((a, b) => off(b) - off(a) || a.n - b.n).slice(0, ROWS);
  const left = all.filter((r) => !rows.includes(r));
  const most = Math.max(0, ...all.map(off).filter(Number.isFinite));
  return { rows: rows.sort((a, b) => a.n - b.n), unit: roundStep(Math.max(100, most / BANDS)), rest: left.filter((r) => off(r) === 0).length, more: left.filter((r) => off(r) !== 0).length };
}

export const PITCH = 4;
/** The two rulings across `w` pixels: where each line stands. Equal amounts give the very same lines. */
export function lines(r: Ruling, unit: number, w: number): { agreed: number[]; billed: number[]; bands: number } {
  const n = Math.max(1, Math.floor(w / PITCH));
  const at = (k: number) => Array.from({ length: Math.ceil(k) }, (_, i) => (i * n * PITCH) / k);
  if (r.agreed == null) return { agreed: [], billed: at(n), bands: 0 };
  const bands = Math.min((r.billed - r.agreed) / unit, n / 3);
  return { agreed: at(n), billed: at(Math.max(n / 2, n + bands)), bands: Math.abs(bands) };
}

/** The height the scene takes, so its place can be kept while its file is on its way. */
export const FIGURE = 104;
export const ROW = 26;
export const sceneHeight = (rows: number, narrow: boolean) => FIGURE + (narrow ? 48 : 28) + rows * ROW + (narrow ? 60 : 44) + 1;
