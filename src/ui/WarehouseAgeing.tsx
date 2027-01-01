import { useState } from 'react';
import { OTHER_DEFINITIONS, type WarehouseAgeRow } from '@/kernel/metrics';
import { filterAgeRows, type StockAgeQueue } from '@/kernel/wmsage';
import { Def } from './Explore';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';

/** Counted practice pallets, for one customer; the caller gates it to the sandbox. */
export function WarehouseAgeing({ rows }: { rows: WarehouseAgeRow[] }) {
  const def = OTHER_DEFINITIONS.warehouseStoredAge;
  const [queue, setQueue] = useState<StockAgeQueue>('all');
  const queueOptions: readonly QueueOption<StockAgeQueue>[] = [
    ['attention', 'Needs attention', 'Queue: items needing attention', filterAgeRows(rows, 'attention').length],
    ['old', '91+ days', 'Queue: items stored 91+ days', filterAgeRows(rows, 'old').length],
    ['unknown', 'Date unknown', 'Queue: items with unknown putaway date', filterAgeRows(rows, 'unknown').length],
    ['all', 'All items', 'Queue: every item', filterAgeRows(rows, 'all').length],
  ];
  const shown = queueShown(rows, filterAgeRows(rows, queue), queueOptions.map(([, , , count]) => count));
  return (
    <section className="mt-4" aria-label="Practice stock age" data-testid="wms-stock-age">
      <h3 className="text-section font-semibold">{def.name} <Def name={def.name} text={def.definition} /></h3>
      <p className="text-small text-muted">Practice pallets currently in locations, by completed days since putaway. This is not expiry or shelf life. Picked pallets and pallets at the dock are excluded. Counted stock has no sampling range.</p>
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={rows.length} shown={shown.length} groupLabel="Stock age queue" countTestId="stock-age-queue-count" />
      {rows.length && !shown.length ? (
        <p className="mt-2 text-small text-muted">No items in this queue.</p>
      ) : shown.length ? (
        <div className="overflow-x-auto"><table className="tnum mt-2 w-full max-w-[720px]" aria-label="Practice stock age by item">
          <thead className="text-left text-small text-muted"><tr className="border-b border-line"><th>Item</th><th>0–30 days</th><th>31–60 days</th><th>61–90 days</th><th>91+ days</th><th>Date unknown</th></tr></thead>
          <tbody>{shown.map((r) => <tr key={r.sku} className="border-b border-line2"><td>{r.sku}</td>{r.bands.map((n, i) => <td key={i}>{n.toLocaleString('en-IN')} {n === 1 ? 'pallet' : 'pallets'}</td>)}<td>{r.unknown.toLocaleString('en-IN')} {r.unknown === 1 ? 'pallet' : 'pallets'}</td></tr>)}</tbody>
        </table></div>
      ) : <p className="mt-2 text-small text-muted">No practice pallets in locations for this customer.</p>}
      {shown.some((r) => r.unknown > 0) && <p className="mt-1 text-small text-amber">A missing or future putaway date cannot be aged; check the recorded date.</p>}
    </section>
  );
}
