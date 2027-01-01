// The Academy lesson on the Evolution screen (#1041): listed and sound, needs no practice case, its first step passes
// only on that screen, and each question only on its right answer.
import { ok, done } from './_ok';
import { planLessonStart, stepPasses, type LessonCtx } from '../../src/kernel/academy';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { EVOLUTION_TRACK } from '../../src/kernel/lessons/evolution';

const lesson = EVOLUTION_TRACK.lessons[0];
const at = (route: string): LessonCtx => ({ me: 'u1', facts: {}, startedAt: 0, since: [], ui: { route, selected: null } });

ok('the track is listed', TRACKS.includes(EVOLUTION_TRACK));
ok('every track is sound with it', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));

const s = { learner: 'u1', lessonId: lesson.id, attempt: 1, now: Date.UTC(2026, 11, 22) };
const started = planLessonStart(lesson, EVOLUTION_TRACK.id, { ...s, canSimulate: true });
ok('starting it writes only the start: no practice case or world', started.ok && started.events.length === 1);
ok('it is refused outside the sandbox', !planLessonStart(lesson, EVOLUTION_TRACK.id, { ...s, canSimulate: false }).ok);

const [open, ...questions] = lesson.steps;
ok('the first step waits for the Evolution screen', !stepPasses(open, at('tower')) && stepPasses(open, at('evolution')));
ok('every other step is a question', questions.length > 0 && questions.every((q) => !!q.ask));
for (const q of questions) {
  const choices = q.ask!.choices({});
  ok(`${q.id}: being on the screen is not enough`, !stepPasses(q, at('evolution')));
  ok(`${q.id}: only the right answer passes`, new Set(choices).size === choices.length && choices.filter((c) => stepPasses(q, at('evolution'), c)).join() === q.ask!.answer({}));
}
done();
