import { useState } from 'react';
import { practiceMilestoneOrder, PRACTICE_MILESTONE_ORDER_DEFINITION } from '@/kernel/metrics';
import { useKernel } from '@/kernel/kernel';
import { MILESTONE_LABEL } from '@/kernel/ref';
import type { ShipmentState } from '@/kernel/types';
import { Btn } from './bits';

const example = { plan: { sim: { seed: 1, profile: 'practice' } }, events: [], legs: [{ seq: 1, milestones: [
  { code: 'PICKED_UP', locationId: 'SAMPLE-A', plannedAt: Date.UTC(2026, 11, 16, 6), act: Date.UTC(2026, 11, 16, 8) },
  { code: 'DELIVERED', locationId: 'SAMPLE-B', plannedAt: Date.UTC(2026, 11, 16, 12), act: Date.UTC(2026, 11, 16, 7) },
] }] } as unknown as ShipmentState;
const label = (at: number) => new Date(at).toISOString().replace('.000Z', ' UTC').replace('T', ' ');

export function PracticeMilestoneReview({ shipment, currentView }: { shipment: ShipmentState; currentView: boolean }) {
  const k = useKernel();
  const [showExample, setShowExample] = useState(false);
  const review = k.canSimulate ? practiceMilestoneOrder(shipment, k.workspace, currentView) : null;
  const exampleReview = showExample ? practiceMilestoneOrder(example, 'sandbox', true) : null;
  if (!review) return null;
  return <section className="mt-2 border-t border-line2 pt-2 text-small" data-testid="practice-milestone-review" aria-label="Simulated milestone timing review" title={PRACTICE_MILESTONE_ORDER_DEFINITION}>
    <p className="font-medium">Reported timing review (simulated)</p>
    {review.pairs.length ? <div><p>Possible timing mismatch; review the reported times.</p><ul>{review.pairs.slice(0, 10).map((pair, i) => <li key={`${pair.legSeq}-${i}`}>Leg {pair.legSeq}: {MILESTONE_LABEL[pair.earlier.code]} at {label(pair.earlier.actualAt)} appears after {MILESTONE_LABEL[pair.later.code]} at {label(pair.later.actualAt)}.</li>)}</ul>{review.pairs.length > 10 && <p>More possible mismatches are not shown.</p>}</div>
      : <p>{review.comparable ? 'No reversal found among comparable reported times. Missing or invalid reports are not checked.' : 'Not enough comparable reported times to review.'}</p>}
    <Btn kind="line" onClick={() => setShowExample((value) => !value)}>{showExample ? 'Hide made-up timing example' : 'See a made-up timing example'}</Btn>
    {exampleReview && <div data-testid="practice-milestone-example"><p>Made-up example, not this shipment:</p>{exampleReview.pairs.map((pair, i) => <p key={i}>{MILESTONE_LABEL[pair.earlier.code]} at {label(pair.earlier.actualAt)} appears after {MILESTONE_LABEL[pair.later.code]} at {label(pair.later.actualAt)}. Review the reported times.</p>)}</div>}
  </section>;
}
