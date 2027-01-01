// The what-may-act-alone queue filter (#1974): spends money and spends nothing partition the list by the same
// per-day spend each row states, and earned and not earned yet partition it by the earned fact each row states.
import { ok, done } from './_ok';
import { filterChannels, type Channel } from '../../src/kernel/exposure';

const channel = (id: string, perDayInr: number): Channel => ({
  id: id as Channel['id'],
  name: id,
  unit: ['action', 'actions'],
  oneInr: perDayInr,
  actions: 1,
  perDayInr,
  records: [],
});
const paidEarned = channel('paid-earned', 50000);
const paidUnearned = channel('paid-unearned', 25000);
const freeEarned = channel('free-earned', 0);
const freeUnearned = channel('free-unearned', 0);
const channels = [paidEarned, paidUnearned, freeEarned, freeUnearned];
const earned = new Map([
  ['paid-earned', true],
  ['paid-unearned', false],
  ['free-earned', true],
]);
const ids = (q: Parameters<typeof filterChannels>[1]) => filterChannels(channels, q, earned).map((c) => c.id).join(',');

ok('all shows every part', ids('all') === 'paid-earned,paid-unearned,free-earned,free-unearned');
ok('spends money is a per-day spend above zero', ids('spends') === 'paid-earned,paid-unearned');
ok('spends nothing is a per-day spend of zero', ids('free') === 'free-earned,free-unearned');
ok('earned is only the parts that have earned acting alone', ids('earned') === 'paid-earned,free-earned');
ok('not earned yet includes a part with no earned fact recorded', ids('unearned') === 'paid-unearned,free-unearned');
ok(
  'spends money and spends nothing partition the list',
  filterChannels(channels, 'spends', earned).length + filterChannels(channels, 'free', earned).length === channels.length,
);
ok(
  'earned and not earned yet partition the list',
  filterChannels(channels, 'earned', earned).length + filterChannels(channels, 'unearned', earned).length === channels.length,
);
ok('a part that spends nothing is never in the spends-money queue', !filterChannels(channels, 'spends', earned).some((c) => c.perDayInr === 0));
ok(
  'an empty list stays empty in every queue',
  (['unearned', 'spends', 'free', 'earned', 'all'] as const).every((q) => filterChannels([], q, earned).length === 0),
);
done();
