// Lane-tender operator summary (#1819): recorded tenders only.
import { ok, done } from './_ok';
import { OTHER_DEFINITIONS, tenderSummary } from '../../src/kernel/metrics';

const D = 864e5, now = 100 * D;
const t = (status: 'open' | 'awarded' | 'cancelled', lanes: string[], bids: [string, string][], extra: object = {}) => ({
  status, openedAt: 90 * D, dueAt: 105 * D, lanes: lanes.map((key) => ({ key })), bids: bids.map(([partyId, laneKey]) => ({ partyId, laneKey })), ...extra,
});

let s = tenderSummary([], now);
ok('no tenders: zeroes and no invented rates', s.open === 0 && s.finished === 0 && s.awardedShare === null && s.medianCarriers === null && s.medianDaysToAward === null);
s = tenderSummary([
  t('open', ['a', 'b'], [['c1', 'a']]),
  t('open', ['a'], [], { dueAt: 120 * D }),
  t('open', ['a'], [], { dueAt: 99 * D }),
  t('open', ['a'], [['c1', 'a'], ['c2', 'a']]),
], now);
ok('uncovered lanes and due-soon count only open, uncovered, within 7 days and not past due', s.open === 4 && s.uncoveredLanes === 3 && s.dueSoonUncovered === 1);
s = tenderSummary([
  t('awarded', ['a', 'b'], [['c1', 'a'], ['c1', 'b'], ['c2', 'a']], { award: { at: 94 * D } }),
  t('awarded', ['a'], [['c3', 'a']], { award: { at: 92 * D } }),
  t('cancelled', ['a'], [['c1', 'a'], ['c2', 'a']]),
  t('open', ['a'], []),
], now);
ok('finished share, median distinct carriers and median days to award', s.finished === 3 && s.awarded === 2 && Math.abs((s.awardedShare ?? 0) - 2 / 3) < 1e-9 && s.medianCarriers === 2 && s.medianDaysToAward === 3);
s = tenderSummary([t('awarded', ['a'], [['c1', 'a']]), t('awarded', ['a'], [['c1', 'a'], ['c2', 'a']], { award: { at: 80 * D } })], now);
ok('an award time before opening is not measured', s.medianDaysToAward === null && s.medianCarriers === 1.5);
ok('the summary is defined in the catalogue', /due within 7 days/.test(OTHER_DEFINITIONS.tenderSummary.definition));
done();
