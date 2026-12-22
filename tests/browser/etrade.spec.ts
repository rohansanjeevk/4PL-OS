// Electronic trade documents (#1035): from the Academy's practice export, a mismatch is caught and settled, the bill is
// issued, a transfer by someone who does not hold it is refused, it is transferred and surrendered with its history,
// the arrivals list follows, and the eFTI-style file lists what is missing.
import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures';

test('a bill of lading from its checks to its surrender, and the eFTI-style file', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  const lesson = page.locator('main').getByRole('article', { name: 'Track: Ocean and air' }).getByRole('listitem', { name: 'Lesson: A bill of lading, from issue to surrender' });
  await lesson.getByRole('button', { name: /^Start/ }).click();
  const bar = page.getByRole('region', { name: 'Lesson' });
  await bar.getByRole('button', { name: /^Start (the lesson|again)$/ }).click();
  const answer = (choice: string) => bar.getByRole('group', { name: 'Choose an answer' }).getByRole('button', { name: choice, exact: true }).click();
  await page.evaluate(() => (location.hash = 'shipments'));
  await page.locator('main tbody tr').filter({ hasText: 'LSN-' }).first().click();
  const aside = page.locator('aside').filter({ hasText: 'Timeline' });
  await aside.getByRole('button', { name: /^Documents/ }).click();
  const bill = aside.getByTestId('bill-record');
  await expect(bill).toContainText('not a legal transfer of title');
  await expect(bill.getByTestId('bill-checks')).toContainText('Differs');
  await expect(bill.getByRole('button', { name: 'Record the issue' })).toBeDisabled();
  await answer('The number of packages');
  await aside.getByRole('button', { name: 'Booking is right' }).first().click();
  await expect(bill.getByTestId('bill-checks')).toContainText('No open differences');
  if (process.env.SHOTS) await bill.screenshot({ path: `${process.env.SHOTS}/draft.png` });
  await bill.getByRole('button', { name: 'Record the issue' }).click();
  await expect(bill.getByTestId('bill-history').locator('li')).toHaveCount(1);

  await bill.getByLabel('Received by').fill('Practice Import GmbH');
  await bill.getByLabel('Handed over by').fill('Someone Else');
  await bill.getByRole('button', { name: 'Record a transfer' }).click();
  await expect(bill.getByRole('alert')).toContainText('Someone Else does not hold this bill');
  await expect(bill.getByTestId('bill-history').locator('li')).toHaveCount(1);
  const holder = /Held by (.+)$/.exec((await bill.getByText(/^Held by /).innerText()).trim())![1];
  await bill.getByLabel('Handed over by').fill(holder);
  await bill.getByRole('button', { name: 'Record a transfer' }).click();
  await expect(bill).toContainText('Held by Practice Import GmbH');

  const efti = aside.getByTestId('efti-set');
  await expect(efti).toContainText('Not a certified eFTI platform');
  await expect(efti.getByTestId('efti-missing')).toContainText('eFTI620');
  const down = page.waitForEvent('download');
  await efti.getByRole('button', { name: 'Save the preparation file' }).click();
  const file = JSON.parse(readFileSync((await (await down).path())!, 'utf8'));
  expect(file.missing.length).toBeGreaterThan(3);

  await page.evaluate(() => (location.hash = 'audit'));
  await page.getByRole('navigation', { name: 'Audit views' }).getByRole('button', { name: 'Bills at arrival' }).click();
  const main = page.locator('main');
  await expect(main).toContainText('1 arrival with the bill not surrendered');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/arrivals.png` });

  await main.locator('tbody button').first().click();
  await aside.getByRole('button', { name: /^Documents/ }).click();
  await bill.getByLabel('Received by').fill('Carrier’s agent, Rotterdam');
  await bill.getByRole('button', { name: 'Record the surrender' }).click();
  await expect(bill.getByTestId('bill-history').locator('li')).toHaveCount(3);
  await expect(bill).toContainText('Surrendered');
  await answer('A preparation file that lists what is missing');
  await expect(bar.getByTestId('lesson-complete')).toBeVisible();
  if (process.env.SHOTS) {
    await bill.screenshot({ path: `${process.env.SHOTS}/issued.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await bill.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/phone-bill.png` });
    await efti.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/phone-efti.png` });
  }
  expect(app.errors).toEqual([]);
});
