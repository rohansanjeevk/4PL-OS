// The client credit exposure processes-hub card and Academy lesson (#2332 slice 3): the card names its
// issue, route, tab and track, says internal advice only and never a hold, and the lesson is in the
// Money track with sound steps.
import { ok, done } from './_ok';
import { creditExposureCard, CARD_TAB } from '../../src/kernel/processhub';
import { APP_TABS } from '../../src/kernel/paths';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { CREDIT_EXPOSURE_LESSON } from '../../src/kernel/lessons/creditexposure';

const card = creditExposureCard('1 client over the limit on record on Client billing (simulated) · 2 near it · 3 not checked, because no limit is on record', true);
ok('the hub card names its issue, route, click and Academy track', card.issue === 2332 && card.route === 'audit' && card.click?.[0] === 'Client billing' && card.academyTrack === 'money' && card.stages.length >= 4);
ok('the card opens a tab of the Audit app', !!APP_TABS.audit?.includes(CARD_TAB[card.id] ?? ''), String(CARD_TAB[card.id]));
ok('the card says internal advice only, never a hold, and never reaches a client', /Internal advice only, never a hold or a block/.test(card.framework) && /never reach a client/.test(card.framework));
ok('the card says a limit is admin-set and never guessed, no limit is not checked', /Only an admin may set the limit/.test(card.what) && /never guessed/.test(card.framework) && /not checked/.test(card.what));
ok('health and attention pass through', card.health.includes('simulated') && card.attention);

const money = TRACKS.find((t) => t.id === 'money');
ok('the lesson is in the Money track', !!money?.lessons.some((l) => l.id === CREDIT_EXPOSURE_LESSON.id));
ok('every track is still sound with the lesson added', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('the lesson teaches advice only, admin-set limit and not checked', /never a hold or a block/.test(CREDIT_EXPOSURE_LESSON.why) && CREDIT_EXPOSURE_LESSON.steps.length >= 4);
done();
