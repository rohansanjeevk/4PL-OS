// Where the money goes (#1076): the flow agrees with the figures above it, a band lists its invoices, an invoice opens
// with its price steps, and recoveries have the same drawing.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

const rupees = (t: string | null) => Number((/₹([\d,]+)/.exec(t ?? '')?.[1] ?? 'NaN').replace(/,/g, ''));

test('the invoice flow, its list and one invoice step by step', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.page.evaluate(() => { location.hash = 'audit'; });
  const main = page.locator('main');
  await sampleRateCards(page);
  await main.getByRole('button', { name: /^Invoices/ }).first().click();
  await main.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  // take some of them to a decision, so the flow has more than one end: a part credit, a dispute, approved as billed
  await main.getByRole('button', { name: 'To review', exact: true }).click();
  const flagged = main.getByRole('listitem').filter({ hasText: 'over contract' }).getByRole('button');
  const dispute = async () => {
    await flagged.first().click();
    await main.getByRole('button', { name: /^Dispute \d+ line/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Record dispute' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  await dispute();
  await main.getByRole('button', { name: 'Disputed', exact: true }).click();
  const credit = main.getByLabel(/^Credit received/);
  await credit.fill(String(Math.floor(Number(await credit.inputValue()) * 0.6)));
  await main.getByRole('button', { name: /^Settle and approve/ }).click();
  await expect(credit).toHaveCount(0);
  await main.getByRole('button', { name: 'To review', exact: true }).click();
  await dispute();
  await flagged.first().click();
  await main.getByRole('button', { name: 'Approve in full anyway' }).click();
  const toggle = main.getByRole('button', { name: 'Where the money goes' });
  await toggle.click();
  const flow = page.getByTestId('money-flow');
  await expect(flow).toContainText('billed was questioned');
  await expect(flow).toContainText('simulated');

  // the four overbilling reasons add up to the figure above
  await flow.getByText('Show as a table').click();
  const total = async (name: string) => {
    const row = flow.getByTestId('flow-table').getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
    return (await row.count()) ? rupees(await row.getByRole('cell').last().textContent()) : 0;
  };
  let sum = 0;
  for (const r of ['Over contract', 'Already included', 'No contract basis', 'Duplicate']) sum += await total(r);
  const caught = rupees(await main.locator('.stat-row > *').filter({ hasText: 'Overbilling caught' }).textContent());
  expect(caught).toBeGreaterThan(0);
  expect(Math.abs(sum - caught)).toBeLessThanOrEqual(2);

  const recovered = rupees(await main.locator('.stat-row > *').filter({ hasText: 'Credits recovered' }).textContent());
  expect(recovered).toBeGreaterThan(0);
  expect(rupees(await flow.locator('[data-node="to:credit"]').getAttribute('aria-label'))).toBe(recovered);
  for (const id of ['open', 'dispute', 'approved']) await expect(flow.locator(`[data-node="to:${id}"]`)).toBeVisible();

  // by keyboard: a band reads itself out and lists its invoices
  const band = flow.locator('[data-band]').first();
  await band.focus();
  await expect(flow.getByTestId('flow-readout')).toContainText('→');
  await page.keyboard.press('Enter');
  await expect(band).toHaveAttribute('aria-pressed', 'true');
  await expect(flow.getByTestId('flow-list').getByRole('heading')).toContainText('→');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/flow.png` });
  await flow.getByTestId('flow-list').getByRole('listitem').first().getByRole('button').click();
  await expect(flow).toHaveCount(0);
  const steps = page.getByTestId('price-steps');
  await expect(steps).toContainText('Contract price');
  await expect(steps).toContainText('Billed');
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/steps.png` });
    for (const [n, w, dark] of [['wide', 1440, 0], ['wide-dark', 1440, 1], ['phone', 390, 0], ['phone-dark', 390, 1]] as const) {
      await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
      await page.setViewportSize({ width: w, height: 900 });
      await toggle.click();
      await page.waitForTimeout(1200);
      await flow.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.SHOTS}/flow-${n}.png` });
      await toggle.click();
      await steps.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.SHOTS}/steps-${n}.png` });
    }
  }
  expect(app.errors).toEqual([]);
});

test('recoveries: what was asked back and what came of it, still with reduced motion', async ({ app }) => {
  const { page } = app;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await app.open('audit');
  await page.locator('main').getByRole('button', { name: 'Recoveries', exact: true }).click();
  const rec = page.getByTestId('recoveries');
  await rec.getByRole('button', { name: 'Where it went' }).click();
  await expect(rec).toContainText('Nothing asked back yet');
  await rec.getByRole('button', { name: 'Add practice recoveries' }).click();
  const flow = page.getByTestId('recovery-flow');
  await expect(flow).toContainText('has come back');
  await flow.locator('[data-node="to:realised"]').click();
  await expect(flow.getByTestId('flow-list').getByRole('heading')).toHaveText('Came back');
  if (process.env.SHOTS)
    for (const [n, w, dark] of [['wide', 1440, 0], ['wide-dark', 1440, 1], ['phone', 390, 0]] as const) {
      await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${process.env.SHOTS}/rec-${n}.png` });
    }
  await flow.getByTestId('flow-list').getByRole('listitem').first().getByRole('button').click();
  await expect(page.getByTestId('recovery-case')).toContainText('Realised');
  expect(app.errors).toEqual([]);
});
