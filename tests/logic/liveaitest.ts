// What the live run of the AI features against Claude found (#6), held in place: references of any length are
// checked, a second disruption is said rather than dropped, generated views count late the measures' way,
// escalations know the time and the tone, client notices never claim an unapproved move, a call cut off part
// way is charged for what it used, and Evolution leaves strategy and promotion decisions to those allowed them.
import { ok, done } from './_ok';
import { readFileSync } from 'node:fs';
import { checkAnswer, askPrompt, parseQuestion } from '../../src/kernel/ask';
import { settingsFromJson, scenarioPrompt } from '../../src/kernel/scenario';
import { VIEW_DOC, viewPrompt } from '../../src/kernel/evolve';
import { escalationPrompt } from '../../src/kernel/aitasks';
import { failedUsage, partialUsage } from '../../server/ai/handler';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import type { ExceptionState, ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 18, 13);
const H = 36e5;

// ---------- Ask: five-digit references are checked too ----------
const evs = [0, 1, 2].map((i) => {
  const p = makePlan(i, 77, now, 0);
  return creationEvent(p.id, { ...p.plan, ref: i === 0 ? '4PL-2611-03335' : `4PL-2611-00${10 + i}` }, p.createdAt);
});
const ships: ShipmentState[] = [...project(evs, now).values()];
const matches = ships.map((s) => ({ s, why: ['listed'], score: 1 }));
const a = checkAnswer({ answer: 'Hapag-Lloyd carries 4PL-2611-03335; 4PL-2611-09999 is not here.', cites: [] }, matches as never);
ok('a five-digit reference in the answer is checked against the facts', a.cites.includes(ships.find((s) => s.plan.ref === '4PL-2611-03335')!.id), JSON.stringify(a));
ok('a five-digit reference that was not in the facts is struck out', a.struck.includes('4PL-2611-09999'));
ok('a five-digit reference in the question is read', parseQuestion('where is 4PL-2611-03335?', now).refs[0] === '4PL-2611-03335');
const ap = askPrompt('which are late?', ['a', 'b', 'c'], parseQuestion('which are late?', now), 10, true);
ok('the Ask prompt asks for counts of the listed lines only', /count must be of the lines listed/.test(ap) && /of the 3 listed/.test(ap));

// ---------- scenario room: one disruption at a time, the rest said ----------
const two = settingsFromJson({ kind: 'port', locs: ['NLRTM'], start: '2026-12-24', days: 14, hours: 0, also: 'Hapag-Lloyd adds 3 days on Asia-India sailings.' }, now);
ok('a second disruption Claude could not set is named in the notes', two.notes.some((n) => /One disruption runs at a time\. Not included: Hapag-Lloyd adds 3 days on Asia-India sailings\. Run it as its own scenario\./.test(n)), two.notes.join(' | '));
ok('an empty "also" adds no note', !settingsFromJson({ kind: 'port', locs: ['NLRTM'], also: '' }, now).notes.some((n) => /One disruption/.test(n)));
ok('the scenario prompt asks for the rest in "also"', /"also"/.test(scenarioPrompt('x', now)) && /One disruption runs at a time/.test(scenarioPrompt('x', now)));

// ---------- generated views: late is the measures' own rule ----------
ok('the view data documents onTime as the one on-time rule, with delayH and the main leg', /onTime: boolean\|null/.test(VIEW_DOC) && /never your own comparison of times/.test(VIEW_DOC) && /mainCarrier/.test(VIEW_DOC));
ok('the view prompt carries that documentation', viewPrompt('late by carrier', {}).includes('one on-time rule'));
const evo = readFileSync('src/kernel/evolution.tsx', 'utf8');
ok('the view data gives each shipment onTime from analytics.onTime', /onTime: s\.actualDelivery \? onTime\(s\) : null/.test(evo) && /from '\.\/analytics'/.test(evo));

// ---------- escalation: the time now, a missed SLA, the tone ----------
const s0 = ships[0];
const x: ExceptionState = { id: 'x', shipmentId: s0.id, rule: 'R', title: 'Available overdue at Rotterdam', detail: '', severity: 'high', legSeq: 1, openedAt: now - 100 * H, ackDueAt: now - 90 * H, resolveDueAt: now - 50 * H, state: 'open', comments: [] };
const ep = escalationPrompt(x, s0, 'firm but courteous', now);
ok('the escalation prompt gives the time now', ep.includes(`Now: ${new Date(now).toISOString().slice(0, 16)}Z.`));
ok('a missed SLA is said, and the deadline asked for comes after now', /\(already missed\)/.test(ep) && /deadline after now/.test(ep));
ok('the subject must match the tone', /only an urgent tone may say URGENT/.test(ep));
ok('a SLA still ahead is not called missed', !/already missed/.test(escalationPrompt({ ...x, resolveDueAt: now + 5 * H }, s0, 'neutral, factual', now)));

