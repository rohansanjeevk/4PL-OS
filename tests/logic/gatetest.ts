// The promotion gate's statistics (#349): how sure the frozen harness is that a candidate module beats the live
// one, the margin it must clear, the checks on code before it runs; and two clocks every screen reads: the
// predicted time of each step and when an exception's SLA falls due. Pins current behaviour (rule 5: the gate's
// thresholds are not changed by tests).
import { ok, done } from './_ok';
import { BASE_MARGIN, f1Confidence, lift, pairedConfidence, passes, requiredMargin, validateCode, type Metrics } from '../../src/kernel/evolve';
import { predictedAt } from '../../src/kernel/projector';
import { isBreached, slaDue } from '../../src/kernel/rules';
import type { ExceptionState, MilestoneState, ShipmentState } from '../../src/kernel/types';

// ---------- paired confidence (ETA modules: lower error is better) ----------
const base = Array.from({ length: 50 }, (_, i) => 10 + (i % 7));
const better = base.map((x, i) => x - 2 - (i % 3) * 0.5);
const worse = base.map((x, i) => x + 2 + (i % 3) * 0.5);
ok('fewer than 3 paired items give no information (0.5)', pairedConfidence([1, 2], [0, 0], true) === 0.5);
ok('a candidate with lower errors throughout is judged better with more than 95% confidence', pairedConfidence(base, better, true) > 0.95, String(pairedConfidence(base, better, true)));
ok('a candidate with higher errors throughout is judged better with under 5% confidence', pairedConfidence(base, worse, true) < 0.05, String(pairedConfidence(base, worse, true)));
ok('identical results give 0.5, not a win', Math.abs(pairedConfidence(base, base, true) - 0.5) < 1e-9);
ok('when higher is better the direction flips', pairedConfidence(base, worse, false) > 0.95 && pairedConfidence(base, better, false) < 0.05);
const noisy = base.map((x, i) => x + (i % 2 ? 3 : -3.1));
const pn = pairedConfidence(base, noisy, true);
ok('a tiny average gain buried in noise is not called sure', pn > 0.05 && pn < 0.95, String(pn));
ok('only the shorter list is compared', pairedConfidence(base, better.slice(0, 20), true) > 0.95);

// ---------- F1 confidence (early-warning rules) ----------
const late = Array.from({ length: 60 }, (_, i) => i % 3 === 0);
const perfect = late.map((l) => (l ? 1 : null));
const none = late.map(() => null);
ok('fewer than 10 items give no information (0.5)', f1Confidence([1], [1], [true]) === 0.5);
ok('a rule that flags exactly the late shipments beats one that flags none', f1Confidence(none, perfect, late) > 0.95);
ok('a rule that flags none never beats one that flags the late shipments', f1Confidence(perfect, none, late) === 0);
ok('an identical rule never wins a resample (ties do not count)', f1Confidence(perfect, perfect, late) === 0);
ok('the bootstrap is seeded, so the same inputs give the same answer', f1Confidence(none, perfect, late) === f1Confidence(none, perfect, late));

// ---------- margin, pass rule, lift ----------
ok('at full trust the required margin is the base margin (3%)', requiredMargin(1) === BASE_MARGIN && BASE_MARGIN === 0.03);
ok('less trust in the harness raises the bar', requiredMargin(0.5) === 0.06 && requiredMargin(0.75) === 0.04);
const m = (o: Partial<Metrics>): Metrics => ({ score: 0, higherIsBetter: false, label: 'MAE (hours)', n: 1000, errors: 0, ms: 1, detail: {}, ...o });
ok('a candidate passes with lift at the margin and 95% confidence', passes(0.03, 0.03, 0.95, m({})));
ok('just under the margin fails', !passes(0.0299, 0.03, 0.99, m({})));
ok('just under 95% confidence fails', !passes(0.1, 0.03, 0.9499, m({})));
ok('runtime errors above 2% of items fail', passes(0.1, 0.03, 0.99, m({ errors: 20 })) && !passes(0.1, 0.03, 0.99, m({ errors: 21 })));
ok('one runtime error is tolerated on a small set', passes(0.1, 0.03, 0.99, m({ n: 10, errors: 1 })) && !passes(0.1, 0.03, 0.99, m({ n: 10, errors: 2 })));
ok('lift on an error (lower is better) is the share of error removed', Math.abs(lift(m({ score: 9 }), m({ score: 10 })) - 0.1) < 1e-9);
ok('lift on F1 (higher is better) is the share gained', Math.abs(lift(m({ score: 0.66, higherIsBetter: true }), m({ score: 0.6, higherIsBetter: true })) - 0.1) < 1e-9);
ok('a worse candidate has negative lift', lift(m({ score: 11 }), m({ score: 10 })) < 0);
ok('lift against a zero baseline stays finite', Number.isFinite(lift(m({ score: 1 }), m({ score: 0 }))));

// ---------- checks on model-written code before it runs ----------
ok('no code is refused', validateCode(undefined, ['predictEta']) === 'No code returned' && validateCode('   ', ['predictEta']) === 'No code returned' && validateCode(42, ['predictEta']) === 'No code returned');
ok('code over 14,000 characters is refused', validateCode(`function predictEta(x){return 0}\n//${'x'.repeat(14000)}`, ['predictEta']) === 'Code too long');
ok('code that does not define the function is refused', validateCode('function other(x){return 0}', ['predictEta']) === 'Code does not define predictEta()');
ok('a function declaration is accepted', validateCode('function predictEta (x) { return 0 }', ['predictEta']) === null);
ok('a const arrow function is accepted', validateCode('const predictEta = (x) => 0;', ['predictEta']) === null);
ok('every required function must be there', validateCode('function a(){}', ['a', 'b']) === 'Code does not define b()');

// ---------- the predicted time of a step ----------
const H = 3600_000,
  t0 = Date.UTC(2026, 11, 1);
const s = { plannedEta: t0 + 100 * H, predictedEta: t0 + 112 * H } as ShipmentState;
const ms = (o: Partial<MilestoneState>) => ({ code: 'DEPARTED', plannedAt: t0 + 10 * H, ...o }) as MilestoneState;
ok('an actual time is the predicted time', predictedAt(s, ms({ act: t0 + 9 * H, est: t0 + 20 * H })) === t0 + 9 * H);
ok("with no actual, the carrier's estimate is used", predictedAt(s, ms({ est: t0 + 15 * H })) === t0 + 15 * H);
ok("with neither, the plan moves by the shipment's drift", predictedAt(s, ms({})) === t0 + 22 * H);
ok('an actual time of 0 still counts as recorded', predictedAt(s, ms({ act: 0 })) === 0);

// ---------- SLA due times ----------
const x = (state: ExceptionState['state']) => ({ state, ackDueAt: 1000, resolveDueAt: 5000 }) as ExceptionState;
ok('an open exception is due by its acknowledge time', slaDue(x('open')) === 1000);
ok('an acknowledged exception is due by its resolve time', slaDue(x('acknowledged')) === 5000);
ok('an open exception past its acknowledge time is breached', isBreached(x('open'), 1001) && !isBreached(x('open'), 1000));
ok('an acknowledged exception is breached only after its resolve time', !isBreached(x('acknowledged'), 4999) && isBreached(x('acknowledged'), 5001));
ok('a resolved or cleared exception is never breached', !isBreached(x('resolved'), 1e12) && !isBreached(x('cleared'), 1e12));

done();
