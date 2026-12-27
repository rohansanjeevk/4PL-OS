// The Content-Security-Policy breaks nothing (#487). Serves the standalone build (pnpm build) with the headers it
// writes to dist/_headers, the policy ENFORCED, and walks the app and the link pages: any request or script the
// policy would block fails the test. Runs only when CSP_DIST points at the build (the Security workflow's
// "Content-Security-Policy" job); the browser-test job, which has only the artifact folder, skips it.
//   pnpm build && CSP_DIST=dist pnpm exec playwright test tests/browser/csp.spec.ts
import { test, expect, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { AddressInfo } from 'node:net';
import { ALLOWED_HOSTS } from '../../scripts/bundle-hosts.mjs';
import { WITH_3D } from './fixtures';

test.use(WITH_3D);

const DIST = process.env.CSP_DIST ? resolve(process.env.CSP_DIST) : '';
test.skip(!DIST || !existsSync(join(DIST, '_headers')), 'set CSP_DIST to a standalone build (pnpm build) to run');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
  '.gz': 'application/gzip',
};

/** The headers of the `/*` block in dist/_headers, the policy enforced (it may ship report-only). */
function headers(): Record<string, string> {
  const lines = readFileSync(join(DIST, '_headers'), 'utf8').split('\n');
  const out: Record<string, string> = {};
  let inAll = false;
  for (const l of lines) {
    if (/^\S/.test(l)) inAll = l.trim() === '/*';
    else if (inAll && l.trim()) {
      const i = l.indexOf(':');
      out[l.slice(0, i).trim()] = l.slice(i + 1).trim();
    }
  }
  const csp = out['Content-Security-Policy'] ?? out['Content-Security-Policy-Report-Only'];
  delete out['Content-Security-Policy-Report-Only'];
  delete out['Strict-Transport-Security'];
  // the test server is plain http on 127.0.0.1; on Cloudflare everything is https already
  out['Content-Security-Policy'] = csp.replace(/;\s*upgrade-insecure-requests/, '');
  return out;
}

async function serveDist() {
  const h = headers();
  const server = createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (path === '/') path = '/index.html';
    const file = normalize(join(DIST, path));
    if (!(file + sep).startsWith(DIST + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { ...h, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  // close() ends open connections too: server.close() alone waits for the still-open page's keep-alive sockets, and
  // the last test then hung until the test timeout (#799)
  const close = () =>
    new Promise<void>((d) => {
      server.close(() => d());
      server.closeAllConnections();
    });
  return { url, csp: h['Content-Security-Policy'], close };
}

/** Every policy violation the page reports, from the page's own event and from the console (workers too). */
async function watch(page: Page, origin: string) {
  const seen: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy|Content-Security-Policy/i.test(m.text())) seen.push(`console: ${m.text().slice(0, 400)}`);
  });
  page.on('pageerror', (e) => {
    if (/Content Security Policy|EvalError|unsafe-eval/i.test(String(e))) seen.push(`page: ${String(e).slice(0, 400)}`);
  });
  await page.exposeFunction('__cspViolation', (s: string) => seen.push(s));
  await page.addInitScript(() => {
    (window as unknown as { __GLOBE_STATIC: boolean }).__GLOBE_STATIC = true;
    document.addEventListener('securitypolicyviolation', (e) =>
      (window as unknown as { __cspViolation: (s: string) => void }).__cspViolation(`${e.violatedDirective} blocked ${e.blockedURI} (${e.sourceFile}:${e.lineNumber})`),
    );
  });
  // outside hosts the app is allowed to use answer empty; nothing reaches the network
  await page.route(/^https?:\/\//, (route) => {
    const u = route.request().url();
    if (u.startsWith(origin)) return route.continue();
    if (ALLOWED_HOSTS.includes(new URL(u).hostname)) return route.fulfill({ status: 200, contentType: route.request().resourceType() === 'stylesheet' ? 'text/css' : 'text/plain', body: '' });
    return route.abort();
  });
  return seen;
}

const ROUTES = ['tower', 'mywork', 'globe', 'radar', 'twin', 'ops', 'shipments', 'exceptions', 'intake', 'network', 'data', 'orders', 'audit', 'analytics', 'evolution'];

test('the app works with the policy enforced', async ({ page }) => {
  test.setTimeout(300_000);
  const site = await serveDist();
  expect(site.csp, 'the build writes a policy').toContain("script-src 'self'");
  const seen = await watch(page, site.url);
  await page.goto(site.url);
  await expect(page.locator('main')).toBeVisible();
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(page.getByRole('button', { name: 'Generate 100 simulated shipments' })).toBeHidden({ timeout: 90_000 });
  for (const r of ROUTES) {
    await page.evaluate((h) => (location.hash = h), r);
    await expect(page.locator('main'), `#${r} shows something`).not.toBeEmpty();
    await page.waitForTimeout(800);
  }
  // DuckDB loads its engine from a blob: address and runs WebAssembly in a worker
  await page.evaluate(() => (location.hash = 'analytics'));
  const wb = page.getByRole('button', { name: 'Workbench', exact: true });
  if (await wb.isVisible()) {
    await wb.click();
    const view = page.locator('[aria-label="Workbench"].scroll-y');
    await view.getByLabel('Engine').getByRole('button', { name: 'DuckDB' }).click();
    await view.getByLabel('Query', { exact: true }).fill('select count(*) as n from shipments');
    await view.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(page.getByTestId('wb-result')).toContainText(/\d+ rows? in \d+ ms/, { timeout: 120_000 });
  }
  expect(seen, 'nothing the policy blocks').toEqual([]);
  await site.close();
});

test('the link pages work with the policy enforced', async ({ page }) => {
  const site = await serveDist();
  const seen = await watch(page, site.url);
  for (const p of ['act.html', 'pod.html', 'tender.html', 'track.html']) {
    await page.goto(`${site.url}${p}#t=${'a'.repeat(64)}`);
    await expect(page.locator('body')).not.toBeEmpty();
    await page.waitForTimeout(1500);
  }
  expect(seen, 'nothing the policy blocks').toEqual([]);
  await site.close();
});

test('the walk notices what the policy blocks', async ({ page }) => {
  const site = await serveDist();
  const seen = await watch(page, site.url);
  await page.goto(site.url);
  await expect(page.locator('main')).toBeVisible();
  // an inline script, as an injected one would be
  await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.__ran = true';
    document.head.appendChild(s);
  });
  await expect.poll(() => seen.length, { message: 'the blocked inline script is reported' }).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as unknown as { __ran?: boolean }).__ran)).toBeUndefined();
  await site.close();
});
