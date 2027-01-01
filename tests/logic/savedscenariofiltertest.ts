// The Saved scenarios queue filter (#1996): makes-late and no-extra-late partition the list, as do
// with-moves and no-moves; a run adding no late delivery is never in makes-late, moves or not.
import { ok, done } from './_ok';
import { filterSavedScenarios, type SavedScenarioQueue } from '../../src/kernel/scenario';

const run = (name: string, extraLate: number, moves: number) => ({ name, summary: { extraLate, moves: Array.from({ length: moves }, () => ({})) as never[] } });
const rows = [run('late-moves', 2.5, 3), run('late-none', 0.4, 0), run('clear-moves', 0, 1), run('clear-none', 0, 0)];
const names = (q: SavedScenarioQueue) => filterSavedScenarios(rows, q).map((r) => r.name).join(',');

ok('all saved shows every row in the order given', names('all') === 'late-moves,late-none,clear-moves,clear-none');
ok('makes deliveries late is extra late above zero', names('late') === 'late-moves,late-none');
ok('no extra late is extra late of zero, moves or not', names('no-late') === 'clear-moves,clear-none');
ok('with moves is at least one recovery move', names('moves') === 'late-moves,clear-moves');
ok('no moves is no recovery moves', names('no-moves') === 'late-none,clear-none');
ok('makes-late and no-extra-late partition the list', filterSavedScenarios(rows, 'late').length + filterSavedScenarios(rows, 'no-late').length === rows.length);
ok('with-moves and no-moves partition the list', filterSavedScenarios(rows, 'moves').length + filterSavedScenarios(rows, 'no-moves').length === rows.length);
ok('an empty list stays empty in every queue', (['late', 'no-late', 'moves', 'no-moves', 'all'] as const).every((q) => filterSavedScenarios([], q).length === 0));
done();
