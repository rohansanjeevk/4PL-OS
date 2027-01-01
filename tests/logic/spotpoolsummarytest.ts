// Spot pool operator summary (#1817): recorded offers only.
import { ok, done } from './_ok';
import { OTHER_DEFINITIONS, spotPoolSummary } from '../../src/kernel/metrics';

const H = 3600_000, now = 100 * H;
const o = (status: 'open' | 'awarded' | 'cancelled', bids: number, extra: object = {}) => ({ status, openedAt: 90 * H, closesAt: 102 * H, bids: Array.from({ length: bids }), ...extra });

let s = spotPoolSummary([], now);
ok('no offers: zeroes and no invented rates', s.open === 0 && s.finished === 0 && s.awardedShare === null && s.medianBids === null && s.medianHoursToAward === null);
s = spotPoolSummary([o('open', 0), o('open', 2), o('open', 0, { closesAt: 120 * H }), o('open', 0, { closesAt: 99 * H })], now);
ok('closing soon counts only open, no bid, within 4 hours and not already closed', s.open === 4 && s.closingNoBid === 1);
s = spotPoolSummary([o('awarded', 3, { award: { at: 94 * H } }), o('awarded', 1, { award: { at: 92 * H } }), o('cancelled', 2), o('open', 5)], now);
ok('finished share, median bids and median hours to award', s.finished === 3 && s.awarded === 2 && Math.abs((s.awardedShare ?? 0) - 2 / 3) < 1e-9 && s.medianBids === 2 && s.medianHoursToAward === 3);
s = spotPoolSummary([o('awarded', 1), o('awarded', 2, { award: { at: 80 * H } })], now);
ok('an award time before opening is not measured', s.medianHoursToAward === null && s.medianBids === 1.5);
ok('the summary is defined in the catalogue', /close within 4 hours/.test(OTHER_DEFINITIONS.spotPoolSummary.definition));
done();
