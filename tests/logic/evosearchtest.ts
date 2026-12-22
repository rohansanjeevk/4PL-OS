// Evolution without Claude (#842): the built-in search finds a planted signal, stays quiet on noise, uses only what it
// is given, answers the same question the same way, and writes a module that means what the search measured.
import { ok, done } from './_ok';
import { searchEta, searchRule, signals, SIGNALS, MODE_MIN } from '../../src/kernel/evosearch';
import { validateCode, SEED, type EtaItem, type RuleItem } from '../../src/kernel/evolve';
import type { Features } from '../../src/kernel/features';
import { rng } from '../../src/kernel/ids';

const r = rng(42);
const feat = (o: Partial<Features> = {}): Features => ({
  ref: 'R', lane: 'L', mode: 'ocean', modes: ['ocean'], carriers: ['C'], clientTier: 'standard', plannedTotalH: 400, plannedRemainingH: 200, fractionDone: 0.5,
  carriedDelayH: r() * 20, lastActDelayH: null, estDelayH: null, lastEventAgeH: 3, overdue: r() > 0.7 ? [{ code: 'ARRIVED', mode: 'ocean', lateH: r() * 10 }] : [], disruptions: [], customsDwellH: null, ewayHoursLeft: null,
  currentLegMode: 'ocean', lateThresholdH: 24, laneStats: { n: 20, medianH: r() * 10, p75H: 10 + r() * 10, lateShare: 0.2 }, carrierStats: { n: 5, onTimePct: 0.8, avgDelayH: 4 }, hourOfDay: 1, dayOfWeek: 1, month: 5, dayOfYear: 130,
  route: [{ code: 'ARRIVED', mode: 'ocean', loc: 'X', inH: 50, net7dH: r() * 40, netN: 9 }], carrierRecent14d: { addedH: r() * 2, n: 9 }, ...o,
});
const eta = (n: number, target: (f: Features) => number, mode: Features['mode'] = 'ocean'): EtaItem[] => Array.from({ length: n }, (_, i) => { const f = feat({ mode }); return { sid: `${mode}${i}`, ref: 'R', deliveredAt: i, f, target: target(f) }; });
const run = (code: string, fn: string) => new Function(`${code}; return ${fn};`)() as (f: Features) => any;
const mae = (items: EtaItem[], p: (f: Features) => number) => items.reduce((s, i) => s + Math.abs(p(i.f) - i.target), 0) / items.length;

// ---------- a signal that is really there ----------
const real = (f: Features) => f.carriedDelayH + 0.6 * f.route[0].net7dH! + (r() - 0.5) * 6;
const train = eta(400, real),
  unseen = eta(300, real);
const hit = await searchEta(train, 'live');
ok('it finds a planted signal', !!hit);
const code = hit!.code;
const p = run(code, 'predictDelayH');
ok('and it holds on deliveries it never saw', mae(unseen, p) < mae(unseen, (f) => f.carriedDelayH) * 0.5, `${mae(unseen, p).toFixed(1)} h against ${mae(unseen, (f) => f.carriedDelayH).toFixed(1)} h`);
ok('the module is valid and names the signal in words', validateCode(code, ['predictDelayH']) === null && /delay others met lately/.test(hit!.rationale) && /without Claude/.test(hit!.rationale));
ok('asked again about the same data, it gives the same version', (await searchEta(train, 'live'))!.code === code);
const road = feat({ mode: 'road' });
ok('a mode it did not tune keeps the built-in prediction', Math.abs(p(road) - run(SEED.eta.code, 'predictDelayH')(road)) < 1e-9);

// ---------- nothing to find ----------
ok('when the built-in version is already right, it proposes nothing', (await searchEta(eta(400, (f) => f.carriedDelayH + (r() - 0.5) * 6), 'live')) === null);
ok('a mode with too few deliveries is left alone', (await searchEta(eta(MODE_MIN - 1, real), 'live')) === null);
// what worked early and stopped working must not be proposed
const faded = [...eta(300, real), ...eta(300, (f) => f.carriedDelayH)];
ok('a pattern that has faded is not proposed', (await searchEta(faded, 'live')) === null);

// ---------- what was measured is what is written ----------
const inModule = run(code, 'signals') as (f: Features) => number[];
const odd = [feat(), feat({ overdue: [{ code: 'DEPARTED', mode: 'ocean', lateH: 9 }] }), feat({ route: [], laneStats: { n: 0, medianH: 0, p75H: 0, lateShare: 0 } }), feat({ carrierRecent14d: { addedH: null, n: 0 }, route: [{ code: 'ARRIVED', mode: 'ocean', loc: 'X', inH: 5, net7dH: null, netN: 0 }] }), feat({ laneStats: { n: 3, medianH: -5, p75H: 8, lateShare: 0 } })];
ok('the written module works out the same signals the search used', odd.every((f) => signals(f).length === SIGNALS.length && signals(f).every((v, i) => Math.abs(v - inModule(f)[i]) < 1e-9 && Number.isFinite(v))));
ok('it does not read the timing of the snapshot (#838)', !/planned(Total|Remaining)H/.test(code));

// ---------- the warning rule ----------
const rules = (n: number): RuleItem[] => Array.from({ length: n }, (_, i) => { const f = feat(); return { sid: `r${i}`, ref: 'R', deliveredAt: i, late: f.carriedDelayH + 0.8 * f.route[0].net7dH! > 24, snaps: [{ t: 0, f }] }; });
const rule = await searchRule(rules(400), 'live');
const w = run(rule!.code, 'warn');
const test = rules(300);
const right = (fn: (f: Features) => unknown) => test.filter((t) => !!fn(t.snaps[0].f) === t.late).length / test.length;
ok('it finds a better warning rule where there is one', right(w) > right(run(SEED.rule.code, 'warn')) + 0.1, `${right(w).toFixed(2)} against ${right(run(SEED.rule.code, 'warn')).toFixed(2)}`);
ok('its warnings are complete', test.map((t) => w(t.snaps[0].f)).filter(Boolean).every((x) => ['medium', 'high'].includes(x.severity) && x.title && /\d+ h late/.test(x.detail)));
ok('with no late deliveries to learn from, it proposes nothing', (await searchRule(rules(400).map((x) => ({ ...x, late: false })), 'live')) === null);
done();
