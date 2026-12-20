// Ask in the client portal on the server (#417): POST /api/portal-ask with the client user's own sign-in.
//   { op: 'ask', teamId, clientId, question }   → { answer }   the rule answer, or Claude's checked against it
//   { op: 'note', teamId, clientId, question }  → { ok }       the question passed to the account manager
// The facts come from the client's own copy of the log (client_events), read with their sign-in, so row-level
// security decides what they cover; the page sends only the question. Claude is asked only within a daily budget per
// client user and per client (AI_PORTAL_USER_DAILY_USD, default 0.5; AI_PORTAL_CLIENT_DAILY_USD, default 2), and each
// call is logged in ai_calls against the team, the user and the client, never the prompt.
import { checkPortalAnswer, portalAnswerByRules, portalFact, portalPrompt, portalShipments, QUESTION_MAX, QUESTIONS_PER_DAY, refusal, type PortalAnswer } from '../../src/kernel/portalask';
import { evtId } from '../../src/kernel/ids';
import type { KernelEvent } from '../../src/kernel/types';
import { loadClientEvents } from '../read/live';
import { eventDocId } from '../../src/kernel/work';
import { MODEL, callClaude, clean, enabled, logCall, maxCost, parseJson, release, settle, signedInUser, spentToday, supa, type ClaudeResult, type Env } from './handler';

export interface PortalDeps {
  user(token: string): Promise<string | null>;
  isClientUser(teamId: string, userId: string, clientId: string): Promise<boolean>;
  clientEvents(token: string, teamId: string, clientId: string): Promise<KernelEvent[]>;
  /** null when Claude is not set up here */
  claude: null | {
    spentByUser(userId: string, now: Date): Promise<number>;
    spentByClient(teamId: string, clientId: string, now: Date): Promise<number>;
    log(row: Record<string, unknown>): Promise<string>;
    settle(id: string, patch: Record<string, unknown>): Promise<void>;
    release(id: string): Promise<void>;
    ask(prompt: string, maxTokens: number): Promise<ClaudeResult>;
  };
  questionsToday(teamId: string, actor: string, now: number): Promise<number>;
  insertEvent(teamId: string, e: KernelEvent): Promise<void>;
}
export interface PortalLimits {
  userMicroUsd: number;
  clientMicroUsd: number;
}

// room for the model's thinking as well as the short answer: a reply cut off at the limit would not parse
const MAX_TOKENS = 4000;
const UUID = /^[0-9a-f-]{36}$/i;
type Out = { status: number; body: Record<string, unknown> };
const bad = (status: number, code: string, message: string): Out => ({ status, body: { code, message } });

export async function portalAsk(deps: PortalDeps, limits: PortalLimits, token: string, body: unknown, now: Date): Promise<Out> {
  const b = (body ?? {}) as Record<string, unknown>;
  const teamId = typeof b.teamId === 'string' && UUID.test(b.teamId) ? b.teamId : '';
  const clientId = typeof b.clientId === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(b.clientId) ? b.clientId : '';
  const question = typeof b.question === 'string' ? b.question.replace(/\s+/g, ' ').trim() : '';
  if (!teamId || !clientId || !question) return bad(400, 'bad_request', 'Ask a question.');
  if (question.length > QUESTION_MAX) return bad(413, 'prompt_too_large', `Keep the question under ${QUESTION_MAX} characters.`);
  const user = token ? await deps.user(token) : null;
  if (!user) return bad(401, 'session_expired', 'Your sign-in has expired. Sign in again.');
  if (!(await deps.isClientUser(teamId, user, clientId))) return bad(403, 'not_granted', 'This is for client portal users.');
  const t = now.getTime();

  if (b.op === 'note') {
    const actor = `client-user:${user}`;
    if ((await deps.questionsToday(teamId, actor, t)) >= QUESTIONS_PER_DAY) return bad(429, 'too_many', `You can pass on up to ${QUESTIONS_PER_DAY} questions a day. Your account manager has the ones you sent.`);
    await deps.insertEvent(teamId, { id: evtId('portalq', user, question, Math.floor(t / 60_000)), aggregateId: `portalq:${clientId}`, shipmentId: '_team', type: 'PORTAL_QUESTION', clientId, question, occurredAt: t, recordedAt: t, source: 'manual', actor, ws: 'live' } as KernelEvent);
    return { status: 200, body: { ok: true } };
  }
  if (b.op !== 'ask') return bad(400, 'bad_request', 'Unknown request.');

  const no = refusal(question, clientId);
  if (no) return { status: 200, body: { answer: { text: no, cites: [], struck: [], by: 'rules', refs: [], offerNote: true, refused: true } } };
  const ships = portalShipments(await deps.clientEvents(token, teamId, clientId), clientId, t);
  const rules = portalAnswerByRules(question, ships, t);
  const answer = await withClaude(deps, limits, { teamId, user, clientId, question, now }, rules, ships);
  return { status: 200, body: { answer } };
}

