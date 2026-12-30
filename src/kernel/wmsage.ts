// Sandbox-only stock ageing: never infer a date or include another customer's pallets.
import { warehouseStoredAge, warehouseExpectedWithoutReceipt, type WarehouseAgeRow } from './metrics';
import { stockOf, type WmsState } from './wms';

export function practiceStockAge(st: WmsState, customerId: string, now: number, canSimulate: boolean): WarehouseAgeRow[] | null {
  if (!canSimulate || !st.customers.get(customerId)?.simulated) return null;
  return warehouseStoredAge(stockOf(st, customerId), customerId, now);
}

/** No practice notice data is available in a live workspace or for a real customer. */
export function practiceExpectedWithoutReceipt(st: WmsState, customerId: string, now: number, canSimulate: boolean) {
  if (!canSimulate || !st.customers.get(customerId)?.simulated) return null;
  return warehouseExpectedWithoutReceipt(st.asns.values(), customerId, now);
}
