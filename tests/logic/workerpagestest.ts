// The worker reads a collection in small pages and tries a page once more after a server error (#573), with
// fetch stubbed: no network.
import { ok, done } from './_ok';
import { restStore, DOCS_PAGE, setRetryMs } from '../../server/worker/edge';

setRetryMs(0);
const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_PUBLISHABLE_KEY: 'pub' } as never;
const real = globalThis.fetch;
const total = DOCS_PAGE * 2 + 37;
const run = async (fail: (call: number, from: number) => number | null) => {
  const ranges: string[] = [];
  let call = 0;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const range = (init.headers as Record<string, string>).range;
    ranges.push(range);
    const [from, to] = range.split('-').map(Number);
    const status = fail(call++, from);
    if (status) return new Response('{}', { status });
    const rows = Array.from({ length: Math.max(0, Math.min(to, total - 1) - from + 1) }, (_, i) => ({ id: `e${from + i}`, data: {} }));
    return new Response(JSON.stringify(rows), { status: 206 });
  }) as typeof fetch;
  try {
    return { docs: await restStore(env).docs('team', 'events'), ranges };
  } catch (e) {
    return { error: String(e), ranges };
  } finally {
    globalThis.fetch = real;
  }
};

const plain = await run(() => null);
ok('pages are small', DOCS_PAGE <= 250 && plain.ranges[0] === `0-${DOCS_PAGE - 1}`, plain.ranges[0]);
ok('every document is read once', 'docs' in plain && plain.docs!.length === total && new Set(plain.docs!.map((d) => d.id)).size === total);

const once = await run((call) => (call === 1 ? 500 : null));
ok('a page that fails once is read again', 'docs' in once && once.docs!.length === total, `${once.ranges.length} calls`);
ok('the retried page is the same page', once.ranges[1] === once.ranges[2]);

const twice = await run((_call, from) => (from === DOCS_PAGE ? 503 : null));
ok('a page that fails twice stops the read with the status', 'error' in twice && /events 503/.test(twice.error!), twice.error);

const client = await run((call) => (call === 0 ? 400 : null));
ok('a client error is not retried', 'error' in client && client.ranges.length === 1);
done();
