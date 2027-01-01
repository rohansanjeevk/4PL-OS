// Cargo insurance queue filter (#1852): in-force/ended mean what the summary counts.
import { ok, done } from './_ok';
import { filterInsurancePolicies, type InsuranceQueue } from '../../src/kernel/insurance';
import { cargoInsuranceSummary } from '../../src/kernel/metrics';

const D = 864e5, now = 100 * D;
const pol = (from: number, to: number) => ({ coverInr: 100000, premiumInr: 500, from, to });
const entries = [
  ['a', { policy: pol(now - D, now + D), claims: [] }],
  ['b', { policy: pol(now - D, now + D), claims: [{ amountInr: 1000 }] }],
  ['c', { policy: pol(now - 70 * D, now - D), claims: [{ amountInr: 1000 }, { amountInr: 2000 }] }],
  ['d', { policy: pol(now + D, now + 60 * D), claims: [] }],
  ['e', { claims: [] }],
] as const;
const ids = (q: InsuranceQueue, at = now) => filterInsurancePolicies(entries, q, at).map(([sid]) => sid).join(',');

ok('all keeps every policy in order, and only policies', ids('all') === 'a,b,c,d');
ok('in force is started and not yet ended', ids('in-force') === 'a,b');
ok('ended is past its end', ids('ended') === 'c');
ok('a policy not yet started is in neither queue', !ids('in-force').includes('d') && !ids('ended').includes('d'));
ok('claim sent counts policies with a claim, in force or ended', ids('claim-sent') === 'b,c');
const sum = cargoInsuranceSummary(entries.map(([, x]) => ({ quotes: [], policy: 'policy' in x ? x.policy : undefined, claims: x.claims })), now);
ok('in-force and ended counts agree with the summary', filterInsurancePolicies(entries, 'in-force', now).length === sum.inForce && filterInsurancePolicies(entries, 'ended', now).length === sum.ended);
ok('no clock: nothing called in force or ended, claims still shown', ids('in-force', Number.NaN) === '' && ids('ended', Number.NaN) === '' && ids('claim-sent', Number.NaN) === 'b,c');
ok('no policies, no queue entries', filterInsurancePolicies([], 'in-force', now).length === 0);
done();
