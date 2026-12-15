// bundle.html is one self-contained file: opened on its own from an empty folder, it requests nothing
// but itself, inline data, and the few outside hosts listed in scripts/bundle-hosts.mjs.
import { test, expect } from '@playwright/test';
import { copyFileSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BUNDLE_PATH, prepare } from './fixtures';
import { ALLOWED_HOSTS } from '../../scripts/bundle-hosts.mjs';

test('opens alone from an empty folder and loads nothing beside it', async ({ page }) => {
  expect(existsSync(BUNDLE_PATH), `${BUNDLE_PATH} not found: run pnpm build:artifact first`).toBe(true);
  const dir = mkdtempSync(join(tmpdir(), 'bundle-'));
  const copy = join(dir, 'index.html');
  copyFileSync(BUNDLE_PATH, copy);
  const self = pathToFileURL(copy).href;

  const local: string[] = [];
  page.on('request', (r) => {
    const u = r.url();
    if (u.startsWith('file:') && u.split('#')[0] !== self) local.push(u);
  });
  const app = await prepare(page, self);
  await app.open();
  await page.goto(self + '#analytics');
  await expect(page.locator('main')).toBeVisible();
  await page.waitForTimeout(1500);

  expect(local, 'files requested next to the bundle (a chunk that was not inlined)').toEqual([]);
  const hosts = app.outside.map((u) => new URL(u).hostname);
  expect(hosts.filter((h) => !ALLOWED_HOSTS.includes(h)), 'outside hosts not on the allowed list').toEqual([]);
  expect(app.errors).toEqual([]);
});
