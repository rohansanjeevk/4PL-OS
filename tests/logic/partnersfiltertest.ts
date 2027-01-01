// Partners carrier queue filter (#1902): blocked excludes a lift that still holds, expiring is a
// document in the warning window only (not expired or valid), incomplete is the checklist, and
// all keeps the order. These are the summary's blocked/expiring meanings.
import { filterPartners, type PartnerQueue } from '../../src/kernel/onboarding';
import { ok, done } from './_ok';

const doc = (state: 'valid' | 'expiring' | 'expired') => ({ id: state, kind: 'insurance' as const, name: state, expiresAt: 1, state, days: 1 });
const row = (key: string, block: unknown, docs: ReturnType<typeof doc>[], complete: boolean) =>
  ({ key, block, partner: { subject: key, docs, steps: {} }, prog: { complete } }) as never;
const list = [
  row('blocked', { partyId: 'a', expired: [], why: 'x' }, [doc('expired')], false),
  row('lifted', { partyId: 'b', expired: [], why: 'x', lifted: { reason: 'r', until: 9, by: 'u', at: 1 } }, [doc('expired'), doc('expiring')], false),
  row('expiring', null, [doc('valid'), doc('expiring')], true),
  row('clear', null, [doc('valid')], true),
  row('incomplete', null, [], false),
];
const keys = (q: PartnerQueue) => filterPartners(list, q).map((x: { key: string }) => x.key).join();

ok('all shows every carrier in order', keys('all') === 'blocked,lifted,expiring,clear,incomplete');
ok('blocked excludes a lift that still holds', keys('blocked') === 'blocked');
ok('expiring is the warning window only', keys('expiring') === 'lifted,expiring');
ok('incomplete is the checklist', keys('incomplete') === 'blocked,lifted,incomplete');
ok('no carriers filters to nothing', filterPartners([], 'blocked').length === 0);
done();
