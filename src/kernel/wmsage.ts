// Sandbox-only stock ageing: never infer a date or include another customer's pallets.
import { warehouseStoredAge, warehouseExpectedWithoutReceipt, type WarehouseAgeRow } from './metrics';
import { stockOf, type WmsState } from './wms';

export function practiceStockAge(st: WmsState, customerId: string, now: number, canSimulate: boolean): WarehouseAgeRow[] | null {
  if (!canSimulate || !st.customers.get(customerId)?.simulated) return null;
  return warehouseStoredAge(stockOf(st, customerId), customerId, now);
}

export type StockAgeQueue = 'attention' | 'old' | 'unknown' | 'all';

/** The practice stock-age queue filter (#1956): 91+ days and date unknown use the same band and
 *  unknown count each item row states; needs attention is either. Order is kept. */
export function filterAgeRows(rows: WarehouseAgeRow[], queue: StockAgeQueue): WarehouseAgeRow[] {
  if (queue === 'all') return rows;
  if (queue === 'old') return rows.filter((r) => r.bands[3] > 0);
  if (queue === 'unknown') return rows.filter((r) => r.unknown > 0);
  return rows.filter((r) => r.bands[3] > 0 || r.unknown > 0);
}

/** No practice notice data is available in a live workspace or for a real customer. */
export function practiceExpectedWithoutReceipt(st: WmsState, customerId: string, now: number, canSimulate: boolean) {
  if (!canSimulate || !st.customers.get(customerId)?.simulated) return null;
  return warehouseExpectedWithoutReceipt(st.asns.values(), customerId, now);
}
