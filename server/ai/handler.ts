// Claude API proxy (issue #9). Runs on the server only: a Cloudflare Pages Function (functions/api/ai.ts).
// The browser reaches it through the kernel's AI seam (src/kernel/ai.ts, src/kernel/providers/claude-proxy.ts).
//
//   GET  /api/ai   -> { enabled }: whether the proxy is switched on (no sign-in needed)
//   POST /api/ai   -> { text } or { json }: one Claude call, for a signed-in member of a team
//
// Rules enforced here, not in the browser:
//   - the Claude API key, and the Supabase service-role key used for the log, stay in Cloudflare secrets
//   - the caller must hold a valid Supabase session and belong to a team
//   - each person has a daily budget (AI_DAILY_BUDGET_USD, default 5): a call is reserved at the most it
//     could cost before it runs, then settled at what it did cost; one that would go over is refused
//   - every call is logged in ai_calls (size, tokens, estimated cost, outcome), never the prompt itself
// With any of the required settings missing, the proxy is off and the app uses its rule-based fallbacks.
import Anthropic from '@anthropic-ai/sdk';

export interface Env {
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_BASE_URL?: string; // tests point this at a stub
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  AI_DAILY_BUDGET_USD?: string;
  AI_MODEL?: string;
  /** the model for simple jobs and for the hardest ones (#413); each falls back to AI_MODEL */
  AI_MODEL_SIMPLE?: string;
  AI_MODEL_DEEP?: string;
  /** the client portal assistant's daily budgets, per client user and per client (#417) */
  AI_PORTAL_USER_DAILY_USD?: string;
  AI_PORTAL_CLIENT_DAILY_USD?: string;
}

