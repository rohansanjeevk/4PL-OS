// Feed-health operator summary (#2293): recorded feeds only, complete counts; not known stays not known.
import { ok, done } from './_ok';
import { feedHealthSummary, OTHER_DEFINITIONS } from '../../src/kernel/metrics';

const H = 36e5;
let s = feedHealthSummary([], 100 * H);
ok('no feeds: zeroes and no invented age', s.total === 0 && s.toCheck === 0 && s.oldestProblemH === null);
s = feedHealthSummary([
  { state: 'fine' },
  { state: 'fine' },
  { state: 'quiet', issue: { state: 'quiet', since: 52 * H } },
  { state: 'format', issue: { state: 'format', since: 90 * H } },
  { state: 'failing', issue: { state: 'failing', since: 99 * H }, aside: { by: 'a person', at: 99 * H } },
  { state: 'unknown' },
  { state: 'learning' },
  { state: 'paused' },
], 100 * H);
ok('usual, to check by problem, set aside, not known and other add up', s.total === 8 && s.usual === 2 && s.toCheck === 2 && s.quiet === 1 && s.format === 1 && s.refused === 0 && s.failing === 0 && s.setAside === 1 && s.notKnown === 1 && s.other === 2 && s.usual + s.toCheck + s.setAside + s.notKnown + s.other === s.total);
ok('oldest problem to check, set-aside problems left out', s.oldestProblemH === 48);
s = feedHealthSummary([{ state: 'quiet', issue: { state: 'quiet', since: 200 * H } }], 100 * H);
ok('a future problem time is left out, never invented', s.toCheck === 1 && s.oldestProblemH === null);
ok('the summary is defined in the catalogue', /not known because their arrivals are not logged/.test(OTHER_DEFINITIONS.feedHealthSummary.definition) && /sets nothing aside/.test(OTHER_DEFINITIONS.feedHealthSummary.definition));
done();
