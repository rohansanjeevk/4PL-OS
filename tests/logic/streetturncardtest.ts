// The street-turn processes-hub card and Academy lesson (#2314 slice 3): the card names its issue, route,
// tab and track, says a real street turn happens where the import is unloaded and the line must approve,
// and the lesson is in the Ocean and air track with sound steps.
import { ok, done } from './_ok';
import { streetTurnCard, CARD_TAB } from '../../src/kernel/processhub';
import { APP_TABS } from '../../src/kernel/paths';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { STREET_TURN_LESSON } from '../../src/kernel/lessons/streetturn';

const card = streetTurnCard('3 street-turn suggestions on the Orders screen (simulated)', true);
ok('the hub card names its issue, route, click and Academy track', card.issue === 2314 && card.route === 'orders' && card.click?.[0] === 'Orders' && card.academyTrack === 'ocean-air' && card.stages.length >= 4);
ok('the card opens a tab of the Orders app', !!APP_TABS.orders?.includes(CARD_TAB[card.id] ?? ''), String(CARD_TAB[card.id]));
ok('the card says where a real street turn happens and the line must approve', /where the import is unloaded/.test(card.framework) && /shipping line must approve/.test(card.framework));
ok('the card says a suggestion, never a booking, moves counted', /never a booking/.test(card.framework) && /counted, not measured/.test(card.framework));
ok('health and attention pass through', card.health.includes('simulated') && card.attention);

const oceanAir = TRACKS.find((t) => t.id === 'ocean-air');
ok('the lesson is in the Ocean and air track', !!oceanAir?.lessons.some((l) => l.id === STREET_TURN_LESSON.id));
ok('every track is still sound with the lesson added', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('the lesson teaches suggestion, approval and counted moves', /never a booking/.test(STREET_TURN_LESSON.why) && STREET_TURN_LESSON.steps.length >= 4);
done();
