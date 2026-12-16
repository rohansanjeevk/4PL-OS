// Client updates: the tracking view shows one client's shipments with no prices, a delay notice is drafted
// and approved (nothing sent), and the weekly summary is built and approved.
import { test, expect } from './fixtures';

test('client tracking view, a delay notice approved, and the weekly summary', async ({ app }) => {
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
  await page.evaluate(() => (location.hash = 'clients'));
  const main = page.locator('main');
  await expect(main.getByRole('table', { name: 'Client tracking view' })).toBeVisible();
  await expect(main).toContainText('Practice data');
  await expect(main.getByRole('table', { name: 'Client tracking view' })).not.toContainText(/INR|₹|margin/i);
  // emissions per shipment, called an estimate (#101)
  await expect(main.getByRole('table', { name: 'Client tracking view' })).toContainText('CO2e (estimate)');
  await expect(main.getByRole('table', { name: 'Client tracking view' })).toContainText(/\d+ kg|\d+\.\d t/);
  // find a client with a delay to report
  const select = main.getByLabel('Client', { exact: true });
  const ids = await select.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  let found = false;
  for (const id of ids) {
    await select.selectOption(id);
    if (await main.getByRole('tab', { name: /Delay notices \(\d+ to review\)/ }).count()) {
      found = true;
      break;
    }
  }
  expect(found, 'some client has a delay past its threshold').toBe(true);
  await main.getByRole('tab', { name: /Delay notices/ }).click();
  const before = Number(/\((\d+) to review\)/.exec((await main.getByRole('tab', { name: /Delay notices/ }).innerText()))![1]);
  await main.getByRole('button', { name: 'Draft notice' }).first().click();
  await expect(main.getByLabel('Message')).toHaveValue(/Expected delivery now/);
  await expect(main.getByLabel('Message')).toHaveValue(/Practice data/);
  await main.getByRole('button', { name: 'Approve' }).click();
  await expect(main).toContainText('Nothing has been sent');
  await main.getByRole('tab', { name: /Sent log \(1\)/ }).click();
  await expect(main).toContainText('Delay notice');
  if (before === 1) await expect(main.getByRole('tab', { name: /^Delay notices$/ })).toBeVisible();
  else await expect(main.getByRole('tab', { name: `Delay notices (${before - 1} to review)` })).toBeVisible();
  await main.getByRole('tab', { name: 'Weekly summary' }).click();
  await expect(main.getByLabel('Message')).toHaveValue(/on time|no deliveries to measure/);
  await expect(main.getByLabel('Message')).not.toHaveValue(/INR|₹/);
  await main.getByRole('button', { name: 'Approve' }).click();
  await expect(main.getByRole('tab', { name: /Sent log \(2\)/ })).toBeVisible();
  expect(app.errors).toEqual([]);
});
