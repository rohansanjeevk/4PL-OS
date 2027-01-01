import { cx } from './bits';

/**
 * The one queue-filter row every list uses (#2122, part of #564). About 130
 * lists grew their own copy of this row during the filter series; screens move
 * onto this component a few per pull request, keeping their own options,
 * visible labels and distinct `Queue:` accessible names (#1963), and their
 * filter rule stays in their kernel module.
 *
 * The rule, defined once here: the row shows only when both hold —
 * 1. the unfiltered list has more than {@link QUEUE_FILTER_MIN_ROWS} rows, and
 * 2. some queue holds some but not all of those rows. When every queue but
 *    one is empty, picking a queue cannot split the list, so the row never
 *    shows; an “all” queue holding every row does not count as that one
 *    queue, and neither does a queue that happens to hold every row.
 * Otherwise every row shows whatever queue was picked — a short or unsplit
 * list needs no filter, and a queue picked while the list was long and
 * split must not hide rows once it shrinks or settles into one queue.
 * Screens apply that by filtering through {@link queueShown} instead of
 * their kernel filter directly, passing each queue’s count in its option.
 */
export const QUEUE_FILTER_MIN_ROWS = 10;

/**
 * Whether the filter row shows for a list of `total` unfiltered rows whose
 * queues hold `counts` rows each (one count per option, “all” included).
 */
export function queueFilterVisible(total: number, counts: readonly number[]): boolean {
  return total > QUEUE_FILTER_MIN_ROWS && counts.some((count) => count > 0 && count < total);
}

/**
 * The rows a screen shows: its kernel filter’s answer when the row is
 * visible, every row when it is not. `filtered` is the kernel filter applied
 * to `rows` for the picked queue; it is ignored while the row is hidden.
 */
export function queueShown<T>(rows: readonly T[], filtered: readonly T[], counts: readonly number[]): readonly T[] {
  return queueFilterVisible(rows.length, counts) ? filtered : rows;
}

export type QueueOption<Q extends string> = readonly [value: Q, label: string, ariaLabel: string, count: number];

export function QueueFilter<Q extends string>({
  options,
  value,
  onChange,
  total,
  shown,
  groupLabel,
  countTestId,
  className = 'mt-2',
}: {
  options: readonly QueueOption<Q>[];
  value: Q;
  onChange: (queue: Q) => void;
  /** Rows in the unfiltered list; the row hides at 10 or fewer. */
  total: number;
  /** Rows currently shown, for the “N of M shown” count. */
  shown: number;
  groupLabel: string;
  countTestId?: string;
  className?: string;
}) {
  if (!queueFilterVisible(total, options.map(([, , , count]) => count))) return null;
  return (
    <div className={cx(className, 'flex flex-wrap items-center gap-1')} role="group" aria-label={groupLabel}>
      {options.map(([val, label, aria]) => (
        <button
          key={val}
          aria-label={aria}
          aria-pressed={value === val}
          onClick={() => onChange(val)}
          className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', value === val ? 'bg-ink text-bg' : 'hover:bg-hover')}
        >
          {label}
        </button>
      ))}
      <span className="ml-2 text-[12px] text-muted" data-testid={countTestId}>
        {shown} of {total} shown
      </span>
    </div>
  );
}
