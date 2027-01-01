// The lesson and practice case for teaching an agent a routine (#1190): five trucks that went quiet in past weeks, three
// where a colleague asked the carrier and two closed without asking, and one that is quiet now.
//
// Simulated like every practice case: `source: 'sim'`, dated before the lesson begins, written in the sandbox only.
import type { KernelEvent } from '../types';
import { evtId, H } from '../ids';
import { excId } from '../rules';
import { SITUATIONS, type Lesson, type Situation, type SituationInput } from '../academy';
import { practiceShip } from './opscases';
import { did, openScreen, question } from './steps';

export function quietTrucks(s: SituationInput): Situation {
  const past = [0, 1, 2, 3, 4].flatMap((i) => {
    const left = s.now - (9 + 3 * i) * 24 * H;
    const ship = practiceShip(s, { profile: 'DOM_FTL_N', clientId: 'KES', anchor: { leg: 0, code: 'PICKED_UP', at: left }, doneUpTo: s.now - 2 * H, tag: `past${i}` });
    const exc = excId(ship.id, 'SILENT_LEG', ship.plan.legs[0].seq);
    const picked = ship.events.find((e) => e.type === 'MILESTONE')!.recordedAt;
    const ev = (h: number, body: object, key: string) => ({ id: evtId('sim', exc, key), aggregateId: exc, shipmentId: ship.id, occurredAt: picked + h * H, recordedAt: picked + h * H, source: 'sim', actor: 'sim', exceptionId: exc, ...body }) as unknown as KernelEvent;
    const asked = i < 3;
    return [...ship.events, ev(7, { type: 'EXC_ACK' }, 'ack'), ...(asked ? [ev(14, { type: 'PLAYBOOK_STEP', step: 0, done: true }, 'ask')] : []), ev(asked ? 26 : 22, { type: 'EXC_RESOLVE', reason: asked ? 'CARRIER_CONFIRMED_NEW_ETA' : 'NO_ACTION_NEEDED' }, 'done')];
  });
  const now = practiceShip(s, { profile: 'DOM_FTL_N', clientId: 'KES', anchor: { leg: 0, code: 'PICKED_UP', at: s.now - 20 * H }, doneUpTo: s.now - 19 * H, tag: 'now' });
  return { events: [...past, ...now.events], facts: { ref: now.ref, shipmentId: now.id, exceptionId: excId(now.id, 'SILENT_LEG', now.plan.legs[0].seq) } };
}
SITUATIONS['quiet-trucks'] = quietTrucks;

const ON_TAB = { route: 'ops' as const, click: ['Teach a routine'] };
export const TEACH_LESSON: Lesson = {
  id: 'ct-teach-routine',
  title: 'Teach an agent a routine',
  why: 'Much of your day is the same few steps again. A [[taught routine]] lets a desk in the ops room do them your way. It is made only from a fixed list of checks and actions, it is tested on past cases first, and it starts in [[shadow mode]]. We have set up five trucks that went quiet in past weeks, and one that is quiet now.',
  minutes: 6,
  situation: 'quiet-trucks',
  steps: [
    openScreen('ops'),
    question(
      'cannot',
      'You write “email the client without asking anyone”. What happens?',
      'Open the “Teach a routine” tab and read the line at the top.',
      'It is left out: that action is not on the list',
      ['It is done once an admin raises the limit', 'Claude writes code for it', 'It is done, and you are told afterwards'],
      { show: { ...ON_TAB, target: 'Teach a routine' } },
    ),
    {
      id: 'teach',
      do: 'Teach a routine for trucks that go quiet: draft a chase to the carrier. Test it, then start it.',
      hint: 'On “Teach a routine” press “Build it by hand”. Give it a name, choose “Road leg has gone silent”, set the action to “Draft a chase to the carrier”, press “Test on past cases” and then “Start in shadow mode”.',
      show: { ...ON_TAB, target: 'Teach a routine' },
      check: (c) => did(c, 'ROUTINE_TAUGHT', (e) => (e.routine as { on: string[] }).on.includes('SILENT_LEG') && (e.routine as { steps: { action: { kind: string } }[] }).steps.some((x) => x.action.kind === 'chase')),
      done: 'It is on, in shadow mode. The test showed where people did something else: they closed some of these without asking anyone.',
    },
    question(
      'few',
      'The test rests on a handful of cases, and people did the same in most of them. What does that tell you?',
      'Read the line under the figures of the test.',
      'Too little to judge by: let it run in shadow mode for longer',
      ['It is ready to act alone', 'The people who differed were wrong', 'Nothing can go wrong'],
      { show: { ...ON_TAB, target: 'Teach a routine' } },
    ),
  ],
  wrap: 'Say what you do, see it on past cases, and let it prove itself unseen. If your own handling shows a pattern, a routine may be offered from it: only a suggestion, and nothing runs until you teach, test and switch it on. If you change its steps, it is a new routine and starts in shadow mode again.',
};
