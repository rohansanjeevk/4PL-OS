// Security and privacy (#487): the pack is shown and downloads as one document that claims no certification; an admin
// switches AI off for one client and for every client, each change in the history; a contributor sees it read-only.
// The guard itself is tested in tests/logic/aiofftest.ts, the data map in tests/logic/securitypacktest.ts.
import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures';

test('security and privacy: the pack, AI off per client and for every client, read-only for a contributor', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open('data');
  const box = page.getByTestId('security-privacy');
  await expect(box).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('security-status')).toContainText('No certification is held');
  await expect(page.getByTestId('security-families')).toContainText('Proof of delivery');
  await expect(page.getByTestId('security-cert-plan')).toContainText('#392');

  // one client off, then every client off (each box changes once its event is recorded, so click, then check the state)
  const switches = page.getByTestId('ai-switches');
  await expect(switches.getByLabel('AI for Velo Auto Parts')).toBeEnabled();
  await switches.getByLabel('AI for Velo Auto Parts').click(); // the box changes once the event is recorded
  await expect(page.getByTestId('ai-state-VEL')).toHaveText('AI off');
  await expect(page.getByTestId('ai-state-KES')).toHaveText('AI on');
  await expect(page.getByTestId('ai-history')).toContainText('AI off for Velo Auto Parts');
  await expect(switches.getByLabel('AI for every client')).toBeEnabled();
  await switches.getByLabel('AI for every client').click(); // the box changes once the event is recorded
  await expect(page.getByTestId('ai-state-all')).toHaveText('AI off');
  await expect(page.getByTestId('ai-state-KES')).toHaveText('AI off (every client)');
  await expect(switches.getByLabel('AI for Kestrel Home Appliances')).toBeDisabled();

  // the download carries the settings and no claim of a certification
  const [file] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: 'Download the security pack' }).click()]);
  expect(file.suggestedFilename()).toBe('4pl-os-security-pack.md');
  const md = readFileSync(await file.path(), 'utf8');
  expect(md).toContain('# Security and privacy pack');
  expect(md).toContain('No certification is held, and no audit or penetration test has taken place.');
  expect(md).toContain('AI switched off for: every client.');
  expect(md).toContain('sandbox');
  expect(md).toContain('`CLIENT_AI_SET`');
  expect(md).toContain('Draft. Not legal advice.');

  // back on
  await expect(switches.getByLabel('AI for every client')).toBeEnabled();
  await switches.getByLabel('AI for every client').click(); // the box changes once the event is recorded
  await expect(page.getByTestId('ai-state-all')).toHaveText('AI on');
  await expect(switches.getByLabel('AI for Velo Auto Parts')).toBeEnabled();
  await switches.getByLabel('AI for Velo Auto Parts').click(); // the box changes once the event is recorded
  await expect(page.getByTestId('ai-state-VEL')).toHaveText('AI on');
  await expect(page.getByTestId('ai-history').locator('tr')).toHaveCount(4);

  // a contributor reads the same, read-only
  await page.getByRole('group', { name: 'See the app as' }).getByRole('button', { name: 'Contributor' }).click();
  await expect(box).toContainText('Only an admin can change these settings');
  await expect(switches.getByLabel('AI for Velo Auto Parts')).toBeDisabled();
  await page.getByRole('group', { name: 'See the app as' }).getByRole('button', { name: 'Admin' }).click();
  expect(app.errors).toEqual([]);
});
