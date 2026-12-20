// Ask in the client portal (#417): answers only from the client's own copy, with the shipments behind them; questions
// about prices or another client refused; Claude's answer held back when it names money, another client or a shipment
// outside the facts; the rule answer with Claude off or past budget; a question passed to the account manager, within
// a daily limit, and seen by the team. No network.
import { ok, done } from './_ok';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { portalEvents } from '../../src/kernel/portal';
import { checkPortalAnswer, portalAnswerByRules, portalFact, portalShipments, refusal } from '../../src/kernel/portalask';
import { fromPortalQuestions } from '../../src/kernel/inbox';
import { portalAsk, handlePortalAsk, type PortalDeps } from '../../server/ai/portal';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 20, 6);
const TEAM = '11111111-2222-3333-4444-555555555555';
const book = (i: number, clientId: string) => {
  const p = makePlan(i, 4171, now, 40);
  const id = `P${clientId}${i}`;
  const out: KernelEvent[] = [creationEvent(id, { ...p.plan, clientId, ref: i === 6 ? '' : `4PL-2612-${String(i).padStart(4, '0')}` }, p.createdAt)];
  let st = project(out, now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    out.push(...due);
    st = project(out, now).get(id)!;
  }
  return out.map((e) => ({ ...e, ws: 'live' }) as KernelEvent);
};
// the client's copy: only portal event types, only their shipments
const kes = portalEvents([1, 2, 3, 4, 5, 6].flatMap((i) => book(i, 'KES')));
const aur = portalEvents([7, 8].flatMap((i) => book(i, 'AUR')));
const ships = portalShipments(kes, 'KES', now);
ok('the client copy gives the client shipments', ships.length === 6, `${ships.length}`);
const bare = ships.find((s) => !s.plan.ref)!;
ok('a shipment with no reference is known by its id in the facts', portalFact(bare, 'KES').startsWith(`${bare.id} |`));

// ---- facts and rules
const fact = portalFact(ships[0], 'KES');
ok('a fact line has the reference, route, status and dates, and no carrier, money or note', fact.includes(ships[0].plan.ref) && /planned delivery/.test(fact) && !/via |carrier|cost|INR|margin|note/i.test(fact), fact);
ok('a question about price is refused', !!refusal('How much did shipment 4PL-2612-0042 cost us?', 'KES') && !!refusal('what is the rate to Delhi', 'KES'));
ok('a question about another client is refused', !!refusal('Where are Aurum Pharma shipments?', 'KES') && !refusal('Where are my Kestrel shipments?', 'KES'));
ok('an ordinary question is not refused', !refusal('Which shipments are running late?', 'KES'));
const rules = portalAnswerByRules('Which shipments are running late?', ships, now);
ok('the rule answer names only the client shipments', rules.answer.by === 'rules' && rules.answer.refs.every((r) => ships.some((s) => s.id === r.id)));

// ---- checking Claude
const matches = ships.map((s) => ({ s, score: 1, why: [] }));
const good = checkPortalAnswer({ answer: `${ships[0].plan.ref} is expected two days after plan; this is a forecast.`, cites: [ships[0].plan.ref] }, matches, 'KES', rules.answer, ships);
ok('an answer citing the client shipments is kept', good.by === 'claude' && good.refs[0]?.ref === ships[0].plan.ref && !good.held);
const money = checkPortalAnswer({ answer: `${ships[0].plan.ref} cost ₹42,000 to move.`, cites: [] }, matches, 'KES', rules.answer, ships);
ok('an answer with a money figure is held back for the rules', money.by === 'rules' && /money/.test(money.held ?? ''));
const other = checkPortalAnswer({ answer: 'Aurum Pharma has two late shipments too.', cites: [] }, matches, 'KES', rules.answer, ships);
ok('an answer naming another client is held back', other.by === 'rules' && /someone other than you/.test(other.held ?? ''));
const byId = checkPortalAnswer({ answer: `${bare.id} is expected on time; a forecast.`, cites: [bare.id] }, matches, 'KES', rules.answer, ships);
ok('a shipment with no reference is cited by its id', byId.by === 'claude' && byId.refs[0]?.ref === bare.id && byId.refs[0]?.id === bare.id);
const outside = checkPortalAnswer({ answer: 'See 4PL-2612-9999.', cites: ['4PL-2612-9999'] }, matches, 'KES', rules.answer, ships);
ok('an answer naming a shipment outside the facts is held back', outside.by === 'rules' && /not among yours/.test(outside.held ?? ''));

// ---- the server path
const events: KernelEvent[] = [];
const logged: Record<string, unknown>[] = [];
let released = 0,
  spent = 0,
  prompts: string[] = [];
