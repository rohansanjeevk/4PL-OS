// Learning from overrides (#246): acceptance per kind of move from what people decided, with ranges and
// reasons; a kind people keep turning down is held to a higher bar; too few decisions change nothing.
import { ok, done } from './_ok';
import { acceptance, decidedMoves, stillPropose, MIN_DECIDED, PAYBACK } from '../../src/kernel/overrides';

let n = 0;
const plan = (kinds: string[], approvedIdx: number[], opts: { auto?: boolean; rejected?: boolean } = {}) => {
  const id = 'P' + n++;
  const actions = kinds.map((kind, i) => ({ id: `${id}-${i}`, kind }));
  return { id, actions, decided: { at: n, by: 'ana', approved: approvedIdx.map((i) => `${id}-${i}`), auto: !!opts.auto, rejected: opts.rejected } } as any;
};
const plans = [
  ...Array.from({ length: 10 }, () => plan(['EXPRESS_ROAD', 'PRIORITY_CUSTOMS'], [1])), // express always turned down, customs approved
  plan(['EXPRESS_ROAD'], [0], { auto: true }), // the room acting alone does not count
  plan(['HOT_BOX', 'HOT_BOX'], [0]),
  plan(['PRIORITY_CUSTOMS'], [0], { rejected: true }), // a plan rejected whole turns its moves down
  { id: 'undecided', actions: [{ id: 'u', kind: 'HOT_BOX' }] } as any,
];
const events = [{ type: 'MOVE_DECLINED', planId: 'P0', moveId: 'P0-0', reason: 'Too expensive for what it saves' }] as any;
const moves = decidedMoves(plans, events);
ok('only plans a person decided count', moves.length === 10 * 2 + 2 + 1 && !moves.some((m) => m.planId === 'P10' || m.planId === 'undecided'));
ok('a plan rejected whole turns down every move', moves.find((m) => m.planId === 'P12')!.approved === false);
ok('a reason given is kept with its move', moves.find((m) => m.moveId === 'P0-0')!.reason === 'Too expensive for what it saves');
const acc = acceptance(moves);
const ex = acc.find((a) => a.kind === 'EXPRESS_ROAD')!, pc = acc.find((a) => a.kind === 'PRIORITY_CUSTOMS')!, hb = acc.find((a) => a.kind === 'HOT_BOX')!;
ok('acceptance per kind, with its range', ex.approved === 0 && ex.n === 10 && ex.hi < 0.5 && pc.approved === 10 && pc.n === 11 && pc.lo > 0.5);
ok('a kind people keep turning down is held to a higher bar', ex.held && !pc.held);
ok('too few decisions change nothing, even when all were turned down', !hb.held && hb.n === 2 && MIN_DECIDED === 8);
ok('the reasons show with the kind', ex.reasons.includes('Too expensive for what it saves'));
ok('a held kind is still proposed where it pays back twice its cost', stillPropose(acc, { kind: 'EXPRESS_ROAD', costInr: 1000, avoidedInr: PAYBACK * 1000 }) && !stillPropose(acc, { kind: 'EXPRESS_ROAD', costInr: 1000, avoidedInr: 1500 }));
ok('a kind not held is proposed as before', stillPropose(acc, { kind: 'PRIORITY_CUSTOMS', costInr: 1000, avoidedInr: 1100 }) && stillPropose(undefined, { kind: 'EXPRESS_ROAD', costInr: 1000, avoidedInr: 1100 }));
done();
