// The sensor keys queue filter (#1960): active and revoked partition the list, and never used is the active
// keys with no last-used time — a revoked key is never in the never-used queue, however it was used.
import { ok, done } from './_ok';
import { filterSensorKeys, type SensorKey } from '../../src/kernel/sensorlinks';

const keys: SensorKey[] = [
  { id: 'a', name: 'Used', createdAt: 1, lastUsedAt: 5 },
  { id: 'b', name: 'Fresh', createdAt: 2 },
  { id: 'c', name: 'Gone used', createdAt: 3, lastUsedAt: 6, revokedAt: 7 },
  { id: 'd', name: 'Gone fresh', createdAt: 4, revokedAt: 8 },
];
const ids = (q: Parameters<typeof filterSensorKeys>[1]) => filterSensorKeys(keys, q).map((x) => x.id).join(',');
ok('all keys shows every key', ids('all') === 'a,b,c,d');
ok('active is the keys not revoked', ids('active') === 'a,b');
ok('revoked is the keys with a revoked time', ids('revoked') === 'c,d');
ok('active and revoked partition the list', filterSensorKeys(keys, 'active').length + filterSensorKeys(keys, 'revoked').length === keys.length);
ok('never used is active with no last-used time', ids('never') === 'b');
ok('an empty list stays empty in every queue', (['active', 'never', 'revoked', 'all'] as const).every((q) => filterSensorKeys([], q).length === 0));
done();
