// Returnable packaging balance (#2347): recorded movements only, returns matched
// oldest-first, returns beyond what went out counted apart, unreadable counted apart.
import { ok, done } from './_ok';
import { packagingBalances, packagingErrors, PACKAGING_EVENT_FAMILY } from '../../src/kernel/packaging';

const D = 864e5;
const NOW = 1_800_000_000_000;
let n = 0;
const move = (daysAgo: number, holder: string, kind: string, qty: number, direction: 'out' | 'returned', extra: Record<string, unknown> = {}) => ({
  id: `e${++n}`,
  type: 'PACKAGING_MOVED',
  recordedAt: NOW - daysAgo * D,
  holder,
  kind,
  qty,
  direction,
  ...extra,
});

const events = [
  // Kestrel: 100 pallets out 90 days ago, 40 back, then 50 more out 10 days ago.
  // The return matches the oldest lot, so 60 of the old lot and all 50 of the
  // new are still out and the age is the old lot's.
  move(90, 'kestrel', 'pallet', 100, 'out', { holderName: 'Kestrel Foods' }),
  move(30, 'kestrel', 'pallet', 40, 'returned'),
  move(10, 'kestrel', 'pallet', 50, 'out'),
  // Northwind crates: everything came back, and 5 more besides.
  move(60, 'northwind', 'crate', 20, 'out'),
  move(5, 'northwind', 'crate', 25, 'returned'),
  // A return recorded before anything went out matches nothing, even though
  // packaging went out later: it is unmatched, and the later lot stays out.
  move(20, 'velo', 'tote', 10, 'returned'),
  move(2, 'velo', 'tote', 10, 'out'),
  // Kinds and holders are kept apart, and a kind is kept as recorded.
  move(45, 'kestrel', 'IBC', 4, 'out'),
  // Unreadable movements are counted apart, never guessed into a balance.
  move(1, 'kestrel', 'pallet', 0, 'out'),
  move(1, '', 'pallet', 5, 'out'),
  move(1, 'kestrel', 'pallet', 5, 'sideways' as 'out'),
  { id: 'x', type: 'MILESTONE', recordedAt: NOW },
];

const bal = packagingBalances(events, NOW);
const row = (key: string) => bal.rows.find((r) => r.key === key);

ok('oldest outstanding first, settled rows last', bal.rows.map((r) => r.key).join() === 'kestrel|pallet,kestrel|ibc,velo|tote,northwind|crate');
ok('returns match the oldest lot, so the age is the oldest still out', row('kestrel|pallet')?.balance === 110 && row('kestrel|pallet')?.ageD === 90 && row('kestrel|pallet')?.out === 150 && row('kestrel|pallet')?.returned === 40);
ok('the holder name is carried as recorded', row('kestrel|pallet')?.holderName === 'Kestrel Foods');
ok('returns beyond what went out are counted apart, never a negative balance', row('northwind|crate')?.balance === 0 && row('northwind|crate')?.unmatchedReturns === 5 && row('northwind|crate')?.ageD === null);
ok('a return before anything went out matches nothing sent later', row('velo|tote')?.balance === 10 && row('velo|tote')?.unmatchedReturns === 10 && row('velo|tote')?.ageD === 2);
ok('a kind outside the offered list is kept as recorded', row('kestrel|ibc')?.balance === 4);
ok('totals count holders and units still out', bal.holders === 2 && bal.balance === 124 && bal.unmatchedReturns === 15);
ok('unreadable movements are counted apart', bal.unreadable === 3 && bal.movements === 8);
ok('no movements recorded is not checked, not zero held', packagingBalances([], NOW).rows.length === 0 && packagingBalances([], NOW).balance === 0);
ok('the event family is warehouse', PACKAGING_EVENT_FAMILY.PACKAGING_MOVED === 'warehouse');
ok('a movement a person records is checked before it is written', packagingErrors({ kind: 'pallet', holder: 'kestrel', qty: 10, direction: 'out' }).length === 0 && packagingErrors({ kind: '', holder: '', qty: 1.5, direction: 'sideways' }).length === 4);

done();
