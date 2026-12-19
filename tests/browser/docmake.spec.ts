// Documents made from a shipment (#389): the team's details are set once, a lorry receipt and shipping
// instructions are previewed as an A4 page, a field the OS does not hold is listed rather than guessed, and printing
// records the document on the shipment.
import { test, expect } from './fixtures';

test('a document made from a shipment, printed and recorded', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked/.exec(await page.locator('body').innerText());
      return m ? Number(m[1]) >= 60 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  await page.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => void ((window as unknown as { printed: number }).printed += 1);
  });
  await page.evaluate(() => (location.hash = 'shipments'));
  const main = page.locator('main');
  await main.locator('tbody tr').first().click();
  const aside = page.locator('aside');
  await aside.getByRole('button', { name: /^Documents/ }).click();
  const make = aside.getByRole('region', { name: 'Make a document' });
  await expect(make).toContainText('Your company details are not set yet.');
  await make.getByRole('button', { name: 'Set them' }).click();
  const team = make.getByLabel('Your company on documents');
  await team.getByLabel('Registered name').fill('Example Logistics Pvt Ltd');
  await team.getByLabel('GSTIN').fill('27AAACE1234F1Z');
  await expect(team.getByRole('button', { name: 'Save' })).toBeDisabled();
  await team.getByLabel('GSTIN').fill('27AAACE1234F1Z5');
  await team.getByRole('button', { name: 'Save' }).click();
  await expect(make).toContainText('As Example Logistics Pvt Ltd.');

  await make.getByRole('button', { name: 'Lorry receipt' }).click();
  const pageEl = make.getByTestId('made-page');
  await expect(pageEl).toContainText('Lorry receipt');
  await expect(pageEl).toContainText('27AAACE1234F1Z5');
  await expect(pageEl).toContainText('Practice data');
  await expect(make.getByTestId('made-missing')).toContainText('Freight terms');
  await make.getByRole('button', { name: 'Print lorry receipt' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  const made = make.getByRole('table', { name: 'Documents made' });
  await expect(made).toContainText('Lorry receipt');
  await expect(made).toContainText(/LR-.+-1/);

  await make.getByRole('button', { name: 'Shipping instructions' }).click();
  await expect(pageEl).toContainText('Shipping instructions');
  await expect(make.getByTestId('made-missing')).toContainText('HS codes');
  // the lorry receipt again is version 2
  await make.getByRole('button', { name: 'Lorry receipt' }).click();
  await expect(pageEl).toContainText(/LR-.+-2/);
  expect(app.errors).toEqual([]);
});
