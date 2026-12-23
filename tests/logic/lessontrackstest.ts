// The long-horizon, CAPA and IBP-cycle lesson tracks, directly: each step passes only on the
// learner's own matching event (simulated where the lesson says practice), and each question
// keeps the answer that keeps estimates, measured figures and sign-off apart.
import { ok, done } from './_ok';
import { LONG_HORIZON_TRACK } from '../../src/kernel/lessons/longhorizon';
import { CAPA_TRACK } from '../../src/kernel/lessons/capa';
import { IBP_CYCLE_TRACK } from '../../src/kernel/lessons/ibpcycle';
import { txt, type LessonCtx } from '../../src/kernel/academy';
import type { KernelEvent } from '../../src/kernel/types';

const ctx = (over: Partial<LessonCtx> = {}): LessonCtx => ({
  me: 'u1', facts: {}, startedAt: 0, since: [], ui: { route: 'analytics', selected: null }, ...over,
});
const ev = (type: string, over: Record<string, unknown> = {}, actor = 'u1') =>
  ({ type, actor, ...over }) as unknown as KernelEvent;
const step = (track: typeof CAPA_TRACK, id: string) => track.lessons[0].steps.find((s) => s.id === id)!;

ok('the three tracks each open with a lesson of five steps', [LONG_HORIZON_TRACK, CAPA_TRACK, IBP_CYCLE_TRACK]
  .every((t) => t.lessons.length >= 1 && t.lessons[0].steps.length === 5));
ok('the monthly cycle track then teaches the Planning desk (#1187)', IBP_CYCLE_TRACK.lessons[1]?.id === 'planning-desk');
ok('track and lesson ids are the published ones',
  LONG_HORIZON_TRACK.id === 'ibp-long-horizon' && LONG_HORIZON_TRACK.lessons[0].id === 'an-long-horizon' &&
  CAPA_TRACK.id === 'quality-capa' && CAPA_TRACK.lessons[0].id === 'quality-capa-basics' &&
  IBP_CYCLE_TRACK.id === 'ibp-cycle' && IBP_CYCLE_TRACK.lessons[0].id === 'ibp-monthly-cycle');
ok('every track opens on the analytics screen',
  [LONG_HORIZON_TRACK, CAPA_TRACK, IBP_CYCLE_TRACK].every((t) => !!t.lessons[0].steps[0].check?.(ctx())) &&
  [LONG_HORIZON_TRACK, CAPA_TRACK, IBP_CYCLE_TRACK].every((t) =>
    !t.lessons[0].steps[0].check?.(ctx({ ui: { route: 'ops', selected: null } }))));

// Long horizon: an investment must be recorded, a version saved; weighted pipeline stays an estimate.
ok('long horizon passes on the learner’s recorded investment',
  !!step(LONG_HORIZON_TRACK, 'invest').check?.(ctx({ since: [ev('LONG_INVESTMENT_SET', { investment: { name: 'Depot' } })] })));
ok('long horizon refuses an empty investment and other people’s',
  !step(LONG_HORIZON_TRACK, 'invest').check?.(ctx({ since: [ev('LONG_INVESTMENT_SET', { investment: null })] })) &&
  !step(LONG_HORIZON_TRACK, 'invest').check?.(ctx({ since: [ev('LONG_INVESTMENT_SET', { investment: {} }, 'u2')] })));
ok('weighted pipeline answer keeps the range and the estimate label',
  step(LONG_HORIZON_TRACK, 'weighted').ask!.answer({}) === '25 shipments a month, with its range, as an estimate');
ok('long horizon version and sign-off stay with the named approver',
  !!step(LONG_HORIZON_TRACK, 'version').check?.(ctx({ since: [ev('LONG_PLAN_VERSION_SAVED')] })) &&
  step(LONG_HORIZON_TRACK, 'sign').ask!.answer({}) === 'The approver named on the version');

// CAPA: the practice case must be simulated; closing an action is not proof it worked.
ok('CAPA passes only on a simulated practice case',
  !!step(CAPA_TRACK, 'open-case').check?.(ctx({ since: [ev('CAPA_OPENED', { simulated: true })] })) &&
  !step(CAPA_TRACK, 'open-case').check?.(ctx({ since: [ev('CAPA_OPENED', { simulated: false })] })) &&
  !step(CAPA_TRACK, 'open-case').check?.(ctx({ since: [ev('CAPA_OPENED', { simulated: true }, 'u2')] })));
ok('CAPA action and review steps need their own events',
  !!step(CAPA_TRACK, 'close-action').check?.(ctx({ since: [ev('CAPA_ACTION_CLOSED')] })) &&
  !step(CAPA_TRACK, 'close-action').check?.(ctx({ since: [ev('CAPA_REVIEWED')] })) &&
  !!step(CAPA_TRACK, 'review').check?.(ctx({ since: [ev('CAPA_REVIEWED')] })));
ok('CAPA evidence answer demands comparable groups and named evidence',
  step(CAPA_TRACK, 'evidence').ask!.answer({}) ===
    'Comparable groups, the same scope and rule, and named evidence' &&
  txt(CAPA_TRACK.lessons[0].wrap, {}).includes('closing an action is not proof'));

// IBP cycle: simulated cycle, stages in order by name, named approver signs.
ok('IBP cycle passes only on a simulated practice cycle',
  !!step(IBP_CYCLE_TRACK, 'cycle').check?.(ctx({ since: [ev('IBP_CYCLE_OPENED', { simulated: true })] })) &&
  !step(IBP_CYCLE_TRACK, 'cycle').check?.(ctx({ since: [ev('IBP_CYCLE_OPENED', {})] })));
ok('IBP stage step passes only for data close',
  !!step(IBP_CYCLE_TRACK, 'stage').check?.(ctx({ since: [ev('IBP_STAGE_COMPLETED', { stage: 'data close' })] })) &&
  !step(IBP_CYCLE_TRACK, 'stage').check?.(ctx({ since: [ev('IBP_STAGE_COMPLETED', { stage: 'demand review' })] })));
ok('IBP scenario and sign-off answers keep ranges and the named approver',
  step(IBP_CYCLE_TRACK, 'assumptions').ask!.answer({}) ===
    'Its scope, source, assumptions and the range of each available estimate' &&
  step(IBP_CYCLE_TRACK, 'sign').ask!.answer({}) === 'The named approver');

done();
