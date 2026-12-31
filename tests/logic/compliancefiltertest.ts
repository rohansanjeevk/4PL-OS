// Compliance queue filter (#1874): a row is in a queue by the held, road and origin meanings the
// screen shows; needs action is a hold, road papers to fix, or a duty rate still needing a
// certificate, so a qualifying shipment or a cleared match alone is not needs action.
import { filterComplianceRows, type ComplianceQueue } from '../../src/kernel/compliance';
import { ok, done } from './_ok';

const row = (id: string, c: { held?: boolean; road?: number; agreement?: string | null; qualifies?: boolean; hits?: number }) => ({
  id,
  c: {
    held: !!c.held,
    road: Array.from({ length: c.road ?? 0 }, () => ({})),
    origin: { agreement: c.agreement ?? null, qualifies: !!c.qualifies },
    screening: { hits: Array.from({ length: c.hits ?? 0 }, () => ({})) },
  },
});
const rows = [
  row('held-1', { held: true, hits: 1 }),
  row('road-1', { road: 2 }),
  row('cert-1', { agreement: 'CEPA' }),
  row('qual-1', { agreement: 'CEPA', qualifies: true }),
  row('cleared-1', { hits: 1 }),
  row('both-1', { road: 1, agreement: 'CEPA', qualifies: true, hits: 1 }),
];
const ids = (q: ComplianceQueue) => filterComplianceRows(rows, q).map((r) => r.id).join();

ok('all shows every row in list order', ids('all') === 'held-1,road-1,cert-1,qual-1,cleared-1,both-1');
ok('on hold is only the held shipment, not a cleared match', ids('held') === 'held-1');
ok('road papers to fix is a row with a road issue', ids('road') === 'road-1,both-1');
ok('duty opportunity is a row with an agreement, qualifying or not', ids('duty') === 'cert-1,qual-1,both-1');
ok('cleared is a match that is no longer held', ids('cleared') === 'cleared-1,both-1');
ok('needs action is the union, each row once, without qualifying or cleared alone', ids('attention') === 'held-1,road-1,cert-1,both-1');
ok('no rows filters to nothing', filterComplianceRows([], 'attention').length === 0);
done();