export const MODEL = 'claude-opus-5-5';
// List prices in millionths of a dollar per token, input and output (#413). The cost in the log is an estimate at the
// price of the model asked for; a call served by a fallback model is still counted at it. A model not listed here is
// counted at the dearest listed price, so a budget is never under-reserved.
const PRICES: Record<string, [number, number]> = {
  'claude-fable-5-2': [8, 40],
  'claude-opus-5-5': [4, 20],
  'claude-opus-5': [5, 25],
  'claude-sonnet-5-5': [2, 10],
  'claude-sonnet-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};
const DEAREST: [number, number] = [8, 40];
/** Haiku 5.5 costs more for a prompt over 100,000 tokens. */
const LONG_PROMPT: Record<string, [number, number]> = { 'claude-haiku-5-5': [0.5, 2.5] };
export function costOf(model: string, inputTokens: number, outputTokens: number): number {
  const [i, o] = (inputTokens > 100_000 && LONG_PROMPT[model]) || PRICES[model] || DEAREST;
  return Math.ceil(inputTokens * i + outputTokens * o);
}

/** How hard a job is, which decides its model and effort (#413). Simple: classify, extract, a short rewrite. Default:
 *  drafts and summaries. Complex: ops plans and Evolution. */
export type Tier = 'simple' | 'default' | 'complex';
export const TIERS: readonly Tier[] = ['simple', 'default', 'complex'];
/** The model for a tier from the settings: AI_MODEL_SIMPLE and AI_MODEL_DEEP, each falling back to AI_MODEL, then to
 *  MODEL. With neither set, every tier uses the same model, as before. */
export function modelFor(env: Pick<Env, 'AI_MODEL' | 'AI_MODEL_SIMPLE' | 'AI_MODEL_DEEP'>, tier: Tier = 'default'): string {
  const base = env.AI_MODEL || MODEL;
  return tier === 'simple' ? env.AI_MODEL_SIMPLE || base : tier === 'complex' ? env.AI_MODEL_DEEP || base : base;
}
/** Server-side fallback on a refusal exists for these models only (not Haiku). */
export const hasServerFallback = (model: string) => /^claude-(opus-5|sonnet-5-5|fable-5|mythos-5)/.test(model);
const EFFORT: Record<Tier, 'low' | 'medium' | 'high'> = { simple: 'low', default: 'medium', complex: 'high' };
const MAX_PROMPT_CHARS = 400_000;
const MAX_IMAGES = 20;
const MAX_IMAGE_BASE64 = 7_000_000; // about 5 MB of image
// all images together: stays well under the Claude API's 32 MB request limit, with room for the prompt
const MAX_IMAGES_BASE64 = 20_000_000;
const MAX_OUTPUT_TOKENS = 32_000;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;

export interface AiRequest {
  kind: 'text' | 'json';
  prompt: string;
  tier?: Tier;
  maxTokens?: number;
  images?: { mediaType: string; data: string }[];
  teamId?: string;
}

const JSON_SYSTEM =
  'Reply with one JSON value and nothing else: no prose before or after it, no markdown code fence. Follow the shape the request asks for exactly.';
const TEXT_SYSTEM = 'Follow the request exactly. Use only the facts it gives; do not invent numbers, names or causes.';

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
/** Keys never travel back to the browser, even inside an upstream error message (#487). */
export const redact = (s: string) => s.replace(/sk-(?:ant-|or-)?[A-Za-z0-9_-]{16,}/g, '[redacted]').replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[redacted]');
const fail = (status: number, code: string, message = code) => reply(status, { code, message: redact(message) });

export const enabled = (env: Env) => !!(env.ANTHROPIC_API_KEY && env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY && env.SUPABASE_SERVICE_ROLE_KEY);

/** The most a call could cost, used to reserve budget before it runs. */
export function maxCost(req: Pick<AiRequest, 'prompt' | 'images' | 'maxTokens'>, model = MODEL): number {
  const inputTokens = Math.ceil(req.prompt.length / 3) + (req.images?.length ?? 0) * 1600 + 200;
  return costOf(model, inputTokens, req.maxTokens ?? 16_000);
}

export function validate(body: unknown): AiRequest | string {
  const b = body as Partial<AiRequest> | null;
  if (!b || (b.kind !== 'text' && b.kind !== 'json')) return 'kind must be text or json';
  if (typeof b.prompt !== 'string' || !b.prompt.trim()) return 'prompt is required';
  if (b.prompt.length > MAX_PROMPT_CHARS) return 'prompt_too_large';
  if (b.tier != null && !TIERS.includes(b.tier)) return 'tier must be simple, default or complex';
  if (b.maxTokens != null && !(Number.isInteger(b.maxTokens) && b.maxTokens > 0 && b.maxTokens <= MAX_OUTPUT_TOKENS)) return `maxTokens must be 1 to ${MAX_OUTPUT_TOKENS}`;
  if (b.images != null) {
    if (!Array.isArray(b.images) || b.images.length > MAX_IMAGES) return `at most ${MAX_IMAGES} images`;
    for (const i of b.images) {
      if (!IMAGE_TYPES.includes(i?.mediaType as (typeof IMAGE_TYPES)[number]) || typeof i.data !== 'string') return 'image_rejected';
      if (i.data.length > MAX_IMAGE_BASE64) return 'image_rejected';
    }
    if (b.images.reduce((n, i) => n + i.data.length, 0) > MAX_IMAGES_BASE64) return 'prompt_too_large';
  }
  if (b.teamId != null && typeof b.teamId !== 'string') return 'teamId must be a string';
  return { kind: b.kind, prompt: b.prompt, tier: b.tier ?? 'default', maxTokens: b.maxTokens, images: b.images ?? [], teamId: b.teamId };
}

/** Reads one JSON value out of a model reply, tolerating a code fence or stray text around it. */
export function parseJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(t);
  } catch {
    const start = t.search(/[[{]/);
    const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
    if (start < 0 || end <= start) throw new Error('no JSON in reply');
    return JSON.parse(t.slice(start, end + 1));
  }
}

export interface ClaudeResult {
  status: 'ok' | 'refused';
  text: string;
  input_tokens: number;
  output_tokens: number;
  /** estimated, in millionths of a dollar */
  cost: number;
}
/** One Claude call, streamed so a long answer (up to 32,000 tokens) cannot hit an HTTP timeout. Shared by the
 *  proxy and the scheduled worker (server/worker). Throws the SDK's errors; budgets and logging are the caller's. */
export async function callClaude(env: Env, req: AiRequest, model: string, signal?: AbortSignal): Promise<ClaudeResult> {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL, maxRetries: 2 });
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    ...(req.images ?? []).map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.mediaType as (typeof IMAGE_TYPES)[number], data: i.data } })),
    { type: 'text' as const, text: req.prompt },
  ];
  const stream = client.beta.messages.stream(
      {
        model,
        max_tokens: req.maxTokens ?? 16_000,
        ...(hasServerFallback(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
        output_config: { effort: EFFORT[req.tier ?? 'default'] },
        system: req.kind === 'json' ? JSON_SYSTEM : TEXT_SYSTEM,
        messages: [{ role: 'user', content }],
      },
      { signal },
    );
  let msg: Anthropic.Beta.BetaMessage;
  try {
    msg = await stream.finalMessage();
  } catch (e) {
    // a call that stops part way (the page closed, the connection dropped) has still used tokens: say how many (#6)
    const u = stream.currentMessage?.usage;
    if (u && e && typeof e === 'object') (e as { usage?: unknown }).usage = partialUsage(u, model);
    throw e;
  }
  const input_tokens = msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0);
  const output_tokens = msg.usage.output_tokens;
  const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  return { status: msg.stop_reason === 'refusal' ? 'refused' : 'ok', text, input_tokens, output_tokens, cost: costOf(model, input_tokens, output_tokens) };
}

