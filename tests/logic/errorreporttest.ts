// The page error reporter (#488, tested in #1012): only a standalone build with a backend reports, only the
// error's kind and message (plus build and a sanitised screen), each message once, at most five a page load,
// and reporting itself never fails the page. Browser globals and fetch are stubbed; nothing leaves the test.
import { ok, done } from './_ok';
import { installErrorReport, reportError } from '../../src/kernel/errorreport';

type Listener = (event: { error?: unknown; message?: string; reason?: unknown }) => void;
type Sent = { url: string; init: { method: string; headers: Record<string, string>; body: string; keepalive: boolean } };
const g = globalThis as { window?: unknown; document?: unknown; location?: unknown; fetch?: unknown };

const sent: Sent[] = [];
let fetchBehaviour: () => Promise<unknown> = () => Promise.resolve({});
g.fetch = (url: string, init: Sent['init']) => {
  sent.push({ url, init });
  return fetchBehaviour();
};
g.location = { hash: '#/shipments?x=<script>' };
const bodyOf = (i: number) => JSON.parse(sent[i].init.body) as { kind: string; message: string; build: string; screen: string };

reportError('error', 'before install');
ok('nothing is sent before install', sent.length === 0);

const listeners = new Map<string, Listener>();
const fakeWindow = (backend?: { supabaseUrl: string }) => ({
  ...(backend ? { __BACKEND: backend } : {}),
  addEventListener: (name: string, fn: Listener) => listeners.set(name, fn),
});
g.window = fakeWindow();
installErrorReport();
reportError('error', 'no backend');
ok('a build without a backend reports nothing and registers no listeners', sent.length === 0 && listeners.size === 0);

g.document = { querySelector: () => ({ content: 'build-123' }) };
g.window = fakeWindow({ supabaseUrl: 'https://example.supabase.co/' });
installErrorReport();
ok('install registers error and unhandledrejection listeners', listeners.has('error') && listeners.has('unhandledrejection'));

listeners.get('error')!({ error: new Error('boom'), message: 'ignored' });
ok('an error event posts to the errors endpoint, trailing slash stripped',
  sent.length === 1 && sent[0].url === 'https://example.supabase.co/functions/v1/errors', sent[0]?.url);
ok('the post carries only kind, message, build and a sanitised screen, kept alive',
  sent[0].init.method === 'POST' && sent[0].init.keepalive === true &&
  JSON.stringify(bodyOf(0)) === JSON.stringify({ kind: 'error', message: 'boom', build: 'build-123', screen: '/shipmentsxscript' }),
  sent[0].init.body);

reportError('render', 'boom');
reportError('error', '');
reportError('error', null);
ok('a message already sent, and empty messages, are dropped', sent.length === 1);

listeners.get('unhandledrejection')!({ reason: 'rejected thing' });
ok('a rejection is reported with its kind', sent.length === 2 && bodyOf(1).kind === 'rejection' && bodyOf(1).message === 'rejected thing');

reportError('error', 'x'.repeat(400), 'custom-screen');
ok('a long message is truncated and an explicit screen is used',
  sent.length === 3 && bodyOf(2).message.length === 300 && bodyOf(2).screen === 'custom-screen');

fetchBehaviour = () => Promise.reject(new Error('network down'));
reportError('error', 'fourth');
fetchBehaviour = () => { throw new Error('fetch exploded'); };
let threw = false;
try { reportError('error', 'fifth'); } catch { threw = true; }
ok('a failing fetch never throws back into the page', !threw && sent.length === 5);

reportError('error', 'sixth');
ok('at most five reports a page load', sent.length === 5);

g.window = fakeWindow({ supabaseUrl: 'https://other.example.co' });
installErrorReport();
ok('a second install is a no-op', listeners.size === 2 && sent.length === 5);

delete g.window;
delete g.document;
delete g.location;
delete g.fetch;
done();
