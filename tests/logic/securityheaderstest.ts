// The standalone build's security headers (scripts/security-headers.mjs, #487): the policy names only the
// Supabase project and tile bucket the build was configured with, and never a plain-http outside origin.
import { ok, done } from './_ok';
import { contentSecurityPolicy, ENFORCE_CSP, headersFile, supabaseOrigin, tilesOrigin } from '../../scripts/security-headers.mjs';

const directives = (csp: string) => new Map(csp.split('; ').map((d) => {
  const [name, ...values] = d.split(' ');
  return [name, new Set(values)] as const;
}));
const has = (csp: string, name: string, value: string) => directives(csp).get(name)?.has(value) ?? false;

ok('an https Supabase URL gives its origin, path and query dropped', supabaseOrigin('https://proj.example.co/rest/v1?x=1') === 'https://proj.example.co');
ok('missing, malformed and plain-http outside origins are refused', supabaseOrigin(undefined) === null && supabaseOrigin('not a url') === null && supabaseOrigin('http://proj.example.co') === null);
ok('a local http origin is allowed for development', supabaseOrigin('http://localhost:54321') === 'http://localhost:54321' && tilesOrigin('http://127.0.0.1:8080/tiles') === 'http://127.0.0.1:8080');

const bare = contentSecurityPolicy(null);
ok('with no backend, connect and image sources stay on this origin', has(bare, 'connect-src', "'self'") && directives(bare).get('connect-src')?.size === 2 && has(bare, 'img-src', "'self'"));
ok('scripts are own bundles plus WebAssembly, never inline or eval', has(bare, 'script-src', "'self'") && has(bare, 'script-src', "'wasm-unsafe-eval'") && !has(bare, 'script-src', "'unsafe-inline'") && !has(bare, 'script-src', "'unsafe-eval'"));
ok('framing, plugins, base and forms are closed', has(bare, 'frame-ancestors', "'none'") && has(bare, 'object-src', "'none'") && has(bare, 'base-uri', "'none'") && has(bare, 'form-action', "'self'"));

const full = contentSecurityPolicy('https://proj.example.co', 'https://tiles.example.co/bucket');
ok('the configured Supabase origin is reachable over https and wss', has(full, 'connect-src', 'https://proj.example.co') && has(full, 'connect-src', 'wss://proj.example.co') && has(full, 'img-src', 'https://proj.example.co'));
ok('the tile bucket origin joins connect and image sources only', has(full, 'connect-src', 'https://tiles.example.co') && has(full, 'img-src', 'https://tiles.example.co') && !has(full, 'script-src', 'https://tiles.example.co'));
ok('an unusable tile URL adds nothing', contentSecurityPolicy('https://proj.example.co', 'http://tiles.example.co') === contentSecurityPolicy('https://proj.example.co'));

const file = headersFile('https://proj.example.co');
const lines = new Set(file.split('\n').map((l) => l.trim()));
ok('the policy is enforced, not report-only', ENFORCE_CSP && [...lines].some((l) => l.startsWith('Content-Security-Policy: ')) && ![...lines].some((l) => l.startsWith('Content-Security-Policy-Report-Only:')));
ok('the hardening headers are all present', ['Strict-Transport-Security: max-age=63072000; includeSubDomains', 'X-Content-Type-Options: nosniff', 'X-Frame-Options: DENY', 'Referrer-Policy: no-referrer', 'Cross-Origin-Opener-Policy: same-origin', 'Cross-Origin-Resource-Policy: same-origin'].every((l) => lines.has(l)));
ok('camera is for this origin, location only on the delivery page', [...lines].some((l) => l.startsWith('Permissions-Policy: camera=(self)') && l.includes('geolocation=()')) && lines.has('Permissions-Policy: camera=(self), microphone=(), geolocation=(self), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()'));
ok('the backend config and delivery worker are never served stale', file.trimEnd().split('\n\n').filter((b) => b.endsWith('Cache-Control: no-cache')).length === 2);

done();
