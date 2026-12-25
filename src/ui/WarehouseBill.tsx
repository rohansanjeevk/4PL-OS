// A warehouse customer's bill, line by line (#516): the same table for the warehouse and for the customer's portal.
import type { WmsBill } from '@/kernel/wms';
import { day } from './format';

const D = 864e5;
export const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

export function WarehouseBill({ bill }: { bill: WmsBill }) {
  return (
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
        {bill.lines.map((l) => (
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
  );
}
