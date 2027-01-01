// A warehouse customer's bill, line by line (#516): the same table for the warehouse and for the customer's portal.
import { useState } from 'react';
import { filterBillLines, type BillLineQueue, type WmsBill } from '@/kernel/wms';
import { cx } from './bits';
import { day } from './format';
import { wholeInr } from './numberwords';

const D = 864e5;
export const inr = wholeInr;

const QUEUES = [
  ['storage', 'Storage', 'Queue: bill lines for storage'],
  ['handling', 'Handling', 'Queue: bill lines for receiving, putaway, picking and dispatch'],
  ['task', 'Tasks', 'Queue: bill lines for value-added tasks'],
  ['minimum', 'Minimum top-up', 'Queue: the minimum monthly charge top-up line'],
  ['all', 'All lines', 'Queue: every bill line'],
] as const;

export function WarehouseBill({ bill }: { bill: WmsBill }) {
  const [queue, setQueue] = useState<BillLineQueue>('all');
  const shown = filterBillLines(bill.lines, queue);
  return (
    <div>
      {bill.lines.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {QUEUES.map(([v, label, aria]) => (
            <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-raise' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted">
            {shown.length} of {bill.lines.length} shown
          </span>
        </div>
      )}
      {bill.lines.length > 0 && shown.length === 0 && <p className="mt-2 text-[12.5px] text-muted">No bill lines in this queue.</p>}
      <div className="scroll-x">
        <table className="tnum mt-2 w-full max-w-[720px]" aria-label="Draft storage bill">
          <thead className="text-left text-[11.5px] text-muted">
            <tr className="border-b border-line">
              <th className="py-1 font-normal">{bill.cutoffDay ? 'Monthly bill' : 'Draft bill'}, {day(bill.from)} to {day(bill.to - D)}{bill.simulated ? ' (practice)' : ''}</th>
              <th className="text-right font-normal">Quantity</th>
              <th className="text-right font-normal">Rate</th>
              <th className="text-right font-normal">Amount</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => (
              <tr key={`${l.what}-${l.label}`} className="border-b border-line2">
                <td className="py-1">{l.label}</td>
                <td className="text-right">
                  {l.qty.toLocaleString('en-IN')} {l.unit}
                </td>
                <td className="text-right">{inr(l.rateInr)}</td>
                <td className="text-right">{inr(l.amountInr)}</td>
              </tr>
            ))}
            <tr>
              <td className="py-1 font-medium">Total, before GST</td>
              <td />
              <td />
              <td className="text-right font-medium" data-testid="wms-bill-total">
                {inr(bill.totalInr)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
