// The Academy lesson on parcel carriers (#730), done as it is written: every tab and button its hints name is pressed,
// each "Show me" lands where the step is done, and the lesson completes. On a computer and on a phone.
import { test, expect, type App } from './fixtures';

const TITLE = 'Send a parcel and check its bill';

async function walk(app: App, shots?: string) {
  const { page } = app;
  const main = page.locator('main');
  const bar = page.getByRole('region', { name: 'Lesson' });
  const step = bar.getByTestId('lesson-step');
  const shot = async (n: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${shots}-${n}.png` }); };
  const showMe = () => bar.getByRole('button', { name: 'Show me' }).click();
  const hinted = async (...names: string[]) => {
    // a new step folds the hint a moment after its text shows, so one opened too early closes again (#879)
    const shown = bar.getByTestId('lesson-hint');
    await expect(async () => {
      if (!(await shown.isVisible())) await bar.getByRole('button', { name: 'Hint', exact: true }).click({ timeout: 1_000 });
      for (const n of names) await expect(shown).toContainText(`“${n}”`, { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
  };
  const answer = async (choice: string) => {
    const choices = bar.getByRole('group', { name: 'Choose an answer' }).getByRole('button');
    const width = page.viewportSize()!.width;
    for (const b of await choices.all()) { const r = (await b.boundingBox())!; expect(r.x + r.width, `“${await b.innerText()}” fits the screen`).toBeLessThanOrEqual(width); }
    await bar.getByRole('group', { name: 'Choose an answer' }).getByRole('button', { name: choice, exact: true }).click();
  };

  await page.evaluate(() => { window.print = () => undefined; location.hash = 'academy'; });
  await main.getByRole('article', { name: 'Track: Road operations' }).getByRole('listitem', { name: `Lesson: ${TITLE}` }).getByRole('button', { name: /^Start/ }).click();
  await expect(bar).toContainText('Why it matters');
  await shot('1-why');
  await bar.getByRole('button', { name: /^Start (the lesson|again)$/ }).click();
  await expect(step).toContainText('Open the Orders screen', { timeout: 20_000 });
  await page.evaluate(() => (location.hash = 'orders'));

  await expect(step).toContainText('Publish the sample rate sheet');
  await hinted('Parcels', 'Parcel services', 'Try the sample sheet', 'Publish 3 services');
  await showMe();
  const box = page.getByTestId('parcels');
  await expect(box.getByRole('button', { name: /^Parcel services/ })).toHaveAttribute('aria-pressed', 'true');
  await box.getByRole('button', { name: 'Try the sample sheet' }).click();
  await shot('2-publish');
  await box.getByRole('button', { name: 'Publish 3 services' }).click();

  await expect(step).toContainText('choose one and say why');
  await hinted('Rate shop', 'Book with');
  await showMe();
  await expect(box.getByLabel('To pincode')).toHaveValue('560034');
  await expect(box.getByLabel('Kg per piece')).toHaveValue('1.2');
  await box.getByTestId('parcel-shop-row').first().getByRole('radio').check();
  await box.getByLabel('Reason for the choice').fill('Cheapest, and four days is soon enough');
  await shot('3-book');
  await box.getByRole('button', { name: /^Book with / }).click();

  await expect(step).toContainText('Print the label');
  await hinted('Labels and manifests', 'Print labels', 'Print manifest for');
  await showMe();
  const row = box.getByTestId('parcel-row');
  await row.getByRole('button', { name: 'Print labels' }).click();
  await expect(box.getByTestId('parcel-label-tracking')).toContainText('Not entered yet');
  await box.getByRole('button', { name: /^Print manifest for / }).click();
  await expect(box.getByTestId('parcel-print')).toContainText('without a tracking number entered');
  await shot('4-print');
  await answer('It has not been entered yet');

  await expect(step).toContainText('Enter a tracking number');
  await hinted('From the carrier', 'Save');
  await showMe();
  await row.getByPlaceholder('From the carrier').fill('SAMPLE-123456');
  await row.getByRole('button', { name: 'Save' }).first().click();

  await expect(step).toContainText('bill arrives');
  await hinted('Invoice audit', 'Try a sample invoice from', 'Save 1 invoice');
  await showMe();
  await box.getByRole('button', { name: /^Try a sample invoice from / }).click();
  await box.getByRole('button', { name: 'Save 1 invoice' }).click();
  await expect(box.getByTestId('parcel-audit-line')).toContainText('Billed in another zone');

  await expect(step).toContainText('How does it know the zone is wrong');
  await shot('5-invoice');
  await hinted('Recoveries', 'Findings', 'Parcel zone errors');
  await showMe();
  await expect(page.getByTestId('finding-detail')).toContainText('Parcel billed in the wrong zone');
  await expect(page.getByTestId('finding-detail')).toContainText('400001 to 560034 is zone C');
  await expect(page.getByTestId('finding-detail').getByRole('button', { name: 'Open recovery case' })).toBeVisible();
  await shot('6-finding');
  await answer('Its two pincodes are in another zone');
  await expect(bar.getByTestId('lesson-complete')).toBeVisible({ timeout: 30_000 });
  await expect(bar).toContainText(`Lesson complete: ${TITLE}`);
  await shot('7-done');
  expect(app.errors).toEqual([]);
}

test('the parcels lesson, step by step, on a computer', async ({ app }) => {
  test.setTimeout(180_000);
  await app.open();
  await walk(app, '1440');
});

test('the parcels lesson, step by step, on a phone', async ({ app }) => {
  test.setTimeout(180_000);
  await app.page.setViewportSize({ width: 390, height: 844 });
  await app.open();
  await walk(app, '390');
});
