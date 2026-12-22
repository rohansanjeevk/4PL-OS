// The Academy paths lesson, directly: its steps pass only when the learner is home and has saved a
// non-empty choice, and its question keeps the escape hatch (search / Everything) as the answer.
import { ok, done } from './_ok';
import { PATH_LESSON, PATHS_TRACK } from '../../src/kernel/lessons/paths';
import { txt, type LessonCtx } from '../../src/kernel/academy';
import type { KernelEvent } from '../../src/kernel/types';

const ctx = (over: Partial<LessonCtx> = {}): LessonCtx => ({
  me: 'u1', facts: {}, startedAt: 0, since: [], ui: { route: 'home', selected: null }, ...over,
});
const ev = (actor: string, paths: unknown) => ({ type: 'PATHS_CHOSEN', actor, paths }) as unknown as KernelEvent;
const [home, choose, reach] = PATH_LESSON.steps;

ok('the track holds exactly this lesson', PATHS_TRACK.id === 'paths' && PATHS_TRACK.lessons.length === 1 && PATHS_TRACK.lessons[0] === PATH_LESSON);
ok('the lesson is the short paths lesson', PATH_LESSON.id === 'fd-path' && PATH_LESSON.title === 'Choose your path' && PATH_LESSON.minutes === 3);
ok('home step passes only on the home route', !!home.check?.(ctx()) && !home.check?.(ctx({ ui: { route: 'ops', selected: null } })));
ok('choose step passes on the learner’s saved non-empty paths', !!choose.check?.(ctx({ since: [ev('u1', ['ops'])] })));
ok('choose step refuses empty, missing and other people’s choices',
  !choose.check?.(ctx({ since: [ev('u1', [])] })) && !choose.check?.(ctx({ since: [ev('u1', undefined)] })) &&
  !choose.check?.(ctx({ since: [ev('u2', ['ops'])] })) && !choose.check?.(ctx()));
ok('reach question answer is search or Everything', reach.ask!.answer({}) === 'Search for it with Ctrl K, or switch to Everything' &&
  reach.ask!.choices({}).includes(reach.ask!.answer({})));
ok('wrap says a path hides clutter, never screens', txt(PATH_LESSON.wrap, {}).includes('hides clutter, never screens') && txt(PATH_LESSON.wrap, {}).includes('Everything'));

done();
