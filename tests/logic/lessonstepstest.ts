// The shared Academy lesson-step helpers for the money, clients, analytics and admin tracks: only the
// learner's own events pass a step, screen steps name and check their route, and questions keep the
// right answer among a fixed set of choices.
import { ok, done } from './_ok';
import { did, done as doneEvents, openScreen, question } from '../../src/kernel/lessons/steps';
import type { LessonCtx } from '../../src/kernel/academy';
import type { KernelEvent } from '../../src/kernel/types';

const ctx = (over: Partial<LessonCtx> = {}): LessonCtx => ({
  me: 'u1', facts: {}, startedAt: 0, since: [], ui: { route: 'home', selected: null }, ...over,
});
const ev = (type: string, actor: string, extra: Record<string, unknown> = {}) =>
  ({ type, actor, ...extra }) as unknown as KernelEvent;
const since = [
  ev('INVOICE_APPROVED', 'u2', { invoiceId: 'i1' }),
  ev('NOTE_ADDED', 'u1'),
  ev('INVOICE_APPROVED', 'u1', { invoiceId: 'i2' }),
  ev('INVOICE_APPROVED', 'u1', { invoiceId: 'i3' }),
];

ok('did counts only the learner’s own event of the type',
  did(ctx({ since }), 'INVOICE_APPROVED') && !did(ctx({ since }), 'INVOICE_SENT'));
ok('did applies its extra predicate', did(ctx({ since }), 'INVOICE_APPROVED', (e) => e.invoiceId === 'i3') &&
  !did(ctx({ since }), 'INVOICE_APPROVED', (e) => e.invoiceId === 'i1'));
ok('done returns every matching learner event oldest first',
  JSON.stringify(doneEvents(ctx({ since }), 'INVOICE_APPROVED').map((e) => e.invoiceId)) === '["i2","i3"]');
ok('done applies its extra predicate and can return none',
  doneEvents(ctx({ since }), 'INVOICE_APPROVED', (e) => e.invoiceId === 'i2').length === 1 &&
  doneEvents(ctx({ since }), 'INVOICE_APPROVED', (e) => e.invoiceId === 'i1').length === 0);

const screen = openScreen('analytics', 'There you are.');
ok('openScreen names its route and label', screen.id === 'open-analytics' && screen.do === 'Open the Analytics screen.' &&
  String(screen.hint).includes('“Analytics”') && screen.done === 'There you are.');
ok('openScreen rings the matching nav button',
  screen.show?.target === 'sel:nav[aria-label="Apps"] button[title^="Analytics"]');
ok('openScreen passes only on its own route',
  !!screen.check?.(ctx({ ui: { route: 'analytics', selected: null } })) && !screen.check?.(ctx()));
ok('openScreen omits an absent done line', !('done' in openScreen('audit')) && openScreen('audit').do === 'Open the Audit screen.');

const q = question('q1', 'Which is right?', 'Read the screen.', 'the right one', ['wrong a', 'wrong b'], { done: 'Well done.' });
const choices = q.ask!.choices({});
ok('question keeps every choice exactly once', [...choices].sort().join('|') === 'the right one|wrong a|wrong b');
ok('question answer is the first choice given, wherever it is shown', q.ask!.answer({}) === 'the right one' && choices.includes('the right one'));
ok('question order is fixed between calls', JSON.stringify(q.ask!.choices({})) === JSON.stringify(choices));
ok('question carries its wording, hint and extras', q.id === 'q1' && q.do === 'Which is right?' && q.hint === 'Read the screen.' && q.done === 'Well done.');

done();
