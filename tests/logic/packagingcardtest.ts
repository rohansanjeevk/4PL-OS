// The returnable packaging processes-hub card and Academy lesson (#2347 slice 3): the card names
// its issue, Stock by site route and track, says advice only and recorded movements alone, and
// the lesson is in the Road operations track with sound steps.
import { ok, done } from './_ok';
import { packagingCard, CARD_TAB } from '../../src/kernel/processhub';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { PACKAGING_LESSON } from '../../src/kernel/lessons/packaging';

const card = packagingCard('120 returnable units still out with 4 holders below Stock by site (simulated) · 3 unmatched returns counted apart', true);
ok('the hub card names its issue, route, click and Academy track', card.issue === 2347 && card.route === 'orders' && card.click?.[0] === 'Stock by site' && card.academyTrack === 'road' && card.stages.length >= 4);
ok('the card opens the stock tab of Orders', CARD_TAB[card.id] === 'stock');
ok('the card says advice only, nothing charged or contacted', /Advice only for a person/.test(card.framework) && /nothing is charged, invoiced or contacted/.test(card.framework));
ok('the card rests on recorded movements alone', /recorded movements alone, never inferred from pieces counted/.test(card.framework));
ok('the card counts unmatched apart and leaves unrecorded holders unchecked', /counted apart as unmatched, never netted into a negative balance/.test(card.what) && /not checked, not zero held/.test(card.what));
ok('health and attention pass through', card.health.includes('simulated') && card.attention);

const road = TRACKS.find((t) => t.id === 'road');
ok('the lesson is in the Road operations track', !!road?.lessons.some((l) => l.id === PACKAGING_LESSON.id));
ok('every track is still sound with the lesson added', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('the lesson teaches advice only and recorded movements', /nothing is charged, invoiced or contacted/.test(PACKAGING_LESSON.why) && PACKAGING_LESSON.steps.length >= 4);
done();
