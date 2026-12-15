// Smaller gaps: an SLA threshold changed and reset by the team, a saved view on Shipments, and a playbook
// step ticked beside an exception.
import { test, expect } from './fixtures';

test('SLA edit, saved view and playbook', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
      return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  const main = page.locator('main');

  // SLA
  await page.evaluate(() => (location.hash = 'data'));
  await main.getByRole('button', { name: 'Edit thresholds' }).click();
  await main.getByLabel('ocean etaDriftH').fill('36');
  await main.getByRole('table', { name: 'SLA thresholds by mode' }).getByRole('row').filter({ hasText: 'ocean' }).getByRole('button', { name: 'Save' }).click();
  await main.getByRole('button', { name: 'Done' }).click();
  const ocean = main.getByRole('table', { name: 'SLA thresholds by mode' }).getByRole('row').filter({ hasText: 'ocean' });
  await expect(ocean).toContainText('36h');
  await expect(ocean).toContainText('changed');
  await main.getByRole('button', { name: 'Edit thresholds' }).click();
  await main.getByRole('table', { name: 'SLA thresholds by mode' }).getByRole('row').filter({ hasText: 'ocean' }).getByRole('button', { name: 'Reset' }).click();
  await main.getByRole('button', { name: 'Done' }).click();
  await expect(ocean).toContainText('24h');
  await expect(ocean).toContainText('reset');

  // saved view
  await page.evaluate(() => (location.hash = 'shipments'));
  await main.getByLabel('Mode').selectOption('air');
  await main.getByRole('button', { name: 'Save view' }).click();
  await main.getByLabel('View name').fill('Air only');
  await main.getByRole('button', { name: 'Save', exact: true }).click();
  await main.getByRole('button', { name: 'Clear' }).click();
  await main.getByLabel('Saved views').selectOption('Air only');
  await expect(main.getByLabel('Mode')).toHaveValue('air');

  // playbook
  await page.evaluate(() => (location.hash = 'exceptions'));
  const pb = main.locator('section[aria-label="Playbook"]');
  await expect(pb).toContainText(/0 of \d+ done/);
  await pb.getByRole('checkbox').first().click();
  await expect(pb.getByRole('checkbox').first()).toBeChecked();
  await expect(pb).toContainText(/1 of \d+ done/);
  expect(app.errors).toEqual([]);
});
