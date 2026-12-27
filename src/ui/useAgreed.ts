import { useMemo } from 'react';
import type { AgreedCtx } from '@/kernel/agreed';
import { useKernel } from '@/kernel/kernel';

/** What loads are priced on: the rate cards in the sandbox; Live ranks as before (#1499). */
export function useAgreed(): AgreedCtx | null {
  const k = useKernel();
  return useMemo(() => (k.workspace === 'sandbox' ? { rateCards: k.rateCards, evidence: { diesel: k.diesel, sandbox: true }, now: Date.now() } : null), [k.workspace, k.rateCards, k.diesel]);
}
