// Finance desk steps-waiting queue filter (#2088): needs attention is a step needing judgement, or
// one where a credit is in hand to record, answer or match; needs judgement, credit coming back,
// asking the carrier and approve to pay partition the steps, by the same step each row states.
import { ok, done } from './_ok';
import { STEP_ORDER, filterFinanceSteps, type FinanceStep } from '../../src/kernel/financeaudit';

const rows = STEP_ORDER.map((step) => ({ id: step, step }));
const ids = (q: Parameters<typeof filterFinanceSteps>[1]) => filterFinanceSteps(rows, q).map((x) => x.id).join();

ok('all keeps every step in order', ids('all') === STEP_ORDER.join());
ok('needs attention is judgement, or a credit in hand', ids('attention') === 'escalate,settle,accept,counter');
ok('needs judgement is escalate only', ids('judgement') === 'escalate');
ok('credit coming back is follow, accept and settle', ids('credit') === 'settle,accept,follow');
ok('asking the carrier is dispute, question, counter and chase', ids('asking') === 'counter,dispute,question,chase');
ok('approve to pay is approve only', ids('approve') === 'approve');
ok('the four queues partition the steps',
  (['judgement', 'credit', 'asking', 'approve'] as const).reduce((n, q) => n + filterFinanceSteps(rows, q).length, 0) === rows.length);
ok('a plain approval never needs attention', !ids('attention').includes('approve'));
ok('asking afresh does not need attention, answering a refusal does',
  !ids('attention').includes('dispute') && ids('attention').includes('counter'));
ok('every step is in exactly one of the four queues',
  STEP_ORDER.every((step: FinanceStep) =>
    (['judgement', 'credit', 'asking', 'approve'] as const).filter((q) => filterFinanceSteps([{ id: step, step }], q).length === 1).length === 1));
ok('an empty list stays empty in every queue',
  (['attention', 'judgement', 'credit', 'asking', 'approve', 'all'] as const).every((q) => filterFinanceSteps([], q).length === 0));
done();
