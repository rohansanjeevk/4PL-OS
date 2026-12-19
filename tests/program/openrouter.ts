// A small OpenRouter client for the nightly test program (#519), with a hard cap on requests.
//
// Free models allow about 20 requests a minute, and 1,000 a day for a key that has bought credit (50 for one that never has), so every HTTP request counts against `maxCalls`,
// retries included, and calls are spaced out. A 429 that names the daily limit stops every later call. An empty
// reply (a reasoning model that spent its budget thinking) is asked again once with more room, as
// scripts/openrouter-ask.py found. The key is read by the caller from the environment and never printed.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SampleLike, SampleOpts } from '../../src/kernel/providers/claude-proxy';

export const API = 'https://openrouter.ai/api/v1';
export const FALLBACK = 'openrouter/free';

export interface CallRecord {
  suite: string;
  purpose: string;
  requested: string;
  /** the model that answered, as OpenRouter reports it */
  model?: string;
  provider?: string;
  status: number;
  ms: number;
  promptChars: number;
  replyChars: number;
  empty: boolean;
  error?: string;
  tokensIn?: number;
  tokensOut?: number;
}

export interface ClientOptions {
  key: string;
  model: string;
  maxCalls: number;
  /** shortest gap between two requests, ms (20 a minute is one every 3 s) */
  minGapMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** a request that takes longer is abandoned (and still counted) */
  timeoutMs?: number;
}

export interface Client {
  readonly calls: CallRecord[];
  used(): number;
  left(): number;
  /** why calls stopped early, if they did (the daily limit, or the cap) */
  stopped(): string | undefined;
  /** one prompt, the reply text, or null when the budget is spent or every try failed */
  text(prompt: string, o: { suite: string; purpose: string; maxTokens?: number; system?: string }): Promise<string | null>;
  /** the kernel's `sample` capability on top of this client, for src/kernel/ai.ts (setSampleProvider) */
  asSample(suite: string, purpose: string): SampleLike;
}

/** The first JSON object in a reply: code fences and prose around it are dropped. */
export function jsonFrom(text: string): any {
  const t = text.replace(/```(?:json)?/gi, '').trim();
  try {
    return JSON.parse(t);
  } catch {
    /* fall through */
  }
  const start = t.indexOf('{');
  if (start < 0) throw { code: 'invalid_json' };
  let depth = 0,
    inStr = false,
    esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try {
        return JSON.parse(t.slice(start, i + 1));
      } catch {
        throw { code: 'invalid_json' };
      }
    }
  }
  throw { code: 'invalid_json' };
}

/** Whether a 429's body says the day's free requests are used up (as opposed to a busy upstream model). */
export const dailyLimitHit = (body: any) => /per[- ]?day|daily/i.test(JSON.stringify(body?.error ?? body ?? '').slice(0, 2000));

export function openRouter(o: ClientOptions): Client {
  const calls: CallRecord[] = [];
  const doFetch = o.fetchImpl ?? fetch;
  const sleep = o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const gap = o.minGapMs ?? 3500;
  let last = 0;
  let stop: string | undefined;
  let model = o.model;

  const post = async (body: any): Promise<{ status: number; json: any; ms: number }> => {
    const wait = last + gap - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const t = Date.now();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 180_000);
    try {
      const res = await doFetch(`${API}/chat/completions`, {
        method: 'POST',
        signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${o.key}`, 'HTTP-Referer': 'https://github.com/rohansanjeevk/4PL-OS', 'X-Title': '4PL OS nightly test program' },
        body: JSON.stringify(body),
      });
      const raw = await res.text();
      let json: any = {};
      try {
        json = raw ? JSON.parse(raw) : {};
      } catch {
        json = { raw: raw.slice(0, 300) };
      }
      return { status: res.status, json, ms: Date.now() - t };
    } catch (e: any) {
      return { status: 0, json: { error: { message: e?.name === 'AbortError' ? 'timed out' : String(e?.message ?? e).slice(0, 200) } }, ms: Date.now() - t };
    } finally {
      clearTimeout(timer);
      last = Date.now();
    }
  };

  const client: Client = {
    calls,
    used: () => calls.length,
    left: () => Math.max(0, o.maxCalls - calls.length),
    stopped: () => stop,
    async text(prompt, { suite, purpose, maxTokens = 2000, system }) {
      let tokens = maxTokens;
      let busy = 0;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (stop) return null;
        if (calls.length >= o.maxCalls) {
          stop = `the night's cap of ${o.maxCalls} requests was reached`;
          return null;
        }
        const messages = system ? [{ role: 'system', content: system }, { role: 'user', content: prompt }] : [{ role: 'user', content: prompt }];
        const { status, json, ms } = await post({ model, messages, max_tokens: tokens, reasoning: { effort: 'low' } });
        const text = String(json?.choices?.[0]?.message?.content ?? '').trim();
        const rec: CallRecord = {
          suite,
          purpose,
          requested: model,
          model: json?.model,
          provider: json?.provider,
          status,
          ms,
          promptChars: prompt.length,
          replyChars: text.length,
          empty: status === 200 && !text,
          tokensIn: json?.usage?.prompt_tokens,
          tokensOut: json?.usage?.completion_tokens,
        };
        if (status !== 200) rec.error = String(json?.error?.message ?? json?.raw ?? `HTTP ${status}`).slice(0, 200);
        calls.push(rec);
        if (status === 200 && text) return text;
        if (status === 200) {
          // empty: room to think and answer
          tokens = Math.max(tokens, 8000);
          continue;
        }
        if (status === 429) {
          if (dailyLimitHit(json)) {
            stop = "the free key's daily limit was reached";
            return null;
          }
          busy++;
          const after = Number(json?.error?.metadata?.retry_after_seconds ?? 5);
          await sleep(Math.min(Number.isFinite(after) ? after : 5, 15) * 1000);
          if (busy >= 2 && model !== FALLBACK) model = FALLBACK; // the chosen model stays busy upstream: any free model
          continue;
        }
        if (status === 401 || status === 402 || status === 403) {
          stop = `OpenRouter refused the key (HTTP ${status})`;
          return null;
        }
        // 5xx, a timeout or a bad request: one more try, then give up on this prompt
        if (attempt >= 1) return null;
      }
      return null;
    },
    asSample(suite, purpose) {
      const run = async (prompt: string, opts: SampleOpts = {}) => {
        const text = await client.text(prompt, { suite, purpose, maxTokens: Math.max(opts.maxTokens ?? 2000, 2000) });
        if (text == null) throw { code: 'rate_limited' };
        return text;
      };
      const s = (async (prompt: string, opts?: SampleOpts) => ({ text: await run(prompt, opts) })) as SampleLike;
      s.json = async (prompt: string, opts?: SampleOpts) => jsonFrom(await run(`${prompt}\n\nReply with the JSON object only.`, opts));
      s.limits = async () => ({ images: false });
      return s;
    },
  };
  return client;
}

/** Which models answered, most used first, for the scorecard. */
export function modelsUsed(calls: CallRecord[]): { model: string; calls: number }[] {
  const n = new Map<string, number>();
  for (const c of calls) if (c.status === 200 && c.model) n.set(c.model, (n.get(c.model) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([model, calls]) => ({ model, calls }));
}
