// The claims desk: a claim opened from an exception gathers evidence from the event log, runs its clocks
// from delivery, and records notice, filing and what was recovered.
import { test, expect } from './fixtures';

test('a claim opened from an exception, worked through to settlement', async ({ app }) => {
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
  await page.evaluate(() => (location.hash = 'exceptions'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Open a claim against the carrier' }).click();
  const dlg = page.getByRole('dialog', { name: 'Open a claim' });
  await expect(dlg).toContainText('Limits: notice');
  await expect(dlg.getByRole('button', { name: 'Open the claim' })).toBeDisabled();
  await dlg.getByLabel('Amount claimed').fill('1e999');
  await expect(dlg.getByRole('button', { name: 'Open the claim' })).toBeDisabled();
  await dlg.getByLabel('Amount claimed').fill('25,000');
  await dlg.getByRole('button', { name: 'Open the claim' }).click();
  await expect(main).toContainText(/Claim CL\w+: open/);
  await main.getByRole('button', { name: 'Open the claims desk' }).click();
  await main.getByRole('button', { name: /^Claims \(1 open\)/ }).click();
  await expect(main).toContainText('Evidence from the event log');
  await expect(main).toContainText('Deadlines');
  await main.getByRole('button', { name: 'Record claim filed' }).click();
  const recordNotice = main.getByRole('button', { name: 'Record notice given' });
  await expect(recordNotice).toBeVisible();
  await recordNotice.click();
  await expect(recordNotice).toBeHidden();
  await expect(main.getByText('Filed', { exact: true }).first()).toBeVisible();
  await main.getByLabel('Recovered (INR)').fill('1,23');
  await expect(main.getByRole('button', { name: 'Record settlement' })).toBeDisabled();
  await main.getByLabel('Recovered (INR)').fill('20,000');
  await main.getByRole('button', { name: 'Record settlement' }).click();
  await expect(main).toContainText(/Settled .*20,000 recovered/);
  expect(app.errors).toEqual([]);
});
