// The Claude proxy (server/ai, issue #9) in the shape of the artifact's `sample` capability, so every AI
// feature in src/kernel/ai.ts runs unchanged in the standalone app: sample(prompt) -> { text },
// sample.json(prompt) -> parsed JSON, sample.limits() -> { images }. The browser holds no Claude key; it
// sends the user's sign-in token, and the server checks it, the budget and the team.
/* eslint-disable @typescript-eslint/no-explicit-any */

export interface SampleOpts {
  modelTier?: 'quick' | 'simple' | 'default' | 'complex' | string;
  maxTokens?: number;
  signal?: AbortSignal;
  images?: Blob[];
  cache?: boolean;
}

export interface SampleLike {
  (prompt: string, opts?: SampleOpts): Promise<{ text: string }>;
  json: (prompt: string, opts?: SampleOpts) => Promise<any>;
  limits: () => Promise<{ images: boolean }>;
}

async function toBase64(b: Blob): Promise<{ mediaType: string; data: string }> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { mediaType: b.type || 'image/png', data: btoa(s) };
}

/**
 * A function that resolves to a sample-like object when the proxy is switched on, else to null (so the
 * app uses its rule-based fallbacks). `token` returns the current sign-in token.
 */
export function claudeProxy(token: () => Promise<string | null>, teamId: string, url = '/api/ai'): () => Promise<SampleLike | null> {
  const call = async (kind: 'text' | 'json', prompt: string, opts: SampleOpts = {}) => {
    const t = await token();
    if (!t) throw { code: 'session_expired' };
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        signal: opts.signal,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` },
        body: JSON.stringify({
          kind,
          prompt,
          teamId,
          // the artifact's 'quick' is the proxy's 'simple' (#413): a cheaper model when AI_MODEL_SIMPLE is set
          tier: opts.modelTier === 'complex' ? 'complex' : opts.modelTier === 'quick' || opts.modelTier === 'simple' ? 'simple' : 'default',
          maxTokens: opts.maxTokens,
          images: opts.images?.length ? await Promise.all(opts.images.map(toBase64)) : undefined,
        }),
      });
    } catch (e: any) {
      throw { code: e?.name === 'AbortError' ? 'cancelled' : 'unavailable' };
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw { code: body?.code ?? 'upstream_error', message: body?.message };
    return body;
  };
  return async () => {
    try {
      const r = await fetch(url, { method: 'GET' });
      const s = await r.json();
      if (!s?.enabled) return null;
    } catch {
      return null;
    }
    const sample = (async (prompt: string, opts?: SampleOpts) => ({ text: String((await call('text', prompt, opts)).text ?? '') })) as SampleLike;
    sample.json = async (prompt, opts) => (await call('json', prompt, opts)).json;
    sample.limits = async () => ({ images: true });
    return sample;
  };
}
