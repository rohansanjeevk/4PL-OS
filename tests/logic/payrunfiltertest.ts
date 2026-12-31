// Payment-run queue filter (#1858): draft, approved and void partition the runs; all keeps their order.
import { filterPayRuns, type PayRunState } from '../../src/kernel/payables';
import { ok, done } from './_ok';

const run = (id: string, status: PayRunState['status']) => ({ id, status });
const runs = [run('draft-1', 'draft'), run('approved-1', 'approved'), run('void-1', 'void'), run('draft-2', 'draft')];
const ids = (q: Parameters<typeof filterPayRuns>[1]) => filterPayRuns(runs, q).map((r) => r.id).join();

ok('all shows every run in order', ids('all') === 'draft-1,approved-1,void-1,draft-2');
ok('draft is the queue still needing approval', ids('draft') === 'draft-1,draft-2');
ok('approved and void are their own queues', ids('approved') === 'approved-1' && ids('void') === 'void-1');
ok(
  'the three queues partition the runs',
  filterPayRuns(runs, 'draft').length + filterPayRuns(runs, 'approved').length + filterPayRuns(runs, 'void').length === runs.length,
);
ok('no runs filters to nothing', filterPayRuns([], 'draft').length === 0);
done();
