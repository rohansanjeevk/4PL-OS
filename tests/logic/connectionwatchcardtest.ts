// The connection watch processes-hub card and Academy lesson (#2343 slice 3): the card names its
// issue, Shipments route and track, says advice only and the 12-hour line is an assumption, and
// the lesson is in the Control tower track with sound steps.
import { ok, done } from './_ok';
import { connectionWatchCard, CARD_TAB } from '../../src/kernel/processhub';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { CONNECTION_WATCH_LESSON } from '../../src/kernel/lessons/connectionwatch';

const card = connectionWatchCard('2 hand-overs missed as planned on the Shipments screen (simulated) · 3 tight under the assumed 12-hour line · 9 with room to spare', true);
ok('the hub card names its issue, route, click and Academy track', card.issue === 2343 && card.route === 'shipments' && card.click?.[0] === 'Connection watch' && card.academyTrack === 'tower' && card.stages.length >= 4);
// Shipments has no tabs, so the card opens it by route alone and keeps no CARD_TAB entry
ok('the card keeps no tab for its tabless screen', CARD_TAB[card.id] === undefined);
ok('the card says advice only, nothing rebooked or contacted', /Advice only for a person/.test(card.framework) && /nothing is rebooked, tendered, booked or contacted/.test(card.framework));
ok('the card labels times and calls the 12-hour line an assumption', /labelled actual, estimate or plan/.test(card.framework) && /stated assumption, not a carrier’s minimum connect time/.test(card.framework));
ok('the card leaves different-place hand-overs unjudged', /counted apart and never judged/.test(card.what));
ok('health and attention pass through', card.health.includes('simulated') && card.attention);

const tower = TRACKS.find((t) => t.id === 'tower');
ok('the lesson is in the Control tower track', !!tower?.lessons.some((l) => l.id === CONNECTION_WATCH_LESSON.id));
ok('every track is still sound with the lesson added', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('the lesson teaches advice only and the assumed tight line', /nothing is rebooked or contacted/.test(CONNECTION_WATCH_LESSON.why) && CONNECTION_WATCH_LESSON.steps.length >= 4);
done();
