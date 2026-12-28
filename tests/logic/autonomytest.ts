// Earned autonomy (#247): a kind of move earns the right to be ordered alone from its approvals and its
// outcomes, both clear of the bars at the bottom of their ranges; a late outcome revokes it; money limits hold.
import { ok, done } from './_ok';
import { standings, earnedKinds, projectBars, DEFAULT_BARS, MIN_APPROVALS, MIN_OUTCOMES } from '../../src/kernel/autonomy';
import { withinLimits, DEFAULT_LIMITS, projectLimits, limitChanges, actsAlone, decisionEvents, actedAlone } from '../../src/kernel/ops';
import { allows } from '../../src/kernel/roles';
import { LEVER } from '../../src/kernel/mitigate';
import { wilson } from '../../src/kernel/metrics';

const acc = (kind: string, approved: number, n: number) => { const [lo, hi] = wilson(approved, n); return { kind, n, approved, rate: approved / n, lo, hi, reasons: [], held: false } as any; };
let t = 0;
const review = (moves: [string, string][]) => ({ planId: 'p' + t, at: ++t, by: 'x', review: { moves: moves.map(([kind, verdict], i) => ({ id: `${t}-${i}`, sid: 's', ref: 'r', lever: LEVER[kind as keyof typeof LEVER].label, verdict })) } }) as any;
const good = Array.from({ length: 12 }, () => review([['PRIORITY_CUSTOMS', 'on time']]));
const st = standings([acc('PRIORITY_CUSTOMS', 30, 30), acc('HOT_BOX', 10, 20), acc('EXPRESS_ROAD', 5, 5)], good);
const by = (k: string) => st.find((x) => x.kind === k)!;
ok('a kind approved unchanged and on time afterwards, both clear of their bars, has earned it', by('PRIORITY_CUSTOMS').earned && /both clear/.test(by('PRIORITY_CUSTOMS').why));
ok('approved only half the time: not earned, and it says why', !by('HOT_BOX').earned && /under the bar/.test(by('HOT_BOX').why));
ok('too few decisions: not yet', !by('EXPRESS_ROAD').earned && /Needs 8 decisions/.test(by('EXPRESS_ROAD').why) && MIN_APPROVALS === 8);
const thin = standings([acc('PRIORITY_CUSTOMS', 30, 30)], good.slice(0, 3));
ok('too few reviewed outcomes: not yet', !thin.find((x) => x.kind === 'PRIORITY_CUSTOMS')!.earned && MIN_OUTCOMES === 5);
const bad = standings([acc('PRIORITY_CUSTOMS', 30, 30)], [...good, review([['PRIORITY_CUSTOMS', 'late anyway']])]);
ok('a late outcome revokes it at once', !bad.find((x) => x.kind === 'PRIORITY_CUSTOMS')!.earned && /Revoked/.test(bad.find((x) => x.kind === 'PRIORITY_CUSTOMS')!.why));
const back = standings([acc('PRIORITY_CUSTOMS', 30, 30)], [...good, review([['PRIORITY_CUSTOMS', 'late anyway']]), review([['PRIORITY_CUSTOMS', 'on time']])]);
ok('a later move on time earns it back', back.find((x) => x.kind === 'PRIORITY_CUSTOMS')!.earned);
ok('moves not carried out or still in flight are not outcomes', standings([acc('PRIORITY_CUSTOMS', 30, 30)], [...good, review([['PRIORITY_CUSTOMS', 'in flight'], ['PRIORITY_CUSTOMS', 'not carried out']])]).find((x) => x.kind === 'PRIORITY_CUSTOMS')!.outcomes!.n === 12);
ok('stricter bars an admin sets can take it away', !standings([acc('PRIORITY_CUSTOMS', 30, 30)], good, { approve: 0.95, outcome: 0.95 }).find((x) => x.kind === 'PRIORITY_CUSTOMS')!.earned);
const E = (x: any) => ({ id: 'b', actor: 'admin', recordedAt: 5, ...x }) as any;
ok('bars come from the last valid setting, defaults before', projectBars([]).approve === DEFAULT_BARS.approve && projectBars([E({ type: 'AUTONOMY_BARS_SET', approve: 0.9, outcome: 0.8 }), E({ type: 'AUTONOMY_BARS_SET', approve: 2, outcome: 0.5 })]).approve === 0.9);
// acting alone: only earned kinds, and still within the money limits
const a = (id: string, kind: string, costInr: number) => ({ id, sid: `s${id}`, kind, costInr, avoidedInr: costInr * 3, uses: [] });
const plan = { actions: [a('1', 'PRIORITY_CUSTOMS', 5000), a('2', 'HOT_BOX', 5000), a('3', 'PRIORITY_CUSTOMS', 10_000_000)], resources: [] } as any;
const lim = { ...DEFAULT_LIMITS, level: 2 as const, perActionInr: 15000, perDayInr: 60000 };
const alone = withinLimits(plan, lim, earnedKinds(st), 0, Infinity);
ok('at “Act alone”, only kinds that earned it are ordered alone', alone.includes('1') && !alone.includes('2'));
ok('and never above the per-move limit', !alone.includes('3'));
ok('below “Act alone” nothing is ordered alone', withinLimits(plan, { ...lim, level: 1 as const }, earnedKinds(st), 0, Infinity).length === 0);
ok('the limit for acting alone starts at zero: nothing is ordered alone by default, even at “Act alone”', DEFAULT_LIMITS.perActionInr === 0 && !actsAlone(DEFAULT_LIMITS) && withinLimits(plan, { ...DEFAULT_LIMITS, level: 2 }, earnedKinds(st), 0, Infinity).length === 0);
// the limits live in the event log: admin only, every change recorded with who made it
ok('only an admin sets the limits', allows('admin', 'OPS_LIMITS_SET') && !allows('contributor', 'OPS_LIMITS_SET'));
const L = (at: number, actor: string, level: number, perActionInr: number, perIncidentInr = 60000) => ({ id: 'l' + at, actor, recordedAt: at, type: 'OPS_LIMITS_SET', level, perActionInr, perIncidentInr, perDayInr: 60000 }) as any;
ok('with no setting, the defaults hold', projectLimits([]).perActionInr === 0 && projectLimits([]).level === 1);
const lev = [L(1, 'ann', 2, 10000), L(2, 'ann', 2, 20000), L(3, 'system', 2, 99999), L(4, 'bob', 2, -5), L(5, 'bob', 1, 20000)];
const ch = limitChanges(lev);
ok('a setting written as the system, or an invalid one, is ignored', ch.length === 3 && !ch.some((c) => c.to.perActionInr === 99999 || c.to.perActionInr < 0));
ok('each change says whether acting alone was turned on, changed or turned off, and by whom', ch.map((c) => c.what).join() === 'on,changed,off' && ch[0].by === 'ann' && ch[2].by === 'bob');
ok('the limits in force are the last valid setting', projectLimits(lev.slice(0, 3)).perActionInr === 20000 && projectLimits(lev.slice(0, 3)).by === 'ann' && !actsAlone(projectLimits(lev)));
// acting alone is checked in code when the moves are recorded, and recorded as such
const dplan = { id: 'P1', ref: 'OPS-1', budgetInr: 60000, actions: plan.actions.map((x: any) => ({ ...x, sid: 's' + x.id, ref: 'R' + x.id, clientId: 'KES', legSeq: 1 })), exceptions: [], resources: [], notices: [{ clientId: 'c', subject: 's', body: 'b' }] } as any;
const ships = new Map(['s1', 's2', 's3'].map((id) => [id, { id, mitigations: [], plan: { ref: 'R' + id.slice(1), clientId: 'KES', refs: {}, weightKg: 1000 }, legs: [{ seq: 1, mode: 'ocean', from: 'SHA', to: 'NSA', partyId: 'MAEU', details: {}, milestones: [{ code: 'CUSTOMS_CLEARED' }] }] }])) as any;
const earned = earnedKinds(st);
let threw = '';
try { decisionEvents(dplan, ['1'], ships, [], 'ann', true, 9); } catch (e) { threw = (e as Error).message; }
ok('no person approving and no limits given: refused', /no limit for acting alone/.test(threw));
threw = '';
try { decisionEvents(dplan, ['2'], ships, [], 'ann', true, 9, { limits: { ...lim, by: 'ann', at: 1 }, earned, spentInr: 0, sharedLeftInr: Infinity }); } catch (e) { threw = (e as Error).message; }
ok('a move of a kind that has not earned it is refused without a person', /Not within the limit for acting alone/.test(threw));
threw = '';
try { decisionEvents(dplan, ['1'], ships, [], 'ann', true, 9, { limits: { ...DEFAULT_LIMITS, level: 2 }, earned, spentInr: 0, sharedLeftInr: Infinity }); } catch (e) { threw = (e as Error).message; }
ok('at a limit of zero, even an earned move is refused without a person', /Not within the limit/.test(threw));
const d = decisionEvents(dplan, ['1'], ships, [], 'ann', true, 9, { limits: { ...lim, by: 'ann', at: 1 }, earned, spentInr: 0, sharedLeftInr: Infinity });
const rec = d.events.find((e) => e.type === 'OPS_ACTED_ALONE') as any;
ok('a move ordered alone is recorded: no person approved it, and which limit applied', !!rec && rec.actor === 'system' && rec.limits.perActionInr === 15000 && rec.limitsSetBy === 'ann' && rec.costInr === 5000);
ok('ordering alone never contacts a client: only moves and the decision are written', d.events.every((e) => ['MITIGATION', 'OPS_PLAN_DECIDED', 'OPS_ACTED_ALONE'].includes(e.type)));
ok('and it is listed for review afterwards', actedAlone([{ ...rec, recordedAt: 9 }])[0]?.planId === 'P1');
ok('a person approving needs no limit', decisionEvents(dplan, ['2'], ships, [], 'ann', false, 9).events.every((e) => e.type !== 'OPS_ACTED_ALONE'));
// a plan decided alone before OPS_ACTED_ALONE existed is listed too, without a cost (#364)
const legacy = actedAlone([{ id: 'd1', aggregateId: 'P9', shipmentId: '_ops', type: 'OPS_PLAN_DECIDED', planId: 'P9', approved: ['m1'], auto: true, occurredAt: 5, recordedAt: 5, source: 'manual', actor: 'system' } as never]);
ok('a legacy decision made alone is listed, with no cost or limits', legacy.length === 1 && legacy[0].planId === 'P9' && legacy[0].costInr === null && !legacy[0].limits);
ok('a decision made alone that ordered nothing is not listed', actedAlone([{ id: 'd2', aggregateId: 'P8', shipmentId: '_ops', type: 'OPS_PLAN_DECIDED', planId: 'P8', approved: [], auto: true, occurredAt: 5, recordedAt: 5, source: 'manual', actor: 'system' } as never]).length === 0);
done();
