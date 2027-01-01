// Practice feeds for the sandbox (#1205): one that goes quiet, one whose weight column is renamed, one as usual. Made-up
// runs only: they add no order or rate card. Written by `practiceFeeds` in kernel.tsx, which refuses the live workspace.
import type { DataSource } from './datafeeds';
import { evtId } from './ids';
import type { KernelEvent } from './types';

const D = 864e5;
const IST = 330 * 60_000;
const ORDER_COLS = ['PO', 'Client', 'Origin', 'Destination', 'Ready', 'Required', 'Gross weight kg', 'Volume cbm'];
const ORDER_MAP = { po: 'PO', client: 'Client', origin: 'Origin', destination: 'Destination', ready: 'Ready', required: 'Required', weight: 'Gross weight kg', volume: 'Volume cbm' };
const RATE_COLS = ['Carrier', 'Origin', 'Destination', 'Rate', 'Valid from'];

export const PRACTICE_FEED_IDS = { quiet: 'practice-daily-orders', renamed: 'practice-warehouse-orders', usual: 'practice-rate-sheet' } as const;
export function practiceFeedEvents(now: number, actor: string): KernelEvent[] {
  if (!Number.isFinite(now) || !Number.isFinite(new Date(now).getTime())) throw new RangeError('Practice feeds need a valid sandbox clock date.');
  const today = Math.floor((now + IST) / D) * D - IST; // midnight in India
  const weekdays = (n: number, skip: number) => {
    const out: number[] = [];
    // today's run counts once it is past 09:00: without it the usual feed looked overdue every evening (#879)
    // Twice the requested weekdays plus a week covers weekends and a not-yet-due run.
    for (let i = 0; out.length < n + skip && i < 2 * (n + skip) + 7; i++) {
      const at = today - i * D + 9 * 3600_000;
      const day = new Date(at + IST).getUTCDay();
      if (!Number.isFinite(day) || !Number.isFinite(new Date(at - 60_000).getTime())) throw new RangeError('Practice feeds cannot build history for this sandbox clock date.');
      if (at <= now && ![0, 6].includes(day)) out.push(at);
    }
    if (out.length < n + skip) throw new RangeError('Practice feeds cannot build history for this sandbox clock date.');
    return out.slice(skip).reverse(); // 09:00 on each weekday, the newest `skip` left out
  };
  const base = (t: number, ...key: string[]) => ({ id: evtId('sim', 'feeds', ...key), aggregateId: '_sources', shipmentId: '_sources', occurredAt: t, recordedAt: t, source: 'sim' as const, actor });
  const out: KernelEvent[] = [];
  const feed = (src: DataSource, at: number[], columns: string[], lastColumns = columns) => {
    out.push({ ...base(at[0] - 60_000, src.id, 'set', String(at[0])), type: 'DATA_SOURCE_SET', dataSource: src });
    at.forEach((t, i) => {
      const last = i === at.length - 1;
      const cols = last ? lastColumns : columns;
      const got = 24 + ((i * 7) % 9);
      const broken = Object.entries(src.mapping).filter(([, c]) => !cols.includes(c));
      const refused = broken.length ? got : i % 4 === 0 ? 1 : 0;
      out.push({
        ...base(t, src.id, 'run', String(t)),
        type: 'DATA_IMPORTED', importId: `${src.id}:${t}`, sourceId: src.id, sourceName: src.name, holds: src.holds, updated: 0, practice: true, file: `${src.name}.xlsx`, columns: cols, got, taken: got - refused, already: 0, refused,
        reasons: refused ? [{ row: 2, msg: broken.length ? `the column "${broken[0][1]}" is not in the file` : 'a required value is blank' }] : [],
        ...(src.holds === 'orders' ? { dates: { Ready: 'dmy' as const, Required: 'dmy' as const } } : {}),
      });
    });
  };
  feed({ id: PRACTICE_FEED_IDS.quiet, name: 'Practice daily orders', holds: 'orders', mapping: ORDER_MAP, answers: {} }, weekdays(20, 4), ORDER_COLS);
  feed({ id: PRACTICE_FEED_IDS.renamed, name: 'Practice warehouse orders', holds: 'orders', mapping: ORDER_MAP, answers: {} }, weekdays(12, 0), ORDER_COLS, ORDER_COLS.map((c) => (c === 'Gross weight kg' ? 'Gross wt kg' : c)));
  feed({ id: PRACTICE_FEED_IDS.usual, name: 'Practice rate sheet', holds: 'rates', mapping: { carrier: 'Carrier', origin: 'Origin', destination: 'Destination', rate: 'Rate' }, answers: {} }, weekdays(12, 0), RATE_COLS);
  return out;
}
