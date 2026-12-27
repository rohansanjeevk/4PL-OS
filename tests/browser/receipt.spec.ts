// A receipt for one proposal (#1383): opened from its card, saved, and checked by the separate checker with the digest the
// page shows; a client's copy leaves lines out and still passes. What must be left out is proved in tests/logic/receipttest.ts.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect, loadDemo } from './fixtures';

const save = async (page: Page) => {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save the file' }).click()]);
  return { name: d.suggestedFilename(), path: await d.path() };
};
const check = (path: string, digest: string) => execFileSync(process.execPath, ['tools/verify-receipt.mjs', path, digest], { encoding: 'utf8' });

test('receipt: opened from a proposal, saved, and checked without the app', async ({ app }) => {
  const { page } = app;
  test.setTimeout(150_000);
  await loadDemo(app);
  await app.open('ops');
  await page.getByRole('button', { name: /^Everyday work/ }).click();
  await page.getByRole('button', { name: /^Exceptions queue/ }).click();
  await page.getByRole('group', { name: 'Mode of Exceptions queue' }).getByRole('button', { name: 'Proposes' }).click();
  await expect(page.getByRole('region', { name: 'Changes to the agents' })).toContainText('Shadow to Proposes');
  await page.getByRole('button', { name: 'Look now' }).click();
  const waiting = page.getByRole('region', { name: 'Waiting for a person' });
  await waiting.getByRole('button', { name: /^Receipt/ }).first().click();

  const dialog = page.getByRole('dialog', { name: /^Receipt/ });
  const lines = dialog.getByLabel('Lines of the receipt');
  await expect(lines).toContainText('Practice data: everything here is simulated');
  await expect(lines).toContainText('Nobody has decided yet');
  await expect(dialog).toContainText('That the decision was a good one.');
  // a fact after the last seal could be changed unseen: the page says so, and seals it
  await dialog.getByRole('button', { name: 'Seal the history' }).click();
  await expect(dialog.getByRole('button', { name: 'Seal the history' })).toHaveCount(0, { timeout: 30_000 });
  await expect(lines).toContainText('The seal on the shipment’s history');

  const digest = (await dialog.getByText(/^[0-9a-f]{64}$/).textContent())!;
  const full = await save(page);
  expect(full.name).toMatch(/^Receipt .+\.json$/);
  expect(check(full.path, digest)).toContain(digest);

  await dialog.getByRole('button', { name: 'Client’s copy' }).click();
  await expect(dialog).toContainText(/\d+ of \d+ lines left out/);
  await expect(lines).toContainText('Left out of this copy. It holds internal amounts.');
  await expect(dialog.getByText(digest, { exact: true })).toBeVisible(); // the same digest for both copies
  const client = await save(page);
  expect(client.name).toContain('client copy');
  expect(check(client.path, digest)).toContain(digest);
  expect(readFileSync(client.path, 'utf8')).not.toMatch(/₹|Inr"/);

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
