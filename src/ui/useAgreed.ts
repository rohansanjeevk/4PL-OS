import { useMemo } from 'react';
import { bookedCarriers, type AgreedCtx } from '@/kernel/agreed';
import { useKernel } from '@/kernel/kernel';

/** What loads are priced on: the rate cards, in Live as in the sandbox
 *  (#1499, #1513). A load with no agreed rate shows no made-up price; a
 *  person types one. Sample cards never count as agreed, and the evidence
 *  says sandbox only where it is. */
export function useAgreed(): AgreedCtx {
  const k = useKernel();
  return useMemo(
    () => ({ rateCards: k.rateCards, evidence: { diesel: k.diesel, sandbox: k.workspace === 'sandbox' }, now: Date.now(), live: k.workspace === 'live', bookedCarriers: bookedCarriers(k.loads.values(), k.workspace === 'live') }),
    [k.workspace, k.rateCards, k.diesel, k.loads],
  );
}
