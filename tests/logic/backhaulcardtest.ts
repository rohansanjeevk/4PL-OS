// The backhaul processes-hub card and Academy lesson (#2306 slice 3): the card names its issue, route,
// tab and track, says a match is a suggestion the carrier must confirm, and the lesson is in the Road
// track with sound steps.
import { ok, done } from './_ok';
import { backhaulCard, CARD_TAB } from '../../src/kernel/processhub';
import { APP_TABS } from '../../src/kernel/paths';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { BACKHAUL_LESSON } from '../../src/kernel/lessons/backhaul';

const card = backhaulCard('2 return-load suggestions on the Orders screen (simulated)', true);
ok('the hub card names its issue, route, click and Academy track', card.issue === 2306 && card.route === 'orders' && card.click?.[0] === 'Orders' && card.academyTrack === 'road' && card.stages.length >= 4);
ok('the card opens a tab of the Orders app', !!APP_TABS.orders?.includes(CARD_TAB[card.id] ?? ''), String(CARD_TAB[card.id]));
ok('the card says a match is a suggestion, never a booking or a tender', /suggestion for a person, never a booking or a tender/.test(card.framework));
ok('the card says the carrier has to confirm and empty km is an estimate', /carrier has to confirm/.test(card.framework) && /estimate from place distance/.test(card.framework));
ok('health and attention pass through', card.health.includes('simulated') && card.attention);

const road = TRACKS.find((t) => t.id === 'road');
ok('the lesson is in the Road operations track', !!road?.lessons.some((l) => l.id === BACKHAUL_LESSON.id));
ok('every track is still sound with the lesson added', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('the lesson teaches suggestion, estimate and not-a-promise', /never a booking/.test(BACKHAUL_LESSON.why) && BACKHAUL_LESSON.steps.length >= 4);
done();
