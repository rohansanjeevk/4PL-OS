// The shared queue-filter row (#2122): it shows only when the unfiltered list
// has more than 10 rows and some queue holds some but not all of them. A
// short list, and a list settled into one queue, show every row whatever
// queue was picked. Both boundaries are exact.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ok, done } from './_ok';
import { QUEUE_FILTER_MIN_ROWS, QueueFilter, queueFilterVisible, queueShown } from '../../src/ui/QueueFilter';

ok('the threshold is 10 rows', QUEUE_FILTER_MIN_ROWS === 10);
ok('an empty list has no filter row', !queueFilterVisible(0, [0, 0]));
ok('10 rows: still no filter row, even split', !queueFilterVisible(10, [4, 6, 10]));
ok('11 rows split across queues: the filter row shows', queueFilterVisible(11, [4, 7, 11]));
ok('a long split list shows it', queueFilterVisible(500, [200, 300, 500]));

// Every queue but one empty: picking a queue cannot split the list.
ok('11 rows all in one queue: no filter row', !queueFilterVisible(11, [11, 0, 11]));
ok('every queue empty but “all”: no filter row', !queueFilterVisible(11, [0, 0, 11]));
ok('a queue holding every row is not a split', !queueFilterVisible(11, [11, 11, 11]));
ok('one queue holding some rows is a split, rest empty', queueFilterVisible(11, [4, 0, 11]));
ok('no counts at all: no filter row', !queueFilterVisible(11, []));

const rows = Array.from({ length: 10 }, (_, i) => i);
const filtered = [1, 3];
ok('a short list shows every row, ignoring the picked queue', queueShown(rows, filtered, [2, 8, 10]) === rows);
const long = Array.from({ length: 11 }, (_, i) => i);
ok('a long split list shows the kernel filter’s answer', queueShown(long, filtered, [2, 9, 11]) === filtered);
ok('a long list in one queue shows every row, ignoring the picked queue', queueShown(long, filtered, [11, 0, 11]) === long);

const render = (total: number, shown: number, attention: number) =>
  renderToStaticMarkup(
    createElement(QueueFilter, {
      options: [
        ['attention', 'Needs attention', 'Queue: things needing a look', attention],
        ['all', 'All things', 'Queue: every thing', total],
      ] as const,
      value: 'all',
      onChange: () => {},
      total,
      shown,
      groupLabel: 'Things queue',
      countTestId: 'things-queue-count',
    }),
  );

ok('at 10 rows the row renders nothing', render(10, 10, 4) === '');
ok('at 11 rows with every queue but one empty the row renders nothing', render(11, 11, 0) === '');
ok('at 11 rows all needing attention the row renders nothing', render(11, 11, 11) === '');
const html = render(11, 4, 4);
ok('at 11 split rows the options render with their Queue: names', html.includes('aria-label="Queue: things needing a look"') && html.includes('aria-label="Queue: every thing"'), html);
ok('the picked queue is pressed, the other is not', html.includes('aria-pressed="true"') && html.includes('aria-pressed="false"'), html);
ok('the shown count reads N of M shown', html.includes('4 of 11 shown') && html.includes('data-testid="things-queue-count"'), html);
ok('the group carries its label', html.includes('role="group"') && html.includes('aria-label="Things queue"'), html);

done();
