// Data sharing (#545): an admin sees the terms per use and the anonymised preview, switches a use on and off, and each
// change is in the history; a contributor sees the same read-only. The consent and anonymiser rules are in
// tests/logic/datasharingtest.ts.
import { test, expect, loadDemo } from './fixtures';

test('data sharing: terms, preview, consent on and off in the history, read-only for a contributor', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('data');
  const box = page.getByTestId('data-sharing');
  await expect(box).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('sharing-discount')).toContainText('free for now');
  await expect(box).toContainText('No consent given yet');
  await expect(box).toContainText('Never shared');

  // simulated lane indices (#517): thresholds, methodology, licence and downloads, sandbox only
  const indices = page.getByTestId('data-indices');
  await expect(indices).toContainText('Lane rate and reliability indices');
  await expect(indices).toContainText('simulated');
  await expect(page.getByTestId('data-indices-table')).toContainText('West and central India');
  await expect(indices).toContainText('Methodology');
  await expect(indices.getByRole('button', { name: 'Download simulated CSV' })).toBeVisible();
  await expect(indices.getByRole('button', { name: 'Download simulated JSON' })).toBeVisible();
  await expect(indices).not.toContainText('East India');

  // the preview of the marketplace use: regions, simulated, no place names
  const market = page.getByTestId('sharing-use-marketplace');
  await expect(market).toContainText('What is shared');
  await market.getByRole('button', { name: /Show what would be shared/ }).click();
  const table = page.getByTestId('sharing-preview-marketplace');
  await expect(table).toBeVisible();
  await expect(market).toContainText('Simulated');
  await expect(table).not.toContainText('Nhava Sheva');
  await expect(table).toContainText('India');

  // switch it on, then off: two changes in the history
  await market.getByLabel('Marketplace matching').check();
  await box.getByRole('button', { name: /Agree to terms version .* and save/ }).click();
  await expect(box).toContainText('Saved.');
  await expect(page.getByTestId('sharing-history')).toContainText('Marketplace matching on');
  await expect(page.getByTestId('sharing-state-marketplace')).toHaveText('On');
  await market.getByLabel('Marketplace matching').uncheck();
  await box.getByRole('button', { name: /Agree to terms version .* and save/ }).click();
  await expect(page.getByTestId('sharing-history')).toContainText('Marketplace matching off');
  await expect(page.getByTestId('sharing-history').locator('tr')).toHaveCount(2);
  await expect(page.getByTestId('sharing-state-marketplace')).toHaveText('Off');

  // a contributor reads the same, read-only
  await page.getByRole('group', { name: 'See the app as' }).getByRole('button', { name: 'Contributor' }).click();
  await expect(box).toContainText('Only an admin can change these settings');
  await expect(market.getByLabel('Marketplace matching')).toBeDisabled();
  await expect(box.getByRole('button', { name: /Agree to terms version/ })).toHaveCount(0);
  await page.getByRole('group', { name: 'See the app as' }).getByRole('button', { name: 'Admin' }).click();
  expect(app.errors).toEqual([]);
});
