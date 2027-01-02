// The oversize processes-hub card and Academy lesson (#2321 slice 3): the card names its issue, route,
// tab and track, says a flag grants no permit and approves no route, and the lesson is in the Road
// operations track with sound steps.
import { ok, done } from './_ok';
import { oversizeCard, CARD_TAB } from '../../src/kernel/processhub';
import { APP_TABS } from '../../src/kernel/paths';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { OVERSIZE_LESSON } from '../../src/kernel/lessons/oversize';

const card = oversizeCard('2 waiting road orders flagged oversize on the Orders screen (simulated) · 5 not checked, because a package size is a guess', true);
ok('the hub card names its issue, route, click and Academy track', card.issue === 2321 && card.route === 'orders' && card.click?.[0] === 'Orders' && card.academyTrack === 'road' && card.stages.length >= 4);
ok('the card opens a tab of the Orders app', !!APP_TABS.orders?.includes(CARD_TAB[card.id] ?? ''), String(CARD_TAB[card.id]));
ok('the card says no permit, no route, never a booking', /grants no permit and approves no route/.test(card.framework) && /never a booking/.test(card.framework));
ok('the card says guessed sizes are not checked, collapsed when most are', /not checked/.test(card.what) && /collapsed by default when most/.test(card.what));
ok('health and attention pass through', card.health.includes('simulated') && card.attention);

const road = TRACKS.find((t) => t.id === 'road');
ok('the lesson is in the Road operations track', !!road?.lessons.some((l) => l.id === OVERSIZE_LESSON.id));
ok('every track is still sound with the lesson added', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('the lesson teaches suggestion, known sizes and unchecked', /never a booking/.test(OVERSIZE_LESSON.why) && OVERSIZE_LESSON.steps.length >= 4);
done();
