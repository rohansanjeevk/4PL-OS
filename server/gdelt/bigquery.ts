// A small BigQuery client over REST (#440): no Google SDK, so it runs unchanged in the Edge Function (Deno) and in
// Node. Two ways to authorise:
//   - production: a Google Cloud service account key (JSON), held as the Edge Function secret GDELT_GCP_KEY. A
//     short-lived token is made from it here (an RS256-signed JWT exchanged at Google's token endpoint).
//   - local testing: an access token from `gcloud auth print-access-token`, passed in by the caller.
// Every query can be a dry run (BigQuery estimates the bytes and runs nothing), and every real query carries
// maximumBytesBilled, so BigQuery itself refuses a query that would bill more than the cap instead of charging it.

export type BqParam =
  | { name: string; type: 'STRING' | 'INT64' | 'FLOAT64' | 'TIMESTAMP'; value: string | number }
  | { name: string; type: 'STRING_ARRAY'; value: string[] }
  | { name: string; type: 'STRUCT_ARRAY'; fields: Record<string, 'STRING' | 'FLOAT64' | 'INT64'>; value: Record<string, string | number>[] };

export interface BqResult {
  rows: Record<string, string | number | null>[];
  bytesProcessed: number;
  bytesBilled: number;
  /** a dry run returns no rows */
  dryRun: boolean;
}

export interface BigQuery {
  /** the Google Cloud project the jobs run in, and are billed to */
  project: string;
  query(sql: string, params: BqParam[], opts: { dryRun?: boolean; maxBytesBilled?: number; signal?: AbortSignal }): Promise<BqResult>;
}

type Fetch = typeof fetch;

/** The service account key fields used here. */
export interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  project_id: string;
  token_uri?: string;
}

/** The key from the secret's text, or an error that says what is wrong with it (never the key itself). */
export function parseKey(text: string | undefined): ServiceAccountKey | string {
  if (!text?.trim()) return 'no key set';
  let k: Partial<ServiceAccountKey> & { type?: string };
  try {
    k = JSON.parse(text);
  } catch {
    return 'the key is not valid JSON';
  }
  if (k.type && k.type !== 'service_account') return 'the key is not a service account key';
  if (!k.client_email || !k.private_key?.includes('PRIVATE KEY') || !k.project_id) return 'the key is missing client_email, private_key or project_id';
  return k as ServiceAccountKey;
}

