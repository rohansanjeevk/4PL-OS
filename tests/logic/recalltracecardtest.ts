// The recall trace processes-hub card and Academy lesson (#2339 slice 3): the card names its
// issue, Tower route and track, says read-only and never a recall, and the lesson is in the
// Control tower track with sound steps.
import { ok, done } from './_ok';
import { recallTraceCard, CARD_TAB } from '../../src/kernel/processhub';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { RECALL_TRACE_LESSON } from '../../src/kernel/lessons/recalltrace';

const card = recallTraceCard('3 recorded SKU lots can be traced on the Tower under Stock at risk (simulated) · 120 units on recorded-lot lines', false);
ok('the hub card names its issue, route, click and Academy track', card.issue === 2339 && card.route === 'tower' && card.click?.[0] === 'Stock at risk' && card.academyTrack === 'tower' && card.stages.length >= 4);
// the Tower has no tabs, so the card opens it by route alone and keeps no CARD_TAB entry
ok('the card keeps no tab for its tabless screen', CARD_TAB[card.id] === undefined);
ok('the card says read-only, never a recall, nothing held or contacted', /read-only trace for a person, never a recall/.test(card.framework) && /nothing is held, recalled or contacted/.test(card.framework));
ok('the card says a lot is never guessed and unknown cannot be ruled out', /never guessed from dates or SKUs/.test(card.framework) && /cannot rule out/.test(card.framework) && /unknown is not cleared/.test(card.framework));
ok('the card says the export is internal only', /export is internal only, never a client document/.test(card.framework));
ok('health and attention pass through', card.health.includes('simulated') && !card.attention);

const tower = TRACKS.find((t) => t.id === 'tower');
ok('the lesson is in the Control tower track', !!tower?.lessons.some((l) => l.id === RECALL_TRACE_LESSON.id));
ok('every track is still sound with the lesson added', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('the lesson teaches read-only, never guessed and cannot rule out', /nothing is held, recalled or contacted/.test(RECALL_TRACE_LESSON.why) && RECALL_TRACE_LESSON.steps.length >= 4);
done();
