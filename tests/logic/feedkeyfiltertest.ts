// The feed key list queue filter (#1966): working, expired and revoked partition the list by the same
// keyState each row states; expiring soon and never used are working keys only, so a lapsed or withdrawn
// key is in neither.
import { ok, done } from './_ok';
import { filterFeedKeys, type FeedKey } from '../../src/kernel/feedkeys';

const DAY = 86_400_000;
const now = Date.UTC(2027, 0, 1, 12);
const key = (id: string, over: Partial<FeedKey>): FeedKey => ({
  id,
  name: id,
  scope: 'team',
  clientId: null,
  createdAt: now - 90 * DAY,
  expiresAt: now + 90 * DAY,
  lastUsedAt: now - DAY,
  revokedAt: null,
  ...over,
});
const working = key('working', {});
const soon = key('soon', { expiresAt: now + 30 * DAY, lastUsedAt: null });
const sooner = key('sooner', { expiresAt: now + 31 * DAY });
const expired = key('expired', { expiresAt: now, lastUsedAt: null });
const revoked = key('revoked', { expiresAt: now + 10 * DAY, lastUsedAt: null, revokedAt: now - DAY });
const keys = [working, soon, sooner, expired, revoked];
const ids = (q: Parameters<typeof filterFeedKeys>[1]) => filterFeedKeys(keys, q, now).map((k) => k.id).join(',');

ok('all keys shows every key', ids('all') === 'working,soon,sooner,expired,revoked');
ok('working is the live keys', ids('working') === 'working,soon,sooner');
ok('expired is only the lapsed key, expiry at now included', ids('expired') === 'expired');
ok('revoked is only the withdrawn key', ids('revoked') === 'revoked');
ok(
  'working, expired and revoked partition the list',
  filterFeedKeys(keys, 'working', now).length + filterFeedKeys(keys, 'expired', now).length + filterFeedKeys(keys, 'revoked', now).length === keys.length,
);
ok('expiring soon is at most 30 days left, 31 is not soon', ids('expiring') === 'soon');
ok('a revoked key ending within a month is not expiring soon', !filterFeedKeys(keys, 'expiring', now).some((k) => k.id === 'revoked'));
ok('never used is a working key with no last use', ids('never') === 'soon');
ok('an expired or revoked key is never in the never-used queue', !filterFeedKeys(keys, 'never', now).some((k) => k.id === 'expired' || k.id === 'revoked'));
ok('an empty list stays empty in every queue', (['working', 'expiring', 'never', 'expired', 'revoked', 'all'] as const).every((q) => filterFeedKeys([], q, now).length === 0));
done();
