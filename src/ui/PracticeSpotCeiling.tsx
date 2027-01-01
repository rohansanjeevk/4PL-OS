import { useKernel } from '@/kernel/kernel';
import { practiceSpotCeiling, PRACTICE_SPOT_CEILING_DEFINITION } from '@/kernel/metrics';
import type { SpotOfferState } from '@/kernel/spot';
import type { LoadState } from '@/kernel/orders';
import { viewNow } from '@/kernel/timemachine';

export function PracticeSpotCeiling({ offer, load }: { offer: SpotOfferState; load: Pick<LoadState, 'id' | 'simulated'> }) {
  const k = useKernel();
  const value = practiceSpotCeiling(offer, load, viewNow(), k.workspace === 'sandbox' && k.canSimulate, k.teamKind, k.can('SPOT_BID'));
  if (!value) return null;
  return <p className="mt-1 text-[12px] text-muted" data-testid="spot-practice-ceiling" title={PRACTICE_SPOT_CEILING_DEFINITION.definition}>
    Simulated sample bids: {value.atOrBelow === null ? 'no valid recorded ceiling to compare' : value.count === 0 ? 'no current sample bids to compare' : `${value.atOrBelow} of ${value.count} at or below the recorded ceiling`}. This does not establish award eligibility or a live market rate.
  </p>;
}
