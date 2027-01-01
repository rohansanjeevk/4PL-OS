// A warehouse customer's bill, line by line (#516): the same table for the warehouse and for the customer's portal.
import { useState } from 'react';
import { filterBillLines, type BillLineQueue, type WmsBill } from '@/kernel/wms';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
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
  const queueOptions: QueueOption<BillLineQueue>[] = QUEUES.map(([v, label, aria]) => [v, label, aria, filterBillLines(bill.lines, v).length]);
  const shown = queueShown(bill.lines, filterBillLines(bill.lines, queue), queueOptions.map((o) => o[3]));
  return (
    <div>
      {bill.lines.length > 0 && (
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={bill.lines.length} shown={shown.length} groupLabel="Filter bill lines by queue" />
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
