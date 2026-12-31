// Quality/CAPA operator summary (#1838): recorded cases only, verdicts reused from capaEffectiveness.
import { ok, done } from './_ok';
import { OTHER_DEFINITIONS, capaSummary } from '../../src/kernel/metrics';

const D = 864e5, now = 100 * D;
let s = capaSummary([], now);
ok('no cases: zeroes and no invented median', s.awaitingCheck === 0 && s.reviewed === 0 && s.medianDaysToClose === null);
s = capaSummary([
  { openedAt: 90 * D, actions: [{ dueAt: 99 * D }, { dueAt: 103 * D }, { dueAt: 120 * D }, { dueAt: 95 * D, closedAt: 96 * D }] },
  { openedAt: 80 * D, actions: [{ dueAt: 85 * D, closedAt: 90 * D }], review: { before: { total: 40, affected: 18 }, after: { total: 40, affected: 4 } } },
  { openedAt: 70 * D, actions: [{ dueAt: 75 * D, closedAt: 84 * D }], review: { before: { total: 40, affected: 4 }, after: { total: 40, affected: 18 } } },
  { openedAt: 60 * D, actions: [{ dueAt: 65 * D, closedAt: 66 * D }], review: { before: { total: 40, affected: 10 }, after: { total: 40, affected: 9 } } },
], now);
ok('awaiting, overdue and due-soon actions', s.awaitingCheck === 1 && s.overdueActions === 1 && s.dueSoonActions === 1);
ok('reviewed verdicts reuse the effectiveness check', s.reviewed === 3 && s.improved === 1 && s.worse === 1 && s.noClearChange === 1);
ok('median days to last closed action', s.medianDaysToClose === 10);
s = capaSummary([{ openedAt: 0, actions: [{ dueAt: 1 }] }], Number.NaN);
ok('a bad clock invents no overdue count', s.overdueActions === 0 && s.dueSoonActions === 0);
ok('the summary is defined in the catalogue', /effectiveness verdict/.test(OTHER_DEFINITIONS.capaSummary.definition) && /simulated practice/.test(OTHER_DEFINITIONS.capaSummary.definition));
done();
