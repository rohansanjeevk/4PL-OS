import { test, expect } from './fixtures';

test('a person records a replacement for an unread HS document', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect.poll(async () => {
    const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
    return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
  }, { timeout: 90_000 }).toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  await page.evaluate(() => (location.hash = 'shipments'));
  await page.locator('main tbody tr').first().click();
  const aside = page.locator('aside');
  await aside.getByRole('button', { name: /^Documents/ }).click();
  for (const text of ['Commercial invoice\nHS codes: 848180, 8481801234', 'Commercial invoice\nHS code: 848180\nTotal invoice value: INR 1000']) {
    await aside.getByRole('button', { name: 'Attach a document' }).click();
    await aside.getByLabel('Kind of document').selectOption('INVOICE');
    await aside.getByLabel('Document text').fill(text);
    await aside.getByRole('button', { name: 'Read with rules and attach' }).click();
  }
  await aside.getByRole('button', { name: /Commercial invoice.*Pasted document/ }).first().click();
  await aside.getByLabel('Replacement document').selectOption({ label: 'Pasted document — 848180' });
  await aside.getByRole('combobox', { name: /^Reason/ }).selectOption('corrected-document');
  await aside.getByLabel('I checked that the replacement covers this document’s whole HS list.').check();
  await aside.getByRole('button', { name: 'Record HS review' }).click();
  await expect(aside).toContainText('HS list reviewed by');
  await expect(aside).toContainText('excluded from landed-cost inputs');
  expect(app.errors).toEqual([]);
});
