// Contract register queue filter (#1866): needs action is the union of the overdue-obligation,
// renewal-notice and missed-value queues the register rows already show; all keeps register order.
import { filterContracts, type ContractQueue, type RegisterContract } from '../../src/kernel/contractlife';
import { ok, done } from './_ok';

type Row = Pick<RegisterContract, 'id' | 'obligations' | 'renewal'>;
const row = (id: string, state?: 'overdue' | 'open', renewal?: 'ok' | 'notice due' | 'notice passed' | 'ended'): Row => ({
  id,
  obligations: state ? [{ state } as Row['obligations'][number]] : [],
  renewal: renewal ? ({ state: renewal } as Row['renewal']) : undefined,
});
const register = [
  row('quiet', 'open', 'ok'),
  row('overdue-1', 'overdue', 'ok'),
  row('notice-1', 'open', 'notice due'),
  row('ended-1', undefined, 'ended'),
  row('flagged-1', 'open', 'ok'),
  row('both-1', 'overdue', 'notice passed'),
  row('no-dates'),
];
const flagged = new Set(['flagged-1', 'both-1']);
const ids = (q: ContractQueue) => filterContracts(register, q, flagged).map((r) => r.id).join();

ok('all shows every contract in register order', ids('all') === 'quiet,overdue-1,notice-1,ended-1,flagged-1,both-1,no-dates');
ok('overdue is contracts with an overdue obligation', ids('overdue') === 'overdue-1,both-1');
ok('renewal is notice due, notice passed or ended, not ok or undated', ids('renewal') === 'notice-1,ended-1,both-1');
ok('missed is contracts carrying a missed-value flag', ids('missed') === 'flagged-1,both-1');
ok('needs action is the union, each contract once', ids('action') === 'overdue-1,notice-1,ended-1,flagged-1,both-1');
ok('a quiet register needs no action', filterContracts([row('a', 'open', 'ok')], 'action', new Set()).length === 0);
ok('no contracts filters to nothing', filterContracts([], 'action', flagged).length === 0);
done();
