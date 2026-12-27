// What a carrier's scorecard has actually recorded (#1428): legs on time of legs done, and tenders accepted of tenders
// answered or expired, each with its likely range, or no figure at all when there is no record. `Scorecard.onTimePct` and
// `acceptPct` are not these: they start from an assumed average and exist to rank carriers fairly on a short record.
import { wilson } from './metrics';
import type { Scorecard } from './orders';

export interface CarrierRecord {
  /** null: nothing recorded, so there is no rate */
  value: number | null;
  k: number;
  n: number;
  lo: number;
  hi: number;
}
const of = (k: number, n: number): CarrierRecord => {
  const [lo, hi] = n ? wilson(k, n) : [0, 1];
  return { value: n ? k / n : null, k, n, lo, hi };
};
export const onTimeRecord = (s: Pick<Scorecard, 'legs' | 'onTime'> | undefined): CarrierRecord => of(s?.onTime ?? 0, s?.legs ?? 0);
export const acceptRecord = (s: Pick<Scorecard, 'tenders' | 'accepted'> | undefined): CarrierRecord => of(s?.accepted ?? 0, s?.tenders ?? 0);
const pct = (v: number) => `${Math.round(v * 100)}%`;
export const recordText = (r: CarrierRecord): string => (r.value == null ? '—' : pct(r.value));
export const recordRange = (r: CarrierRecord): string => (r.value == null ? '' : `${Math.round(r.lo * 100)} to ${pct(r.hi)}`);
