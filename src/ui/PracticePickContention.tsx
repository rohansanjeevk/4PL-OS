import { useMemo } from 'react';
import { practicePickContention, PRACTICE_PICK_CONTENTION_DEFINITION } from '@/kernel/metrics';
import { useKernel } from '@/kernel/kernel';
import type { WmsState } from '@/kernel/wms';

export function PracticePickContention({ state }: { state: WmsState }) {
  const k = useKernel();
  const rows = useMemo(() => practicePickContention(state, k.workspace, k.teamKind, k.canSimulate), [state, k.workspace, k.teamKind, k.canSimulate]);
  if (!rows?.length) return null;
  return <section className="mt-2 rounded-control bg-amberbg px-3 py-2 text-small" data-testid="practice-pick-contention" aria-label="Simulated shared-stock warning" title={PRACTICE_PICK_CONTENTION_DEFINITION}>
    <p className="font-semibold">Practice pick lists share stock (simulated)</p>
    <p>The combined remaining need exceeds the stored pallets below. Stock is not reserved; no pick order is chosen.</p>
    <ul>{rows.map((r) => <li key={JSON.stringify([r.customerId, r.sku])}>{state.customers.get(r.customerId)?.name ?? r.customerId} · {r.sku}: {r.remainingPallets} pallets still needed across practice lists; {r.storedPallets} stored. <span>Practice orders (alphabetical, not priority): {r.orders.map((o, i) => <span key={o.pickId}>{i > 0 ? '; ' : ''}{o.orderRef || 'Reference unavailable'} (list {o.pickId})</span>)}.</span></li>)}</ul>
  </section>;
}
