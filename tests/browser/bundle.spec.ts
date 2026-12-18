// The artifact folder (#309) stands on its own: served under a sub-path as Claude serves it, it requests only
// its own files (by relative paths), inline data and the few outside hosts in scripts/bundle-hosts.mjs.
// The first screen loads a small part of the app; other screens' files arrive when they are opened.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ARTIFACT_DIR } from './fixtures';
import { ALLOWED_HOSTS } from '../../scripts/bundle-hosts.mjs';

test('the folder stands alone, and screens load their own files when opened', async ({ app, site }) => {
  const { page } = app;
  const own: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (r.url().startsWith(site.url)) own.push(u.pathname.slice('/app/'.length));
  });
  await app.open();
  await page.waitForTimeout(1000);
  const first = new Set(own);
  const bytes = [...first].filter((f) => f.endsWith('.js')).reduce((a, f) => a + statSync(join(ARTIFACT_DIR, f)).size, 0);
  expect(bytes, 'script the first screen downloads').toBeLessThan(2_000_000);

  await page.goto(site.url + 'index.html#analytics');
  await expect(page.getByRole('button', { name: 'What changed', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  expect(own.some((f) => !first.has(f) && /^Analytics\.[0-9a-f]+\.js$/.test(f)), 'the analytics screen came in its own file').toBe(true);

  const outside = site.requests.filter((p) => !p.startsWith('/app/'));
  expect(outside, 'requests outside the folder (a reference that is not relative)').toEqual([]);
  const hosts = app.outside.map((u) => new URL(u).hostname);
  expect(hosts.filter((h) => !ALLOWED_HOSTS.includes(h)), 'outside hosts not on the allowed list').toEqual([]);
  expect(app.errors).toEqual([]);
});