/** Tokens and cost of a call that did not finish, from the last usage the stream reported. */
export function partialUsage(u: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }, model = MODEL) {
  const input_tokens = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  const output_tokens = u.output_tokens ?? 0;
  return { input_tokens, output_tokens, cost: costOf(model, input_tokens, output_tokens) };
}
/** What a failed call cost: the tokens it used before it stopped, when the stream said; nothing otherwise. */
export const failedUsage = (e: unknown) => {
  const u = (e as { usage?: ReturnType<typeof partialUsage> } | null)?.usage;
  return u ? { input_tokens: u.input_tokens, output_tokens: u.output_tokens, cost_micro_usd: u.cost } : { cost_micro_usd: 0 };
};

// ---------- Supabase, through its REST API ----------
export async function supa(env: Env, path: string, init: RequestInit & { asUser?: string } = {}) {
  const { asUser, ...rest } = init;
  const key = asUser ? env.SUPABASE_PUBLISHABLE_KEY! : env.SUPABASE_SERVICE_ROLE_KEY!;
  return fetch(`${env.SUPABASE_URL}${path}`, {
    ...rest,
    headers: { apikey: key, authorization: `Bearer ${asUser ?? key}`, 'content-type': 'application/json', ...(rest.headers ?? {}) },
  });
}

export async function signedInUser(env: Env, token: string): Promise<string | null> {
  const r = await supa(env, '/auth/v1/user', { asUser: token });
  if (!r.ok) return null;
  const u = (await r.json()) as { id?: string };
  return u.id ?? null;
}

async function teamOf(env: Env, userId: string, wanted?: string): Promise<string | null> {
  const r = await supa(env, `/rest/v1/memberships?select=team_id&user_id=eq.${encodeURIComponent(userId)}`);
  if (!r.ok) throw new Error(`memberships ${r.status}`);
  const rows = (await r.json()) as { team_id: string }[];
  if (wanted) return rows.some((m) => m.team_id === wanted) ? wanted : null;
  return rows[0]?.team_id ?? null;
}

export async function spentToday(env: Env, userId: string, now: Date): Promise<number> {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const r = await supa(env, `/rest/v1/ai_calls?select=cost_micro_usd&user_id=eq.${encodeURIComponent(userId)}&at=gte.${encodeURIComponent(day)}`);
  if (!r.ok) throw new Error(`ai_calls ${r.status}`);
  return ((await r.json()) as { cost_micro_usd: number }[]).reduce((s, x) => s + Number(x.cost_micro_usd), 0);
}

export async function logCall(env: Env, row: Record<string, unknown>): Promise<string> {
  const r = await supa(env, '/rest/v1/ai_calls', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify(row) });
  if (!r.ok) throw new Error(`ai_calls insert ${r.status}`);
  return ((await r.json()) as { id: string }[])[0].id;
}

