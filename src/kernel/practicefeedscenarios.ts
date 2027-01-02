// Made-up, read-only histories for learning how feed health reaches a decision.
import type { FeedRun, FeedSource } from './datafeeds';
import { healthOf, type FeedHealth } from './feedhealth';
import type { Workspace } from './work';

export type PracticeFeedScenario = 'usual' | 'quiet' | 'failing' | 'learning' | 'unlogged';
export const PRACTICE_FEED_SCENARIOS: readonly { id: PracticeFeedScenario; label: string; description: string }[] = [
  { id: 'usual', label: 'Arriving as usual', description: 'A made-up feed keeps arriving on its usual rhythm.' },
  { id: 'quiet', label: 'Arrivals stop', description: 'The same sort of feed has stopped arriving for longer than usual.' },
  { id: 'failing', label: 'Two tries fail', description: 'The two latest attempts to read a made-up feed fail.' },
  { id: 'learning', label: 'Little history', description: 'Only a few arrivals are known, so a rhythm cannot yet be established.' },
  { id: 'unlogged', label: 'Arrivals not logged', description: 'The source does not record each arrival, so silence cannot be judged.' },
];

/** No event, network or team data is read or written. The production rule judges the invented history. */
export function practiceFeedScenario(id: PracticeFeedScenario, now: number, workspace: Workspace, canSimulate: boolean): FeedHealth | null {
  if (workspace !== 'sandbox' || !canSimulate || !Number.isFinite(now) || !PRACTICE_FEED_SCENARIOS.some((s) => s.id === id)) return null;
  const hour = 3_600_000;
  const day = 24 * hour;
  const last = now - (id === 'quiet' ? 4 * day : id === 'failing' ? 3 * hour : hour);
  const count = id === 'learning' ? 3 : 14;
  const run = (at: number): FeedRun => ({ at, by: 'practice', got: 10, taken: 10, already: 0, refused: 0, reasons: [] });
  const runs = Array.from({ length: count }, (_, i) => run(last - i * day));
  if (id === 'failing') {
    runs.unshift({ ...run(now - hour), got: 0, taken: 0, error: 'simulated timeout' }, { ...run(now - 2 * hour), got: 0, taken: 0, error: 'simulated timeout' });
  }
  const source: FeedSource = { id: 'example-feed', name: 'Made-up shipment feed', kind: 'tracking', holds: 'shipments', runs, logged: id !== 'unlogged', simulated: true };
  return healthOf(source, now);
}
