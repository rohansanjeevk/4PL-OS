// Prints the full outside-agent score (#1490): 240 signed deals a seed, the
// old countering beside the new on the same drawn counterparts. Seed 1468 is
// the tuning seed; 1490–1492 were not used to tune. Simulated throughout.
//   pnpm check outsideagentscore
import { scoreDeals } from '@/kernel/outsideagent';

for (const seed of [1468, 1490, 1491, 1492]) {
  for (const strategy of ['old', 'new'] as const) {
    const s = await scoreDeals(seed, 240, strategy);
    console.log(
      `seed ${seed} ${strategy}: closed ${s.closed}/${s.deals} (${(100 * s.closed / s.deals).toFixed(1)}%, range ${(100 * s.closedRate[0]).toFixed(0)}–${(100 * s.closedRate[1]).toFixed(0)}), ` +
      `of possible ${s.closedOfPossible}/${s.possible} (${s.possible ? (100 * s.closedOfPossible / s.possible).toFixed(1) : '—'}%, range ${(100 * s.closedOfPossibleRate[0]).toFixed(0)}–${(100 * s.closedOfPossibleRate[1]).toFixed(0)}), ` +
      `median price ${s.priceVsQuote?.toFixed(3)}x (range ${s.priceRange?.[0].toFixed(2)}–${s.priceRange?.[1].toFixed(2)}), avg price ${s.avgPriceVsQuote?.toFixed(3)}x, ` +
      `median steps ${s.medianSteps} (range ${s.stepsRange?.[0]}–${s.stepsRange?.[1]}), mandates kept ${s.mandatesKept}/${s.mandatesChecked}, ` +
      `forged refused ${s.forgedRefused}/${s.forgedSeen}, honest missed ${s.honestRefused}/${s.honestSeen}, messages checked ${s.messagesChecked}`,
    );
  }
}
