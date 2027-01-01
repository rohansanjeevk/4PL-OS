// My board pinned-chart queue filter (#2110): queues mean the source kind each pin card already states.
import { ok, done } from './_ok';
import { filterPins, type Pin, type PinQueue } from '../../src/kernel/boards';

const pins = [
  { id: 'a', title: 'A', source: { kind: 'question', q: 'late by carrier' }, at: 1 },
  { id: 'b', title: 'B', source: { kind: 'module', moduleId: 'm1' }, at: 2 },
  { id: 'c', title: 'C', source: { kind: 'query', ref: 'q1' }, at: 3 },
  { id: 'd', title: 'D', source: { kind: 'question', q: 'by week' }, at: 4 },
] as Pin[];
const ids = (q: PinQueue) => filterPins(pins, q).map((p) => p.id).join(',');

ok('all keeps every pin in board order', ids('all') === 'a,b,c,d');
ok('by rule is the question pins', ids('question') === 'a,d');
ok('saved queries are the query pins', ids('query') === 'c');
ok('written by Claude is the module pins', ids('module') === 'b');
ok(
  'the three kind queues partition the pins',
  filterPins(pins, 'question').length + filterPins(pins, 'query').length + filterPins(pins, 'module').length === pins.length,
);
ok('a pin is in exactly one kind queue', (['question', 'query', 'module'] as PinQueue[]).filter((q) => filterPins(pins, q).includes(pins[1])).length === 1);
ok('no pins, no queue entries', filterPins([], 'question').length === 0);
done();
