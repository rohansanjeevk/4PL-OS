// The city no-entry window queue filter (#2016): a truck-size queue is every window covering that size,
// sample is only the made-up practice windows.
import { ok, done } from './_ok';
import { filterWindows, type TruckSize, type WindowQueue } from '../../src/kernel/roadtime';

const windows: { id: string; vehicles: TruckSize[]; sample?: boolean }[] = [
  { id: 'heavy-medium', vehicles: ['medium', 'heavy'] },
  { id: 'light-only', vehicles: ['light'] },
  { id: 'sample-heavy', vehicles: ['heavy'], sample: true },
];
const ids = (q: WindowQueue) => filterWindows(windows, q).map((w) => w.id).join(',');

ok('all shows every window', ids('all') === 'heavy-medium,light-only,sample-heavy');
ok('heavy is every window covering heavy trucks, sample included', ids('heavy') === 'heavy-medium,sample-heavy');
ok('medium is only the window covering medium trucks', ids('medium') === 'heavy-medium');
ok('light is only the window covering light trucks', ids('light') === 'light-only');
ok('sample is only the practice window', ids('sample') === 'sample-heavy');
ok('a window covering several sizes is in each of those queues', ids('heavy').includes('heavy-medium') && ids('medium').includes('heavy-medium'));
ok('an empty list stays empty in every queue', (['heavy', 'medium', 'light', 'sample', 'all'] as const).every((q) => filterWindows([], q).length === 0));
done();
