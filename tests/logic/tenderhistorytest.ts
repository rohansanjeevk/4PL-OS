// Tender history: completed legs only, full calendar months, deduplication and contract end dates.
import { ok, done } from './_ok';
import { tenderHistory } from '../../src/kernel/metrics';
import { tenderCalendar } from '../../src/kernel/rfq';
import type { ShipmentState } from '../../src/kernel/types';
import type { CardState } from '../../src/kernel/audit';

const now = Date.UTC(2026, 11, 20);
const make = (id: string, at: number | undefined, plannedAt = now): ShipmentState => ({
  id, plan: { weightKg: 1200 }, legs: [{ mode: 'road', from: 'BHW', to: 'GGN', partyId: 'C1', milestones: [{ act: at, plannedAt }] }],
} as unknown as ShipmentState);
const jan = make('a', Date.UTC(2026, 0, 7));
const nov = make('b', Date.UTC(2026, 10, 8));
const planned = make('p', undefined, Date.UTC(2026, 1, 8));
const tooOld = make('old', Date.UTC(2025, 10, 1));
const current = make('current', Date.UTC(2026, 11, 1));
const h = tenderHistory([jan, jan, nov, planned, tooOld, current], now);
ok('only actual completed legs in previous 12 full months are counted once', h.length === 1 && h[0].months.reduce((n, m) => n + m.legs, 0) === 2);
ok('history retains each calendar month including empty months', h[0].months.length === 12 && h[0].months[1].month === '2026-01' && h[0].months[1].legs === 1 && h[0].months[11].legs === 1);
ok('volume and weight use the observed legs', h[0].perMonth === 0.2 && h[0].avgWeightKg === 1200);
const card = (id: string, start: number, end: number) => ({ id, validFrom: start, validTo: end } as CardState);
const D = 864e5;
const c = tenderCalendar([card('soon', now - D, now + 2 * D), card('later', now - D, now + 91 * D), card('expired', now - D * 3, now - D), card('future', now + D, now + D * 2)], now);
ok('calendar includes recorded cards ending in 90 days, including future cards', c.length === 2 && c[0].id === 'future' && c[1].id === 'soon');
done();
