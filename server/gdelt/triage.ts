// Sorting the GDELT matches with a free OpenRouter model (#736): each match is likely to affect freight, or set aside,
// with one plain line for the radar. Advice for the person who reviews the news (Radar → News to check); it confirms
// nothing and plans nothing.
//
// Off unless OPENROUTER_API_KEY is set as an Edge Function secret (the owner sets it). With no key, a spent day, a
// late or unusable reply, nothing is written and the screens keep the rules (`groupStories`, `guessImpact`).
//
// What leaves: only what is public about each article (headline words, source site, GDELT event code and tone), never
// the team's places, carriers or clients; a free provider may log prompts. What is read: ids of the matches recorded
// since the last scan window and of their sortings, then only the unsorted matches, a few dozen small documents.
import type { KernelEvent } from '../../src/kernel/types';
import { NEWS_AGG, TRIAGE_BATCH, triageFromReply, triagePrompt, type NewsSignal, type NewsTriage } from '../../src/kernel/worldnews';

export const OPENROUTER = 'https://openrouter.ai/api/v1';
/** OpenRouter's router over whichever free models are up: a named free model can be withdrawn without notice. */
export const TRIAGE_MODEL = 'openrouter/free';
/** At most this many requests a run: a free model can take most of a minute to answer, and the run has 90 s. */
export const TRIAGE_PER_RUN = 2;
/** No request once the key has made this many free requests today: the testing jobs keep to 500 of the key's 1,000,
 *  so this leaves room for them and for manual runs. */
export const TRIAGE_DAY_CEILING = 900;
/** Matches older than this are not sorted: the screen shows the last 7 days. */
export const TRIAGE_WINDOW_MS = 7 * 864e5;

/** A sorting's document id: its match's, with `_t`, so a repeated run cannot write a second one. */
export const triageDocId = (signalDocId: string) => `${signalDocId}_t`;

export interface TriageStore {
  /** ids of NEWS_SIGNAL documents recorded since `since`, and of NEWS_TRIAGED documents recorded since `since` */
  newsIds(since: number): Promise<{ signals: { team: string; id: string }[]; sorted: string[] }>;
  /** those documents in full */
  signalDocs(ids: string[]): Promise<{ team: string; id: string; event: KernelEvent & { signal: NewsSignal } }[]>;
  insertEvents(teamId: string, events: KernelEvent[]): Promise<void>;
}

export type FreeAsk = (prompt: string, signal: AbortSignal) => Promise<{ json: unknown; model: string }>;

export interface TriageOptions {
  ask: FreeAsk;
  /** today's free-model requests on the key, or null when OpenRouter does not say */
  usedToday: () => Promise<number | null>;
  perRun?: number;
}

export interface TriageOutcome {
  sorted: number;
  requests: number;
  note: string;
}

