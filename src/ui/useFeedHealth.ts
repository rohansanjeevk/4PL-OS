// Feed health for the screens that show it (#1205): the feeds screen, My work and the note on screens resting on a feed.
import { useMemo } from 'react';
import { useKernel } from '@/kernel/kernel';
import { feedSources } from '@/kernel/datafeeds';
import { feedAnswers, feedHealth } from '@/kernel/feedhealth';

const STEP = 5 * 60_000;
export function useFeedHealth() {
  const k = useKernel();
  const now = Math.ceil(k.now / STEP) * STEP; // judged every five minutes, not on every tick of the clock
  const sources = useMemo(() => feedSources(k.events), [k.events]);
  const answers = useMemo(() => feedAnswers(k.events), [k.events]);
  return useMemo(() => feedHealth(sources, now, { answers, shipments: k.shipments.values() }), [sources, answers, k.shipments, now]);
}
