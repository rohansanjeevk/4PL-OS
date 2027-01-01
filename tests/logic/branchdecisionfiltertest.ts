// The decided-in-the-branch queue filter (#2012): can come back is a person's own decision that still fits
// today, cannot is their own decision that no longer fits, simulated stays in the branch.
import { ok, done } from './_ok';
import { filterDecisions, type DecisionQueue } from '../../src/kernel/branchmerge';

const decisions = [
  { id: 'load-fits', simulated: false },
  { id: 'plan-blocked', simulated: false },
  { id: 'sim-load', simulated: true },
];
const fits = (d: { id: string }) => d.id === 'load-fits' || d.id === 'sim-load';
const ids = (q: DecisionQueue) => filterDecisions(decisions, q, fits).map((d) => d.id).join(',');

ok('all shows every decision', ids('all') === 'load-fits,plan-blocked,sim-load');
ok('can come back is only the own decision that still fits', ids('fits') === 'load-fits');
ok('cannot is only the own decision that no longer fits', ids('blocked') === 'plan-blocked');
ok('simulated is only the simulated decision', ids('simulated') === 'sim-load');
ok('a simulated decision is never in can come back, even when it would fit', !filterDecisions(decisions, 'fits', fits).some((d) => d.simulated));
ok('the three queues partition the list', ids('fits').split(',').length + ids('blocked').split(',').length + ids('simulated').split(',').length === decisions.length);
ok('an empty list stays empty in every queue', (['fits', 'blocked', 'simulated', 'all'] as const).every((q) => filterDecisions([], q, fits).length === 0));
done();
