import { useMemo } from 'react';
import { practicePickContention, PRACTICE_PICK_CONTENTION_DEFINITION } from '@/kernel/metrics';
import { practicePickUnknown, practicePickUnknownExample } from '@/kernel/practicepickunknown';
import { useKernel } from '@/kernel/kernel';
import type { WmsState } from '@/kernel/wms';

export function PracticePickContention({ state }: { state: WmsState }) {
  const k = useKernel();
  const rows = useMemo(() => practicePickContention(state, k.workspace, k.teamKind, k.canSimulate), [state, k.workspace, k.teamKind, k.canSimulate]);
  const unknown = useMemo(() => practicePickUnknown(state, k.workspace, k.teamKind, k.canSimulate), [state, k.workspace, k.teamKind, k.canSimulate]);
  const example = useMemo(() => practicePickUnknownExample(k.workspace, k.teamKind, k.canSimulate), [k.workspace, k.teamKind, k.canSimulate]);
  if (!rows || !unknown || !example) return null;
  return <>
    {rows.length > 0 && <section className="mt-2 rounded-control bg-amberbg px-3 py-2 text-small" data-testid="practice-pick-contention" aria-label="Simulated shared-stock warning" title={PRACTICE_PICK_CONTENTION_DEFINITION}>
      <p className="font-semibold">Practice pick lists share stock (simulated)</p>
      <p>The combined remaining need exceeds the stored pallets below. Stock is not reserved; no pick order is chosen.</p>
      <ul>{rows.map((r) => <li key={JSON.stringify([r.customerId, r.sku])}>{state.customers.get(r.customerId)?.name ?? r.customerId} · {r.sku}: {r.remainingPallets} pallets still needed across practice lists; {r.storedPallets} stored. <span>Practice orders (alphabetical, not priority): {r.orders.map((o, i) => <span key={o.pickId}>{i > 0 ? '; ' : ''}{o.orderRef || 'Reference unavailable'} (list {o.pickId})</span>)}.</span></li>)}</ul>
    </section>}
    {unknown.length > 0 && <section className="mt-2 rounded-control bg-amberbg px-3 py-2 text-small" data-testid="practice-pick-unknown" aria-label="Unknown practice pallet needs">
      <p className="font-semibold">Practice pallet needs not compared (simulated)</p>
      <p>A pallet requirement is unknown; this does not establish a shortage or availability. Nothing is reserved.</p>
      <ul>{unknown.map((r) => <li key={JSON.stringify([r.customerId, r.pickId, r.sku])}>{state.customers.get(r.customerId)?.name ?? r.customerId} · {r.orderRef || 'Reference unavailable'} (list {r.pickId}) · {r.sku}: pallet need unknown.</li>)}</ul>
    </section>}
    <details className="mt-2 text-small text-muted" data-testid="practice-pick-unknown-example">
      <summary className="cursor-pointer">See a made-up unknown pallet-need example</summary>
      <p>This example is simulated, not a recorded order. No stock is reserved or changed.</p>
      {example.map((r) => <p key={JSON.stringify([r.pickId, r.sku])}>{r.orderRef} · {r.sku}: pallet need unknown, so it is not compared. This is not a shortage or an availability claim.</p>)}
    </details>
  </>;
}