export async function settle(env: Env, id: string, patch: Record<string, unknown>) {
  await supa(env, `/rest/v1/ai_calls?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

/** Drop a reservation for a call that was refused before Claude was asked (the daily budget was used up).
 *  It is not a call, so it must not be counted as a failed one: the monitor's errorsLastHour (#266) reads
 *  status 'error' as Claude failing. */
export async function release(env: Env, id: string) {
  await supa(env, `/rest/v1/ai_calls?id=eq.${id}`, { method: 'DELETE' });
}

// ---------- the handler ----------
/** Settings as pasted into a dashboard: no stray spaces or newlines, no trailing slash on the URL. */
export const clean = (env: Env): Env => {
  const t = (v?: string) => v?.trim() || undefined;
  return {
    ...env,
    ANTHROPIC_API_KEY: t(env.ANTHROPIC_API_KEY),
    SUPABASE_URL: t(env.SUPABASE_URL)?.replace(/\/+$/, ''),
    SUPABASE_PUBLISHABLE_KEY: t(env.SUPABASE_PUBLISHABLE_KEY),
    SUPABASE_SERVICE_ROLE_KEY: t(env.SUPABASE_SERVICE_ROLE_KEY),
  };
};

/** Never throws: a failure in any step comes back as JSON naming the step (and an HTTP status from
 *  Supabase where there is one), never a key or a prompt. */
export async function handle(request: Request, rawEnv: Env, now = new Date()): Promise<Response> {
  const at = { step: 'start' };
  try {
    return await run(request, clean(rawEnv), now, at);
  } catch (e) {
    const detail = String((e as Error)?.message ?? e).replace(/(sb_[a-z]+_|eyJ)[A-Za-z0-9._-]+/g, '[key]').slice(0, 200);
    return fail(502, 'proxy_error', `The Claude proxy failed at "${at.step}": ${detail}`);
  }
}

async function run(request: Request, env: Env, now: Date, at: { step: string }): Promise<Response> {
  if (request.method === 'GET') {
    const base = { enabled: enabled(env), images: true, model: modelFor(env), models: Object.fromEntries(TIERS.map((t) => [t, modelFor(env, t)])) };
    // ?health=1 (the uptime monitor, #108): how many calls failed in the last hour; a count, no team data
    if (new URL(request.url).searchParams.get('health') !== '1' || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return reply(200, base);
    const since = new Date(now.getTime() - 3600_000).toISOString();
    const r = await supa(env, `/rest/v1/ai_calls?select=status&at=gte.${encodeURIComponent(since)}&limit=1000`);
    if (!r.ok) return reply(503, { ...base, reason: `ai_calls ${r.status}` });
    const rows = (await r.json()) as { status: string }[];
    return reply(200, { ...base, callsLastHour: rows.length, errorsLastHour: rows.filter((x) => x.status === 'error').length });
  }
  if (request.method !== 'POST') return fail(405, 'method_not_allowed');
  if (!enabled(env)) return fail(503, 'unavailable', 'The Claude proxy is switched off.');

  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return fail(401, 'session_expired', 'Sign in first.');
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail(400, 'bad_request', 'The request was not JSON.');
  }
  const req = validate(body);
  if (typeof req === 'string') return fail(req === 'prompt_too_large' ? 413 : 400, req === 'prompt_too_large' || req === 'image_rejected' ? req : 'bad_request', req);

  at.step = 'checking sign-in';
  const userId = await signedInUser(env, token);
  if (!userId) return fail(401, 'session_expired', 'Your sign-in has expired. Sign in again.');
  at.step = 'checking team';
  const teamId = await teamOf(env, userId, req.teamId);
  if (!teamId) return fail(403, 'not_granted', 'You are not on a team.');

  const model = modelFor(env, req.tier);
  const limit = Math.round(Number(env.AI_DAILY_BUDGET_USD ?? '5') * 1e6);
  const reserve = maxCost(req, model);
  // Reserve first, then count: two calls at once both see each other's reservation, so neither slips past.
  at.step = 'writing the call log';
  const id = await logCall(env, {
    team_id: teamId, user_id: userId, kind: req.kind, tier: req.tier, model,
    prompt_chars: req.prompt.length, images: req.images?.length ?? 0, status: 'reserved', cost_micro_usd: reserve,
  });
  at.step = 'checking the budget';
  if ((await spentToday(env, userId, now)) > limit) {
    await release(env, id);
    return fail(429, 'budget_exceeded', 'Today’s Claude budget for your account is used up.');
  }

  at.step = 'calling Claude';
  try {
    const r = await callClaude(env, req, model, request.signal);
    const usage = { input_tokens: r.input_tokens, output_tokens: r.output_tokens };
    const cost = r.cost;
    if (r.status === 'refused') {
      await settle(env, id, { status: 'refused', ...usage, cost_micro_usd: cost });
      return fail(422, 'refused', 'Claude declined to process this content.');
    }
    await settle(env, id, { status: 'ok', ...usage, cost_micro_usd: cost });
    const text = r.text;
    if (req.kind === 'text') return reply(200, { text });
    try {
      return reply(200, { json: parseJson(text) });
    } catch {
      return fail(422, 'invalid_json', 'The answer could not be read as structured data.');
    }
  } catch (e) {
    await settle(env, id, { status: 'error', ...failedUsage(e) }).catch(() => {});
    if (e instanceof Anthropic.APIUserAbortError) return fail(499, 'cancelled');
    if (e instanceof Anthropic.RateLimitError) return fail(429, 'rate_limited', 'Claude is busy just now. Try again in a little while.');
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return fail(503, 'unavailable', 'The proxy’s Claude key was refused.');
    // the browser goes by the code; upstream messages and internal errors stay on the server (#487)
    if (e instanceof Anthropic.BadRequestError) return /too long|too many tokens|prompt is too/i.test(e.message) ? fail(400, 'prompt_too_large', 'The request is too long for Claude.') : fail(400, 'upstream_error', 'Claude refused the request.');
    if (e instanceof Anthropic.APIError) return fail(502, 'upstream_error', `Claude API error ${e.status ?? ''}`.trim());
    return fail(502, 'upstream_error', 'The Claude call failed.');
  }
}
