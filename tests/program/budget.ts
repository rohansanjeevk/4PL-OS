// The free OpenRouter requests the scheduled testing jobs share. The key allows 1,000 free-model requests a day
// (it has bought credit); the nightly program, the weekly format mining and the after-merge checks together keep
// under DAILY_SHARE of them, so the rest of the day stays free for other use. The count is OpenRouter's own
// (`free_model_daily_requests.used`, reset at midnight UTC), so manual runs and every job are counted alike, and no
// job needs to keep state. A job whose share is used up skips its AI part and says so; it does not fail.
//
// The key is sent only to OpenRouter and never printed.

export const DAILY_SHARE = 500;

export interface Allowance {
  /** requests this job may make now */
  budget: number;
  /** free-model requests the key has made today, when OpenRouter said */
  used: number | null;
  /** the key's daily free-model cap, when OpenRouter said */
  cap: number | null;
  /** why the job gets less than it asked for, or nothing */
  note: string;
}

/** What a job may spend: its own cap, cut to what is left of the shared daily allowance. Pure. */
export function allowance(want: number, used: number | null, cap: number | null, share = DAILY_SHARE): Allowance {
  const limit = Math.min(share, cap ?? share);
  if (used == null) return { budget: want, used, cap, note: 'OpenRouter did not say how many free requests are used today; the job keeps to its own cap' };
  const left = Math.max(0, limit - used);
  if (left <= 0) return { budget: 0, used, cap, note: `the testing jobs' daily allowance is used up (${used} of ${limit} free requests today)` };
  if (left < want) return { budget: left, used, cap, note: `${left} requests left of the testing jobs' ${limit} today (${used} used)` };
  return { budget: want, used, cap, note: `${used} of ${limit} free requests used today before this job` };
}

/** The key's free-model use today, from OpenRouter. Never throws: anything unreadable gives nulls. */
export async function freeUse(key: string, fetchImpl: typeof fetch = fetch): Promise<{ used: number | null; cap: number | null }> {
  try {
    const r = await fetchImpl('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return { used: null, cap: null };
    const d = ((await r.json()) as { data?: { free_model_daily_requests?: { used?: unknown; limit?: unknown } } }).data?.free_model_daily_requests;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
    return { used: num(d?.used), cap: num(d?.limit) };
  } catch {
    return { used: null, cap: null };
  }
}

/** Both steps: ask OpenRouter, then cut the job's cap. */
export async function shareFor(key: string, want: number, fetchImpl: typeof fetch = fetch): Promise<Allowance> {
  const u = await freeUse(key, fetchImpl);
  return allowance(want, u.used, u.cap);
}
