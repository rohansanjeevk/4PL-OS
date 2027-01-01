// Unit differences between a practice notice and its recorded receipt. No stock is changed.
import type { WmsLine, WmsState } from './wms';

export interface PracticeReceiptUnitDifference { sku: string; expected: number | null; received: number | null }

/** Only recorded receipts for the selected simulated customer and simulated notices are compared. */
export function practiceReceiptUnitDifferences(st: WmsState, customerId: string, canSimulate: boolean) {
  if (!canSimulate || !st.customers.get(customerId)?.simulated) return null;
  const sum = (lines: WmsLine[], sku: string): number | null => {
    let total = 0;
    for (const line of lines) if (line.sku === sku) {
      if (!Number.isFinite(line.units)) return null;
      total += line.units;
      if (!Number.isFinite(total)) return null;
    }
    return total;
  };
  return [...st.asns.values()].filter((a) => a.customerId === customerId && a.simulated && !!a.received).flatMap((a) => {
    const received = a.received!;
    const skus = [...new Set([...a.lines, ...received.lines].map((l) => l.sku))].sort();
    const differences = skus.map((sku) => ({ sku, expected: sum(a.lines, sku), received: sum(received.lines, sku) }))
      .filter((d) => d.expected === null || d.received === null || d.expected !== d.received);
    return differences.length ? [{ asnId: a.asnId, ref: a.ref, differences }] : [];
  }).sort((a, b) => a.ref.localeCompare(b.ref) || a.asnId.localeCompare(b.asnId));
}
