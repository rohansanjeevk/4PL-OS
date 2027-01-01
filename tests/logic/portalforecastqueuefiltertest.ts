// The portal forecast lines queue filter (#1986): waiting, decided and no proposal partition the lines by the
// same proposal status each line already states; a line with a proposal still waiting is waiting even when an
// earlier proposal on it was decided, and a line with no proposal is in neither proposal queue.
import { ok, done } from './_ok';
import { filterPortalLines, type PortalLineQueue } from '../../src/kernel/demand';

const lines = [
  { key: 'a', period: '2027-02', sku: 'waiting only' },
  { key: 'b', period: '2027-02', sku: 'accepted' },
  { key: 'c', period: '2027-02', sku: 'declined then waiting' },
  { key: 'd', period: '2027-02', sku: 'no proposal' },
  { key: 'a', period: '2027-03', sku: 'same series, other period' },
];
const proposals = [
  { key: 'a', period: '2027-02', status: 'pending' as const },
  { key: 'b', period: '2027-02', status: 'accepted' as const },
  { key: 'c', period: '2027-02', status: 'declined' as const },
  { key: 'c', period: '2027-02', status: 'pending' as const },
];
const names = (q: PortalLineQueue) => filterPortalLines(lines, proposals, q).map((l) => l.sku).join(',');
ok('all lines shows every line', names('all') === 'waiting only,accepted,declined then waiting,no proposal,same series, other period');
ok('waiting is a proposal still pending', names('waiting') === 'waiting only,declined then waiting');
ok('decided is proposals with none pending', names('decided') === 'accepted');
ok('no proposal yet is no proposal on that period', names('noProposal') === 'no proposal,same series, other period');
ok(
  'the three queues partition the lines',
  filterPortalLines(lines, proposals, 'waiting').length + filterPortalLines(lines, proposals, 'decided').length + filterPortalLines(lines, proposals, 'noProposal').length === lines.length,
);
ok('a decided-then-waiting line is not in the decided queue', !names('decided').includes('declined then waiting'));
ok('an empty list stays empty in every queue', (['waiting', 'decided', 'noProposal', 'all'] as const).every((q) => filterPortalLines([], proposals, q).length === 0));
done();
