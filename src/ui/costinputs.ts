// The should-cost inputs (#407) through their seam (kernel/sources.ts → sources.costInputs.load()),
// loaded on demand (#2123) so the first screen does not carry them. A screen that reads them waits
// (Suspense) until the feed arrives, then reads exactly as before.
import { useKernel } from '@/kernel/kernel';
import { sources } from '@/kernel/sources';
import type { CostInputFeed, CostInputState } from '@/kernel/shouldcost';

let feed: CostInputFeed | null = null;
let loading: Promise<void> | null = null;

/** Diesel prices, tolls and the estimate's inputs from the log, through the sources seam. */
export function useCostInputs(): CostInputState {
  const k = useKernel();
  if (!feed) {
    loading ??= sources.costInputs.load().then((f) => { feed = f; });
    throw loading;
  }
  return feed.read(k.events);
}