// ---------- ops room: notices never claim an unapproved move; reasons name the desk once ----------
const ops = readFileSync('src/kernel/ops.ts', 'utf8');
ok('the notice facts say a move is proposed, not that it is happening', /a move to speed it up is proposed but not yet approved/.test(ops) && !/', being expedited'/.test(ops));
ok('the notice prompt forbids "being expedited", start dates not given and short references', /never say a shipment is being expedited/.test(ops) && /Do not say when the problem started unless a date is given/.test(ops) && /Write each shipment reference in full/.test(ops));
ok('the rule-based notice does not claim expediting either', !/expediting where it helps/.test(ops));
ok('the plan shows a desk\'s name once before its reason', readFileSync('src/ui/Ops.tsx', 'utf8').includes("(a.reason ?? '').replace(`${AGENT[a.by].name}: `, '')"));

// ---------- the proxy: a call cut off part way is charged for what it used ----------
const pu = partialUsage({ input_tokens: 9000, output_tokens: 4000, cache_read_input_tokens: 100 });
ok('partial usage adds cache reads to input and prices both sides', pu.input_tokens === 9100 && pu.output_tokens === 4000 && pu.cost === 9100 * 4 + 4000 * 20 && partialUsage({ input_tokens: 1000, output_tokens: 100 }, 'claude-haiku-5-5').cost === 150);
const err = Object.assign(new Error('aborted'), { usage: pu });
ok('a failed call with usage is settled at that cost', failedUsage(err).cost_micro_usd === pu.cost && failedUsage(err).output_tokens === 4000);
ok('a failed call with no usage is settled at nothing', failedUsage(new Error('x')).cost_micro_usd === 0 && failedUsage(null).cost_micro_usd === 0);
const handler = readFileSync('server/ai/handler.ts', 'utf8');
ok('the proxy reads the stream\'s usage when a call fails and settles with it', /stream\.currentMessage\?\.usage/.test(handler) && /status: 'error', \.\.\.failedUsage\(e\)/.test(handler));
ok('so does the scheduled worker', /status: 'error', \.\.\.failedUsage\(e\)/.test(readFileSync('server/worker/edge.ts', 'utf8')));

// ---------- Evolution: room for long replies, hidden tabs wait, decisions stay with those allowed ----------
ok('code-writing calls ask for up to 32,000 tokens', /EVOLVE_MAX_TOKENS = 32_000/.test(evo) && (evo.match(/maxTokens: EVOLVE_MAX_TOKENS/g) ?? []).length >= 2);
ok('an autonomous turn waits while the tab is hidden or offline', /document\.hidden \|\| navigator\.onLine === false/.test(evo));
ok('a winner is shipped alone only by a role that may promote', /auto && k\.can\('MODULE_PROMOTED'\)/.test(evo));
ok('the strategy is adopted alone only by a role that may adopt; otherwise one draft waits for an admin', /if \(k\.can\('STRATEGY_ADOPTED'\)\)/.test(evo) && /evolveStrategyInner\(false\)/.test(evo) && /no new one is drafted/.test(evo));

// ---------- factors: a factor is never told apart from itself ----------
const fac = readFileSync('src/kernel/factors.ts', 'utf8');
ok('a level tangled with its own factor or the intercept names the other factors', /OTHER_FACTORS = 'The other factors'/.test(fac) && !/: m\.def\.name \}/.test(fac));
ok('Claude\'s factor summary is kept while its figures stay the same', /const key = `\$\{oid\}\|\$\{f\.client \?\? ''\}\|\$\{f\.mode \?\? ''\}\|\$\{facts\}`/.test(readFileSync('src/ui/Factors.tsx', 'utf8')));

// ---------- loose ends (#364) ----------
const ai = readFileSync('src/kernel/ai.ts', 'utf8');
ok('the standalone site says Gmail works only in the Claude version', /export const connectorsHere = /.test(ai) && /GMAIL_ONLY_IN_CLAUDE = 'Gmail works in the Claude version of the OS/.test(ai));
for (const f of ['Escalation', 'Ops', 'Audit', 'Orders', 'Intake']) ok(`${f}: the Gmail control is off where connectors are not`, /!connectorsHere\(\)/.test(readFileSync(`src/ui/${f}.tsx`, 'utf8')));
ok('the generated world counts late by the measures\' rule', /const late = !onTime\(s\);/.test(evo) && !/ocean: 24, air: 6, road: 4/.test(evo));
ok('the ops room says which net benefit to go by', /The net benefit above is the figure to go by/.test(readFileSync('src/ui/Ops.tsx', 'utf8')));

done();
