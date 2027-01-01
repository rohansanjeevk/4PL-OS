// The shared queue-filter row (#2122): it shows only when the unfiltered list
// has more than 10 rows, and a short list shows every row whatever queue was
// picked. The boundary is exact — 10 hides, 11 shows.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ok, done } from './_ok';
import { QUEUE_FILTER_MIN_ROWS, QueueFilter, queueFilterVisible, queueShown } from '../../src/ui/QueueFilter';

ok('the threshold is 10 rows', QUEUE_FILTER_MIN_ROWS === 10);
ok('an empty list has no filter row', !queueFilterVisible(0));
ok('10 rows: still no filter row', !queueFilterVisible(10));
ok('11 rows: the filter row shows', queueFilterVisible(11));
ok('a long list shows it', queueFilterVisible(500));

const rows = Array.from({ length: 10 }, (_, i) => i);
const filtered = [1, 3];
ok('a short list shows every row, ignoring the picked queue', queueShown(rows, filtered) === rows);
const long = Array.from({ length: 11 }, (_, i) => i);
ok('a long list shows the kernel filter’s answer', queueShown(long, filtered) === filtered);

const options = [
  ['attention', 'Needs attention', 'Queue: things needing a look'],
  ['all', 'All things', 'Queue: every thing'],
] as const;
const render = (total: number, shown: number) =>
  renderToStaticMarkup(
    createElement(QueueFilter, {
      options,
      value: 'all',
      onChange: () => {},
      total,
      shown,
      groupLabel: 'Things queue',
      countTestId: 'things-queue-count',
    }),
  );

ok('at 10 rows the row renders nothing', render(10, 10) === '');
const html = render(11, 4);
ok('at 11 rows the options render with their Queue: names', html.includes('aria-label="Queue: things needing a look"') && html.includes('aria-label="Queue: every thing"'), html);
ok('the picked queue is pressed, the other is not', html.includes('aria-pressed="true"') && html.includes('aria-pressed="false"'), html);
ok('the shown count reads N of M shown', html.includes('4 of 11 shown') && html.includes('data-testid="things-queue-count"'), html);
ok('the group carries its label', html.includes('role="group"') && html.includes('aria-label="Things queue"'), html);

done();
