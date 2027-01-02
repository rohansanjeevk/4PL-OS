// The when-to-leave processes-hub card and Academy lesson (#2310 slice 3): the card names its issue, route,
// tab and track, says the advice is never a dispatch and every time is an estimate, and the lesson is in
// the Road track with sound steps.
import { ok, done } from './_ok';
import { departureCard, CARD_TAB } from '../../src/kernel/processhub';
import { APP_TABS } from '../../src/kernel/paths';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { DEPARTURE_LESSON } from '../../src/kernel/lessons/departure';

const card = departureCard('3 waiting orders advised on the Orders screen (simulated)', true);
ok('the hub card names its issue, route, click and Academy track', card.issue === 2310 && card.route === 'orders' && card.click?.[0] === 'Orders' && card.academyTrack === 'road' && card.stages.length >= 4);
ok('the card opens a tab of the Orders app', !!APP_TABS.orders?.includes(CARD_TAB[card.id] ?? ''), String(CARD_TAB[card.id]));
ok('the card says advice, never a plan or a dispatch', /never a plan or a dispatch/.test(card.framework));
ok('the card says the carrier has to confirm and times are estimates', /carrier has to confirm/.test(card.framework) && /Every time is an estimate/.test(card.framework));
ok('health and attention pass through', card.health.includes('simulated') && card.attention);

const road = TRACKS.find((t) => t.id === 'road');
ok('the lesson is in the Road operations track', !!road?.lessons.some((l) => l.id === DEPARTURE_LESSON.id));
ok('every track is still sound with the lesson added', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('the lesson teaches advice, estimate and leave-later', /never a dispatch/.test(DEPARTURE_LESSON.why) && DEPARTURE_LESSON.steps.length >= 4);
done();