const b64url = (b: Uint8Array | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : b;
  let s = '';
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** BigQuery's scope: running a query job needs it (read-only scopes cannot create jobs). */
export const BQ_SCOPE = 'https://www.googleapis.com/auth/bigquery';

/** A token source from a service account key; each token is reused until five minutes before it expires. */
export function serviceAccountToken(key: ServiceAccountKey, f: Fetch = fetch): () => Promise<string> {
  let cached: { token: string; until: number } | null = null;
  return async () => {
    if (cached && Date.now() < cached.until) return cached.token;
    const iat = Math.floor(Date.now() / 1000);
    const aud = key.token_uri ?? 'https://oauth2.googleapis.com/token';
    const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ iss: key.client_email, scope: BQ_SCOPE, aud, iat, exp: iat + 3600 }))}`;
    const pem = key.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
    const ck = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', ck, new TextEncoder().encode(unsigned)));
    const r = await f(aud, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }).toString() });
    if (!r.ok) throw new Error(`Google sign-in for the service account failed (${r.status})`);
    const j = (await r.json()) as { access_token: string; expires_in: number };
    cached = { token: j.access_token, until: Date.now() + (j.expires_in - 300) * 1000 };
    return j.access_token;
  };
}

function toParam(p: BqParam) {
  if (p.type === 'STRING_ARRAY') return { name: p.name, parameterType: { type: 'ARRAY', arrayType: { type: 'STRING' } }, parameterValue: { arrayValues: p.value.map((v) => ({ value: v })) } };
  if (p.type === 'STRUCT_ARRAY') {
    const names = Object.keys(p.fields);
    return {
      name: p.name,
      parameterType: { type: 'ARRAY', arrayType: { type: 'STRUCT', structTypes: names.map((n) => ({ name: n, type: { type: p.fields[n] } })) } },
      parameterValue: { arrayValues: p.value.map((row) => ({ structValues: Object.fromEntries(names.map((n) => [n, { value: String(row[n]) }])) })) },
    };
  }
  return { name: p.name, parameterType: { type: p.type }, parameterValue: { value: String(p.value) } };
}

interface QueryResponse {
  jobComplete?: boolean;
  jobReference?: { jobId: string; location?: string };
  schema?: { fields: { name: string; type: string }[] };
  rows?: { f: { v: string | null }[] }[];
  pageToken?: string;
  totalBytesProcessed?: string;
  totalBytesBilled?: string;
  error?: { message?: string; code?: number };
}

const NUMERIC = new Set(['INTEGER', 'INT64', 'FLOAT', 'FLOAT64', 'NUMERIC', 'BIGNUMERIC']);

/** BigQuery over REST. GDELT's public dataset is in the US multi-region, so jobs run there. */
export function bigQueryRest(opts: { project: string; token: () => Promise<string>; fetch?: Fetch; location?: string; maxRows?: number; waitMs?: number }): BigQuery {
  const f = opts.fetch ?? fetch;
  const location = opts.location ?? 'US';
  const base = `https://bigquery.googleapis.com/bigquery/v2/projects/${encodeURIComponent(opts.project)}`;
  const call = async (url: string, init: RequestInit, signal?: AbortSignal): Promise<QueryResponse> => {
    const r = await f(url, { ...init, signal, headers: { authorization: `Bearer ${await opts.token()}`, 'content-type': 'application/json' } });
    const j = (await r.json().catch(() => ({}))) as QueryResponse;
    if (!r.ok) throw new Error(`BigQuery ${r.status}: ${(j.error?.message ?? '').slice(0, 300)}`);
    return j;
  };
  return {
    project: opts.project,
    async query(sql, params, q) {
      const body = {
        query: sql,
        useLegacySql: false,
        parameterMode: 'NAMED',
        queryParameters: params.map(toParam),
        dryRun: !!q.dryRun,
        location,
        timeoutMs: 30_000,
        maxResults: 5000,
        ...(q.maxBytesBilled != null ? { maximumBytesBilled: String(Math.floor(q.maxBytesBilled)) } : {}),
      };
      let j = await call(`${base}/queries`, { method: 'POST', body: JSON.stringify(body) }, q.signal);
      if (q.dryRun) return { rows: [], bytesProcessed: Number(j.totalBytesProcessed ?? 0), bytesBilled: 0, dryRun: true };
      const jobId = j.jobReference?.jobId;
      const deadline = Date.now() + (opts.waitMs ?? 90_000);
      while (!j.jobComplete) {
        if (!jobId || Date.now() > deadline) throw new Error('BigQuery did not finish in time');
        j = await call(`${base}/queries/${encodeURIComponent(jobId)}?location=${location}&timeoutMs=20000&maxResults=5000`, { method: 'GET' }, q.signal);
      }
      const fields = j.schema?.fields ?? [];
      const rows: BqResult['rows'] = [];
      const add = (page: QueryResponse) => {
        for (const r of page.rows ?? []) rows.push(Object.fromEntries(fields.map((fd, i) => [fd.name, r.f[i]?.v == null ? null : NUMERIC.has(fd.type) ? Number(r.f[i].v) : String(r.f[i].v)])));
      };
      add(j);
      let token = j.pageToken;
      while (token && jobId && rows.length < (opts.maxRows ?? 20_000)) {
        const page = await call(`${base}/queries/${encodeURIComponent(jobId)}?location=${location}&maxResults=5000&pageToken=${encodeURIComponent(token)}`, { method: 'GET' }, q.signal);
        add(page);
        token = page.pageToken;
      }
      // the job's own statistics say what was billed (a query response may leave it out)
      let billed = j.totalBytesBilled;
      let processed = j.totalBytesProcessed;
      if (jobId) {
        const job = (await call(`${base}/jobs/${encodeURIComponent(jobId)}?location=${location}`, { method: 'GET' }, q.signal)) as unknown as { statistics?: { query?: { totalBytesBilled?: string; totalBytesProcessed?: string } } };
        billed = job.statistics?.query?.totalBytesBilled ?? billed;
        processed = job.statistics?.query?.totalBytesProcessed ?? processed;
      }
      return { rows, bytesProcessed: Number(processed ?? 0), bytesBilled: Number(billed ?? 0), dryRun: false };
    },
  };
}

/** The production client from the Edge Function secrets, or the reason there is none (the pass is then skipped). */
export function bigQueryFromEnv(env: { GDELT_GCP_KEY?: string; GDELT_GCP_PROJECT?: string }, f: Fetch = fetch): BigQuery | string {
  const key = parseKey(env.GDELT_GCP_KEY);
  if (typeof key === 'string') return `GDELT scan off: ${key} (GDELT_GCP_KEY)`;
  return bigQueryRest({ project: env.GDELT_GCP_PROJECT?.trim() || key.project_id, token: serviceAccountToken(key, f), fetch: f });
}
