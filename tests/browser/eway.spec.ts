// A renewed e-way bill (#1220), on practice shipments: recorded on its exception, which clears, and confirmed by a person
// from a transporter's message in the intake inbox.
import { test, expect, loadDemo } from './fixtures';

const inIndia = (days: number) => new Date(Date.now() + days * 864e5 + 5.5 * 3600e3).toISOString();

test('a renewed e-way bill is recorded on the exception and from a message', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'exceptions'));
  const main = page.locator('main');
  await main.getByLabel('Rule', { exact: true }).selectOption('EWAY_EXPIRY');
  const rows = main.getByRole('listbox', { name: 'Exceptions' }).getByRole('option');
  await expect(rows.first()).toContainText('E-way bill');
  const ref = await rows.first().locator('.mono').innerText();
  const row = rows.filter({ hasText: ref });
  await row.first().getByRole('button').click();
  const panel = main.locator('[data-exception]');
  const number = /E-way bill (\d{12})/.exec(await panel.innerText())![1];

  // by hand, on the exception: a source is needed, and a validity that has already run out leaves the exception open
  await panel.getByRole('button', { name: 'Record a renewed e-way bill' }).click();
  const form = panel.getByRole('form', { name: /^E-way bill for leg/ });
  await expect(form.getByLabel('E-way bill number')).toHaveValue(number);
  await form.getByLabel('Valid until, India time').fill(inIndia(-1 / 24).slice(0, 16));
  await expect(form).toContainText('This validity has already passed, so the exception stays open.');
  await form.getByRole('button', { name: 'Record the bill' }).click();
  await expect(form.getByRole('alert')).toContainText('Say where you saw it');
  await form.getByLabel('Where you saw it').fill('Transporter’s message');
  await form.getByRole('button', { name: 'Record the bill' }).click();
  await expect(form).toHaveCount(0);
  await expect(row.first()).toContainText('E-way bill has expired in transit');

  // from the transporter's next message, confirmed by a person: the exception clears
  await page.evaluate(() => (location.hash = 'intake'));
  await main.getByRole('button', { name: 'Read email', exact: true }).click();
  await main.getByLabel('Email text').fill(`Subject: E-way bill extended\n\nE-way bill ${number} has been extended to ${inIndia(60).slice(0, 10)} 23:59.`);
  await main.getByRole('button', { name: 'Read by rules' }).click();
  const read = main.getByRole('region', { name: 'E-way bill in this message' });
  await expect(read).toContainText(number);
  await expect(read).toContainText('23:59 India time');
  await read.getByRole('button', { name: 'Record the bill' }).click();
  await expect(read).toContainText(`Recorded on ${ref}`);
  await expect(main).toContainText('Posted 1 event by');

  await page.evaluate(() => (location.hash = 'exceptions'));
  await main.getByLabel('Rule', { exact: true }).selectOption('EWAY_EXPIRY');
  await expect(main.getByRole('option').filter({ hasText: ref })).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