let reply: unknown = { answer: `${ships[0].plan.ref} is on its way.`, cites: [ships[0].plan.ref] };
const deps = (claude = true): PortalDeps => ({
  user: async (t) => ({ 'tok-kes': 'u-kes', 'tok-aur': 'u-aur', 'tok-staff': 'u-staff' })[t] ?? null,
  isClientUser: async (_t, u, c) => (u === 'u-kes' && c === 'KES') || (u === 'u-aur' && c === 'AUR'),
  clientEvents: async (_tok, _t, c) => (c === 'KES' ? kes : aur),
  claude: claude
    ? {
        spentByUser: async () => spent,
        spentByClient: async () => spent,
        log: async (row) => (logged.push(row), `id${logged.length}`),
        settle: async () => {},
        release: async () => void released++,
        ask: async (p) => (prompts.push(p), { status: 'ok', text: JSON.stringify(reply), input_tokens: 100, output_tokens: 50, cost: 1400 }),
      }
    : null,
  questionsToday: async (_t, actor, t) => events.filter((e) => e.type === 'PORTAL_QUESTION' && e.actor === actor && t - e.recordedAt < 864e5).length,
  insertEvent: async (_t, e) => void events.push(e),
});
const limits = { userMicroUsd: 250_000, clientMicroUsd: 2_000_000 };
const ask = (token: string, body: object, d = deps()) => portalAsk(d, limits, token, { teamId: TEAM, clientId: 'KES', op: 'ask', ...body }, new Date(now));

ok('no sign-in is refused', (await ask('', { question: 'late?' })).status === 401);
ok('a team member, or another client user, is not a KES portal user', (await ask('tok-staff', { question: 'late?' })).status === 403 && (await ask('tok-aur', { question: 'late?' })).status === 403);
const r1 = await ask('tok-kes', { question: 'Which shipments are running late?' });
const a1 = (r1.body as { answer: { by: string; refs: { ref: string }[] } }).answer;
ok('a client user gets an answer citing only their shipments', r1.status === 200 && a1.by === 'claude' && a1.refs.length === 1 && ships.some((s) => s.plan.ref === a1.refs[0].ref));
const aurRefs = aur.filter((e) => e.type === 'SHIPMENT_CREATED').map((e) => (e as unknown as { plan: { ref: string } }).plan.ref);
ok('the facts sent to Claude are only the client shipments', prompts.length === 1 && ships.some((s) => prompts[0].includes(s.plan.ref)) && !aurRefs.some((r) => prompts[0].includes(r)), `${prompts.length} ${aurRefs.join()} ${ships.map((s) => s.plan.ref).join()}`);
ok('the call is logged against the team, the user and the client', logged[0]?.client_id === 'KES' && logged[0]?.user_id === 'u-kes' && logged[0]?.team_id === TEAM && !('prompt' in logged[0]));
const before = prompts.length;
const r2 = await ask('tok-kes', { question: 'What did you charge us last month?' });
ok('a price question is refused without asking Claude', (r2.body as { answer: { refused: boolean } }).answer.refused && prompts.length === before);
reply = { answer: 'That one cost USD 900.', cites: [] };
const r3 = await ask('tok-kes', { question: 'Tell me about my shipments' });
ok('a reply with a money figure is blocked', (r3.body as { answer: { by: string; held: string } }).answer.by === 'rules' && /money/.test((r3.body as { answer: { held: string } }).answer.held));
const r4 = await ask('tok-kes', { question: 'Which shipments are running late?' }, deps(false));
ok('with Claude off the rule answer appears', (r4.body as { answer: { by: string } }).answer.by === 'rules');
spent = 300_000;
const r5 = await ask('tok-kes', { question: 'Which shipments are running late?' });
ok('past the budget the reservation is dropped and the rules answer', released === 1 && /budget/.test((r5.body as { answer: { held: string } }).answer.held));
spent = 0;
const broken = deps();
broken.claude!.log = async () => {
  throw new Error('ai_calls 400');
};
ok('when the call cannot be logged the rules answer', ((await ask('tok-kes', { question: 'Which shipments are running late?' }, broken)).body as { answer: { by: string } }).answer.by === 'rules');
ok('an overlong question is refused', (await ask('tok-kes', { question: 'x'.repeat(600) })).status === 413);

// passing a question on
const n1 = await ask('tok-kes', { op: 'note', question: 'Can we move the delivery of the next order to Monday?' });
ok('a question is passed to the account manager as an event', n1.status === 200 && events.length === 1 && events[0].type === 'PORTAL_QUESTION' && events[0].ws === 'live' && (events[0] as unknown as { clientId: string }).clientId === 'KES');
for (let i = 0; i < 12; i++) await ask('tok-kes', { op: 'note', question: `question ${i}` });
ok('a client user passes on at most ten a day', events.length === 10);
const items = fromPortalQuestions(events, (id) => (id === 'KES' ? 'Kestrel Home Appliances' : id));
const withQ = [...kes, ...events];
let projected = 0;
let threw = false;
try {
  const st = project(withQ, now);
  projected = st.has('_team') ? -1 : st.size;
  deriveExceptions(st, withQ, now);
} catch {
  threw = true;
}
ok('a passed-on question makes no shipment and breaks no rule', !threw && projected === 6, `${projected}`);
ok('the team sees each question in the inbox', items.length === 10 && items[0].kind === 'question' && /^Kestrel Home Appliances asked: /.test(items[0].subject));

// the function itself
const res = await handlePortalAsk(new Request('http://x.test/api/portal-ask', { method: 'POST', headers: { authorization: 'Bearer tok-kes' }, body: JSON.stringify({ op: 'ask', teamId: TEAM, clientId: 'KES', question: 'late?' }) }), {}, new Date(now), deps(false));
ok('the function answers', res.status === 200 && !!(await res.json()).answer);
ok('the function is not set up without its keys', (await handlePortalAsk(new Request('http://x.test/api/portal-ask', { method: 'POST', body: '{}' }), {})).status === 503);
done();
