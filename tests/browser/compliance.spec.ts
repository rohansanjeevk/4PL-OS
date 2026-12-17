// Trade compliance (#125): a document naming a party close to the sample denied list holds the shipment until
// an admin clears the match with a reason.
import { test, expect, loadDemo } from './fixtures';

test('a possible denied-party match holds a shipment until it is cleared', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'shipments'));
  const main = page.locator('main');
  await main.getByLabel('Status').selectOption('In transit');
  await main.locator('tbody tr').first().click();
  const aside = page.locator('aside');
  await aside.getByRole('button', { name: /^Documents/ }).click();
  const panel = aside.getByRole('region', { name: 'Trade compliance' });
  await expect(panel).toContainText('No match.');
  await aside.getByRole('button', { name: 'Attach a document' }).click();
  await aside.getByLabel('Document text').fill('BILL OF LADING\nShipper: Gulf Parts LLC\nConsignee: Meridian Crest Trading\nGross weight: 4,200 kg\nPackages: 12');
  await aside.getByRole('button', { name: 'Read with rules and attach' }).click();
  await expect(panel).toContainText('On hold');
  await expect(panel.getByTestId('denied-hit')).toContainText('A possible match, not a finding.');
  await expect(panel.getByRole('button', { name: 'Clear this match' })).toBeDisabled();
  await panel.getByLabel('Reason for clearing').fill('Different company, registered in Pune');
  await panel.getByRole('button', { name: 'Clear this match' }).click();
  await expect(panel).toContainText('Matches cleared.');
  await page.keyboard.press('Escape');
  await app.open('audit');
  await page.getByRole('button', { name: 'Compliance', exact: true }).click();
  await expect(page.getByTestId('compliance-summary')).toContainText('0 on hold');
  expect(app.errors).toEqual([]);
});
