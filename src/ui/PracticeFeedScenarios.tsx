import { useState } from 'react';
import { practiceFeedScenario, PRACTICE_FEED_SCENARIOS, type PracticeFeedScenario } from '@/kernel/practicefeedscenarios';
import { STATE_WORD } from '@/kernel/feedhealth';
import { useKernel } from '@/kernel/kernel';

export function PracticeFeedScenarios() {
  const k = useKernel();
  const [scenario, setScenario] = useState<PracticeFeedScenario>('usual');
  const result = practiceFeedScenario(scenario, k.now, k.workspace, k.canSimulate);
  if (!result) return null;
  const selected = PRACTICE_FEED_SCENARIOS.find((s) => s.id === scenario)!;
  return <section className="mt-4 rounded-control border border-line p-3" aria-label="Try feed health scenarios" data-testid="practice-feed-scenarios">
    <h3 className="font-semibold">Try feed health with made-up examples</h3>
    <p className="mt-1 text-small text-muted">Simulated practice only. Choose an example to see how the same feed-health rules respond. No feed is connected or changed, and nothing is recorded.</p>
    <label className="mt-2 block text-small" htmlFor="practice-feed-scenario">Example</label>
    <select id="practice-feed-scenario" className="mt-1 rounded-control border border-line bg-bg p-2" value={scenario} onChange={(e) => setScenario(e.target.value as PracticeFeedScenario)}>
      {PRACTICE_FEED_SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
    </select>
    <div className="mt-2" aria-live="polite" data-testid="practice-feed-scenario-result">
      <p className="text-small text-muted">{selected.description}</p>
      <p className="font-semibold">{STATE_WORD[result.state]} · simulated</p>
      <p className="text-small">{result.text}</p>
      {result.issue && <p className="text-small">Possible next step: {result.issue.todo}</p>}
      {result.state === 'learning' && <p className="text-small">Wait for more arrivals before judging what is usual.</p>}
      {result.state === 'unknown' && <p className="text-small">Arrange for arrivals to be logged before judging whether the feed is late.</p>}
    </div>
  </section>;
}
