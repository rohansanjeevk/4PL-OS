// The saved views projection (#1018): a person's named filters are theirs alone, saving the same
// name again replaces it, removing it is another event, and a hand-over set of ids never becomes
// part of a saved view.
import { ok, done } from './_ok';
import { VIEW_EVENT_FAMILY, cleanFilter, projectViews, sameFilter } from '../../src/kernel/views';

type Ev = { type: string; recordedAt: number; [k: string]: unknown };
const saved = (over: Record<string, unknown> = {}): Ev => ({
  type: 'VIEW_SAVED', recordedAt: 100, owner: 'u1', page: 'shipments', name: 'Late', filter: { status: 'late' }, ...over,
});

ok('VIEW_SAVED is a workspace-family event', VIEW_EVENT_FAMILY.VIEW_SAVED === 'workspace');

// projectViews: ownership, order, trimming
const mine = projectViews([
  saved({ name: '  Zebras ', recordedAt: 1 }),
  saved({ name: 'alpha', page: 'exceptions', recordedAt: 2 }),
  saved({ name: 'Someone else’s', owner: 'u2', recordedAt: 3 }),
], 'u1');
ok('only the owner’s views are shown, sorted by name and trimmed',
  mine.length === 2 && mine[0].name === 'alpha' && mine[1].name === 'Zebras' && mine[1].at === 1);
ok('a person with no saved views gets an empty list', projectViews([saved()], 'nobody').length === 0);

// Saving again replaces; the other page is a different view
const replaced = projectViews([
  saved({ name: 'Late', filter: { status: 'late' }, recordedAt: 1 }),
  saved({ name: 'LATE', filter: { status: 'held' }, recordedAt: 2 }),
  saved({ name: 'late', page: 'exceptions', filter: { kind: 'damage' }, recordedAt: 3 }),
], 'u1');
ok('saving the same name again in any case replaces it, per page',
  replaced.length === 2 &&
  replaced.find((v) => v.page === 'shipments')?.filter.status === 'held' &&
  replaced.find((v) => v.page === 'shipments')?.at === 2 &&
  replaced.find((v) => v.page === 'exceptions')?.filter.kind === 'damage');

// Removal and ignored events
const afterRemove = projectViews([
  saved({ name: 'Late' }),
  saved({ name: 'Held', filter: { status: 'held' } }),
  saved({ name: ' late ', removed: true }),
  saved({ name: 'Never saved', removed: true }),
], 'u1');
ok('a removed event deletes the view, and removing an unknown name is a no-op',
  afterRemove.length === 1 && afterRemove[0].name === 'Held');
ok('other event types and views missing a page or name are ignored',
  projectViews([
    saved({ type: 'NOTE_ADDED' }),
    saved({ page: undefined }),
    saved({ name: undefined }),
    saved({ owner: undefined }),
  ], 'u1').length === 0);
ok('the stored filter is cleaned on the way in',
  projectViews([saved({ filter: { status: 'late', ids: 'a,b', empty: '' } })], 'u1')[0].filter.status === 'late' &&
  !('ids' in projectViews([saved({ filter: { ids: 'a,b' } })], 'u1')[0].filter));

// cleanFilter
const cleaned = cleanFilter({
  status: 'late', ids: 'a,b', idsLabel: 'Handed over', empty: '', count: 3, flag: true, none: null,
  longest: 'x'.repeat(200), tooLong: 'x'.repeat(201),
});
ok('cleanFilter keeps short string values, including one at the limit',
  cleaned.status === 'late' && cleaned.longest.length === 200 && Object.keys(cleaned).length === 2);
ok('cleanFilter drops hand-over ids, empty, non-string and over-long values',
  !('ids' in cleaned) && !('idsLabel' in cleaned) && !('empty' in cleaned) &&
  !('count' in cleaned) && !('flag' in cleaned) && !('none' in cleaned) && !('tooLong' in cleaned));

// sameFilter
ok('sameFilter matches regardless of key order and hand-over ids',
  sameFilter({ status: 'late', lane: 'DEL-BOM', ids: 'a' }, { lane: 'DEL-BOM', status: 'late' }));
ok('sameFilter tells different filters apart',
  !sameFilter({ status: 'late' }, { status: 'held' }) && !sameFilter({ status: 'late' }, {}));

done();
