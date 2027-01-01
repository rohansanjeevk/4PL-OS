// The What changed findings queue filter (#1998): declines, improvements, other changes and those
// explained by a narrower one partition the findings, agreeing with headline() and the summary counts.
import { ok, done } from './_ok';
import { filterFindings, headline, type Finding, type FindingQueue } from '../../src/kernel/changes';
import type { Verdict } from '../../src/kernel/metrics';

const f = (key: string, verdict: Verdict, explainedBy?: string): Finding => ({
  measure: 'onTime',
  dim: null,
  key,
  label: key,
  now: { value: 0.8, n: 10 },
  before: { value: 0.9, n: 40 },
  delta: -0.1,
  verdict,
  p: 0.001,
  impact: 1,
  effect: '',
  ...(explainedBy ? { explainedBy } : {}),
  internal: false,
  estimate: false,
  sids: [],
  all: [],
});
// W2 is a decline explained by a narrower one, so it sits in the explained queue, never in declines
const rows = [f('W1', 'worse'), f('B1', 'better'), f('C1', 'changed'), f('W2', 'worse', 'a narrower slice'), f('B2', 'better', 'a narrower slice')];
const keys = (q: FindingQueue) => filterFindings(rows, q).map((x) => x.key).join(',');

ok('all changes shows every finding in the order given', keys('all') === 'W1,B1,C1,W2,B2');
ok('declines is the unexplained declines only', keys('declines') === 'W1');
ok('improvements is the unexplained improvements only', keys('improvements') === 'B1');
ok('other changes is the clear but neither-good-nor-bad findings', keys('other') === 'C1');
ok('explained is every finding a narrower one explains, whatever its verdict', keys('explained') === 'W2,B2');
ok('the four queues partition the findings', (['declines', 'improvements', 'other', 'explained'] as const).reduce((n, q) => n + filterFindings(rows, q).length, 0) === rows.length);
const h = headline(rows);
ok(
  'the queues agree with the headline groups the summary counts',
  filterFindings(rows, 'declines').length === h.worse.length && filterFindings(rows, 'improvements').length === h.better.length && filterFindings(rows, 'other').length === h.other.length && filterFindings(rows, 'explained').length === h.explained.length,
);
ok('a list with no declines has an empty declines queue', filterFindings(rows.filter((x) => x.key !== 'W1'), 'declines').length === 0);
ok('an empty list stays empty in every queue', (['declines', 'improvements', 'other', 'explained', 'all'] as const).every((q) => filterFindings([], q).length === 0));
done();
