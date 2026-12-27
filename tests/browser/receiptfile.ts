// Saving a receipt from its dialog and checking it with the separate checker, for the receipt tests (#1383, #1451).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect } from './fixtures';

const save = async (page: Page) => {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save the file' }).click()]);
  return { name: d.suggestedFilename(), path: await d.path() };
};
const check = (path: string, digest: string) => execFileSync(process.execPath, ['tools/verify-receipt.mjs', path, digest], { encoding: 'utf8' });

/** Both copies of the receipt that is open, saved and checked: the full one passes with the digest shown, and so does the
 *  client's, which holds no amount. Returns what the checker said about the full one. */
export async function checkBothCopies(page: Page): Promise<string> {
  const dialog = page.getByRole('dialog', { name: /^Receipt/ });
  const digest = (await dialog.getByText(/^[0-9a-f]{64}$/).textContent())!;
  const full = await save(page);
  expect(full.name).toMatch(/^Receipt .+\.json$/);
  const said = check(full.path, digest); // throws where a check fails
  expect(said).toContain(digest);
  await dialog.getByRole('button', { name: 'Client’s copy' }).click();
  await expect(dialog).toContainText(/\d+ of \d+ lines left out/);
  await expect(dialog.getByLabel('Lines of the receipt')).toContainText('Left out of this copy. It holds internal amounts.');
  await expect(dialog.getByText(digest, { exact: true })).toBeVisible(); // the same digest for both copies
  const client = await save(page);
  expect(client.name).toContain('client copy');
  expect(check(client.path, digest)).toContain(digest);
  expect(readFileSync(client.path, 'utf8')).not.toMatch(/₹|Inr"/);
  return said;
}
