// Risk register queue filter (#1908): needs attention is open high/extreme or review
// overdue; uncovered is the summary’s high-with-no-playbook queue; closed risks are
// only in all, and the order is kept.
import { filterRiskEntries, registerFlags, type RiskEntry, type RiskQueue } from '../../src/kernel/risk';
import { ok, done } from './_ok';

const D = 864e5;
const now = 1000 * D;
const entry = (id: string, over: Partial<RiskEntry> = {}): RiskEntry => ({
  id, scope: 'site', subject: id, title: id, likelihood: 2, impact: 2,
  owner: 'Owner', mitigation: 'Mitigation', status: 'open', ...over,
});
const entries = [
  entry('uncovered', { likelihood: 3, impact: 5 }),
  entry('covered', { likelihood: 2, impact: 5, status: 'mitigating' }),
  entry('overdue', { reviewAt: now - D }),
  entry('both', { likelihood: 5, impact: 3, reviewAt: now - D }),
  entry('calm', { reviewAt: now + D }),
  entry('closed', { likelihood: 5, impact: 5, reviewAt: now - D, status: 'closed' }),
];
const playbooks = [{ riskIds: ['covered', 'both'] }];
const ids = (queue: RiskQueue) => filterRiskEntries(entries, playbooks, queue, now).map((r) => r.id).join();
const flags = registerFlags({ entries, playbooks: playbooks as never }, now);

ok('all shows every risk in order, closed included', ids('all') === 'uncovered,covered,overdue,both,calm,closed');
ok('open excludes only closed risks', ids('open') === 'uncovered,covered,overdue,both,calm');
ok('high or extreme uses the score band threshold', ids('high') === 'uncovered,covered,both');
ok('review overdue excludes closed and future reviews', ids('overdue') === 'overdue,both');
ok('high with no playbook is the uncovered queue', ids('uncovered') === 'uncovered');
ok('needs attention is high/extreme or review overdue, once each', ids('attention') === 'uncovered,covered,overdue,both');
ok('queue counts agree with the register summary flags', filterRiskEntries(entries, playbooks, 'overdue', now).length === flags.overdueReviews.length && filterRiskEntries(entries, playbooks, 'uncovered', now).length === flags.uncovered.length);
ok('no risks filters to nothing', filterRiskEntries([], [], 'attention', now).length === 0);
done();
