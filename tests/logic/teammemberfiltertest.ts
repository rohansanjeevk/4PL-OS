// Team members queue filter (#1950): each role queue holds only that role, not signed
// in yet is a member with no last sign-in whatever their role, and all keeps the order.
import { filterMembers, type MemberQueue } from '../../src/kernel/team';
import { ok, done } from './_ok';

const members = [
  { key: 'a', role: 'admin' as const, lastSignInAt: 100 },
  { key: 'b', role: 'contributor' as const, lastSignInAt: undefined },
  { key: 'c', role: 'viewer' as const, lastSignInAt: 200 },
  { key: 'd', role: 'admin' as const, lastSignInAt: undefined },
];
const keys = (q: MemberQueue) => filterMembers(members, q).map((m) => m.key).join();

ok('all shows every member in order', keys('all') === 'a,b,c,d');
ok('admins are only admins', keys('admin') === 'a,d');
ok('contributors are only contributors', keys('contributor') === 'b');
ok('viewers are only viewers', keys('viewer') === 'c');
ok('not signed in yet crosses roles', keys('not-signed-in') === 'b,d');
ok('no members filters to nothing', filterMembers([], 'admin').length === 0);
done();