async function withClaude(deps: PortalDeps, limits: PortalLimits, c: { teamId: string; user: string; clientId: string; question: string; now: Date }, r: ReturnType<typeof portalAnswerByRules>, ships: ReturnType<typeof portalShipments>): Promise<PortalAnswer> {
  const ai = deps.claude;
  if (!ai || !ships.length) return r.answer;
  const facts = (r.matches.length ? r.matches.map((m) => m.s) : ships.slice(0, 20)).map((s) => portalFact(s, c.clientId));
  const prompt = portalPrompt(c.question, facts, r.parsed, ships.length);
  const matches = r.matches.length ? r.matches : ships.slice(0, 20).map((s) => ({ s, score: 0, why: [] }));
  // reserve first, then count, so two questions at once cannot both slip past the budget (as the team proxy does)
  let id: string;
  try {
    id = await ai.log({ team_id: c.teamId, user_id: c.user, client_id: c.clientId, kind: 'json', tier: 'portal', model: 'portal', prompt_chars: prompt.length, images: 0, status: 'reserved', cost_micro_usd: maxCost({ prompt, maxTokens: MAX_TOKENS }) });
  } catch {
    return { ...r.answer, held: 'The assistant could not be used just now, so this answer is from the rules.' };
  }
  if ((await ai.spentByUser(c.user, c.now)) > limits.userMicroUsd || (await ai.spentByClient(c.teamId, c.clientId, c.now)) > limits.clientMicroUsd) {
    await ai.release(id);
    return { ...r.answer, held: "Today's assistant budget is used up, so this answer is from the rules." };
  }
  try {
    const res = await ai.ask(prompt, MAX_TOKENS);
    await ai.settle(id, { status: res.status, input_tokens: res.input_tokens, output_tokens: res.output_tokens, cost_micro_usd: res.cost });
    if (res.status === 'refused') return { ...r.answer, held: 'Claude declined to answer, so this answer is from the rules.' };
    let j: unknown = null;
    try {
      j = parseJson(res.text);
    } catch {
      return { ...r.answer, held: 'The answer could not be read, so this one is from the rules.' };
    }
    return checkPortalAnswer(j, matches, c.clientId, r.answer, ships);
  } catch {
    await ai.settle(id, { status: 'error' }).catch(() => {});
    return { ...r.answer, held: 'Claude could not be reached, so this answer is from the rules.' };
  }
}

/** The deps over Supabase and the Claude API, as the Pages function uses them. */
export function realDeps(env: Env): PortalDeps {
  const sb = { url: env.SUPABASE_URL!, publishableKey: env.SUPABASE_PUBLISHABLE_KEY! };
  const rows = async (path: string) => {
    const r = await supa(env, path);
    if (!r.ok) throw new Error(`read ${r.status}`);
    return (await r.json()) as Record<string, unknown>[];
  };
  const day = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  return {
    user: (token) => signedInUser(env, token),
    isClientUser: async (team, user, client) => (await rows(`/rest/v1/client_members?select=client_id&team_id=eq.${encodeURIComponent(team)}&user_id=eq.${encodeURIComponent(user)}&client_id=eq.${encodeURIComponent(client)}`)).length > 0,
    clientEvents: (token, team, client) => loadClientEvents(sb, token, team, client),
    claude: enabled(env)
      ? {
          spentByUser: (user, now) => spentToday(env, user, now),
          spentByClient: async (team, client, now) => (await rows(`/rest/v1/ai_calls?select=cost_micro_usd&team_id=eq.${encodeURIComponent(team)}&client_id=eq.${encodeURIComponent(client)}&at=gte.${encodeURIComponent(day(now))}`)).reduce((s, x) => s + Number(x.cost_micro_usd), 0),
          log: (row) => logCall(env, { ...row, model: env.AI_MODEL ?? MODEL }),
          settle: (id, patch) => settle(env, id, patch),
          release: (id) => release(env, id),
          ask: (prompt, maxTokens) => callClaude(env, { kind: 'json', prompt, tier: 'default', maxTokens, images: [] }, env.AI_MODEL ?? MODEL),
        }
      : null,
    questionsToday: async (team, actor, now) => {
      const since = now - 86_400_000;
      const docs = await rows(`/rest/v1/docs?select=data&team_id=eq.${encodeURIComponent(team)}&collection=eq.events&data->event->>type=eq.PORTAL_QUESTION&data->event->>actor=eq.${encodeURIComponent(actor)}`);
      return docs.filter((d) => Number((d.data as { event?: { recordedAt?: number } })?.event?.recordedAt ?? 0) > since).length;
    },
    insertEvent: async (team, e) => {
      // the same row the worker writes for a live event, without pulling the worker into this function's bundle
      const r = await supa(env, '/rest/v1/docs?on_conflict=team_id,collection,id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify([{ team_id: team, collection: 'events', id: eventDocId(e), data: { kind: 'event', event: e } }]) });
      if (!r.ok) throw new Error(`docs insert ${r.status}`);
    },
  };
}

/** The Pages function's handler. Never throws. */
export async function handlePortalAsk(request: Request, rawEnv: Env, now = new Date(), deps?: PortalDeps): Promise<Response> {
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (request.method !== 'POST') return reply(405, { code: 'method_not_allowed', message: 'Use POST.' });
  const env = clean(rawEnv);
  if (!deps && !(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY && env.SUPABASE_SERVICE_ROLE_KEY)) return reply(503, { code: 'unavailable', message: 'The assistant is not set up on this server.' });
  try {
    const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
    let body: unknown = null;
    try {
      body = await request.json();
    } catch {
      return reply(400, { code: 'bad_request', message: 'The request was not JSON.' });
    }
    const limits = { userMicroUsd: Math.round(Number(env.AI_PORTAL_USER_DAILY_USD ?? '0.5') * 1e6), clientMicroUsd: Math.round(Number(env.AI_PORTAL_CLIENT_DAILY_USD ?? '2') * 1e6) };
    const r = await portalAsk(deps ?? realDeps(env), limits, token, body, now);
    return reply(r.status, r.body);
  } catch {
    return reply(502, { code: 'proxy_error', message: 'The assistant failed just now. Try again in a minute.' });
  }
}
