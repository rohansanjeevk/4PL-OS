import { ok, done } from './_ok';
import { practiceFeedScenario, PRACTICE_FEED_SCENARIOS } from '../../src/kernel/practicefeedscenarios';

const now = Date.UTC(2027, 0, 2, 9);
const expected = { usual: 'fine', quiet: 'quiet', failing: 'failing', learning: 'learning', unlogged: 'unknown' } as const;
for (let day = 0; day < 7; day++) {
  for (const { id } of PRACTICE_FEED_SCENARIOS) {
    const h = practiceFeedScenario(id, now + day * 86_400_000, 'sandbox', true);
    ok(`${id} is judged correctly on weekday ${day}`, h?.state === expected[id] && h.source.simulated === true, h?.state);
  }
}
ok('practice is unavailable in live or when simulation is disabled', practiceFeedScenario('usual', now, 'live', true) === null && practiceFeedScenario('usual', now, 'sandbox', false) === null);
ok('an invalid clock or unknown scenario is refused', practiceFeedScenario('usual', NaN, 'sandbox', true) === null && practiceFeedScenario('missing' as never, now, 'sandbox', true) === null);
ok('a failing scenario includes an actionable explanation', !!practiceFeedScenario('failing', now, 'sandbox', true)?.issue?.todo);
ok('too little history and unlogged arrivals do not claim an issue', !practiceFeedScenario('learning', now, 'sandbox', true)?.issue && !practiceFeedScenario('unlogged', now, 'sandbox', true)?.issue);
done();