/** One pass: sort what is not sorted yet, within `leftMs`. Never throws. */
export async function triageNews(store: TriageStore, o: TriageOptions, now: number, leftMs: number): Promise<TriageOutcome> {
  const out: TriageOutcome = { sorted: 0, requests: 0, note: '' };
  try {
    const { signals, sorted } = await store.newsIds(now - TRIAGE_WINDOW_MS);
    const done = new Set(sorted);
    const todo = signals.filter((s) => !done.has(triageDocId(s.id)));
    if (!todo.length) return { ...out, note: 'News sorting: nothing new to sort' };
    if (leftMs < 25_000) return { ...out, note: `News sorting: ${todo.length} to sort, not enough time left in this run` };
    const used = await o.usedToday();
    if (used != null && used >= TRIAGE_DAY_CEILING) return { ...out, note: `News sorting: paused, ${used} free requests used today (stops at ${TRIAGE_DAY_CEILING})` };
    const perRun = o.perRun ?? TRIAGE_PER_RUN;
    const docs = await store.signalDocs(todo.slice(0, perRun * TRIAGE_BATCH).map((s) => s.id));
    const t0 = Date.now();
    for (let i = 0; i < docs.length && out.requests < perRun; i += TRIAGE_BATCH) {
      const left = leftMs - (Date.now() - t0) - 8_000;
      if (left < 15_000) break;
      const batch = docs.slice(i, i + TRIAGE_BATCH);
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), Math.min(left, 60_000));
      out.requests++;
      let got: NewsTriage[] = [];
      try {
        const r = await o.ask(triagePrompt(batch.map((d) => d.event.signal)), ctl.signal);
        got = triageFromReply(r.json, batch.map((d) => d.event.signal), r.model);
      } catch (e) {
        const msg = String((e as Error)?.message ?? e);
        out.note = `News sorting: ${/daily|per day|429/i.test(msg) ? 'the free model’s daily limit is reached' : ctl.signal.aborted ? 'the free model did not answer in time' : 'the free model’s answer could not be used'}; the rules apply`;
        break;
      } finally {
        clearTimeout(timer);
      }
      const byTeam = new Map<string, KernelEvent[]>();
      for (const t of got) {
        const d = batch.find((x) => `${x.event.signal.kind}:${x.event.signal.key}` === t.signal)!;
        const e = { id: `${d.event.id}_t`, aggregateId: NEWS_AGG, shipmentId: NEWS_AGG, occurredAt: now, recordedAt: now, source: 'system', actor: 'system', type: 'NEWS_TRIAGED', triage: t, ...(d.event.ws === 'live' ? { ws: 'live' } : {}) } as KernelEvent;
        byTeam.set(d.team, [...(byTeam.get(d.team) ?? []), e]);
      }
      for (const [team, evs] of byTeam) await store.insertEvents(team, evs);
      out.sorted += got.length;
    }
    const rest = todo.length - out.sorted;
    if (!out.note) out.note = `News sorting: ${out.sorted} matches sorted by the free model in ${out.requests} request${out.requests === 1 ? '' : 's'}${rest > 0 ? `, ${rest} left for later runs` : ''}`;
    return out;
  } catch (e) {
    return { ...out, note: `News sorting failed: ${String((e as Error)?.message ?? e).slice(0, 160)}` };
  }
}

/** The free model over OpenRouter, for the worker. The key goes only to OpenRouter and is never logged. */
export function openRouterAsk(key: string, model = TRIAGE_MODEL, fetchImpl: typeof fetch = fetch): FreeAsk {
  return async (prompt, signal) => {
    const r = await fetchImpl(`${OPENROUTER}/chat/completions`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'HTTP-Referer': 'https://github.com/rohansanjeevk/4PL-OS', 'X-Title': '4PL OS news sorting' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], max_tokens: 1500, temperature: 0 }),
    });
    const body = (await r.json().catch(() => ({}))) as { model?: string; choices?: { message?: { content?: string } }[]; error?: unknown };
    if (!r.ok) throw new Error(`openrouter ${r.status} ${JSON.stringify(body.error ?? '').slice(0, 120)}`);
    const text = body.choices?.[0]?.message?.content ?? '';
    const m = text.replace(/```[a-z]*\n?/gi, '').match(/\{[\s\S]*\}/);
    if (!m) throw new Error('no JSON in the reply');
    return { json: JSON.parse(m[0]), model: body.model ?? model };
  };
}

/** Today's free-model requests on the key. Never throws. */
export function openRouterUsed(key: string, fetchImpl: typeof fetch = fetch): () => Promise<number | null> {
  return async () => {
    try {
      const r = await fetchImpl(`${OPENROUTER}/key`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
      if (!r.ok) return null;
      const u = ((await r.json()) as { data?: { free_model_daily_requests?: { used?: unknown } } }).data?.free_model_daily_requests?.used;
      return typeof u === 'number' && Number.isFinite(u) ? u : null;
    } catch {
      return null;
    }
  };
}
