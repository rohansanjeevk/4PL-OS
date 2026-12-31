// Master data change-proposal queue filter (#1884): waiting is proposed; decided is approved
// or rejected; approved and rejected are their own queues, and all keeps the order.
import { filterProposals, type ProposalState } from '../../src/kernel/masterdata';
import { ok, done } from './_ok';

const proposal = (key: string, status: ProposalState['status']) => ({ key, status });
const proposals = [
  proposal('waiting-1', 'proposed'),
  proposal('approved-1', 'approved'),
  proposal('rejected-1', 'rejected'),
  proposal('waiting-2', 'proposed'),
];
const keys = (q: Parameters<typeof filterProposals>[1]) => filterProposals(proposals, q).map((x) => x.key).join();

ok('all shows every proposal in order', keys('all') === 'waiting-1,approved-1,rejected-1,waiting-2');
ok('waiting is proposed only', keys('waiting') === 'waiting-1,waiting-2');
ok('decided is approved and rejected', keys('decided') === 'approved-1,rejected-1');
ok('approved and rejected are their own queues', keys('approved') === 'approved-1' && keys('rejected') === 'rejected-1');
ok('waiting and decided partition the proposals', filterProposals(proposals, 'waiting').length + filterProposals(proposals, 'decided').length === proposals.length);
ok('no proposals filters to nothing', filterProposals([], 'waiting').length === 0);
done();
