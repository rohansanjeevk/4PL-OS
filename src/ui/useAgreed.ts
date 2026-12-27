import { useMemo } from 'react';
import type { AgreedCtx } from '@/kernel/agreed';
import { useKernel } from '@/kernel/kernel';

/** What loads are priced on: the team's rate cards, and in the sandbox practice prices where nobody has one (#1499, #1513). */
export function useAgreed(): AgreedCtx {
  const k = useKernel();
  return useMemo(() => ({ rateCards: k.rateCards, evidence: { diesel: k.diesel, sandbox: k.workspace === 'sandbox' }, now: Date.now(), live: k.workspace === 'live' }), [k.workspace, k.rateCards, k.diesel]);
}
