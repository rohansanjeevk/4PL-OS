// Analyst workbench (#209): a query runs, a refused statement explains itself, a saved query pins to a board.
import { test, expect, loadDemo } from './fixtures';

test('workbench: run, save, chart and pin a query', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Workbench', exact: true }).click();
  const view = page.locator('[aria-label="Workbench"].scroll-y');
  await expect(view).toContainText('Practice data');
  const box = view.getByLabel('Query', { exact: true });
  await box.fill('delete from shipments');
  await view.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(view.getByRole('alert')).toContainText('Only SELECT queries');
  await box.fill("select mode, count(*) as shipments from shipments group by mode order by shipments desc");
  await view.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByTestId('wb-result')).toContainText(/\d+ rows in \d+ ms/);
  await expect(page.getByRole('table', { name: 'Query result' })).toContainText('ocean');
  await view.getByRole('button', { name: 'Chart', exact: true }).click();
  await view.getByLabel('Query name').fill('Shipments by mode');
  await view.getByRole('button', { name: 'Save and share' }).click();
  await expect(view.getByText('Saved and shared with the team.')).toBeVisible();
  await expect(view.getByRole('button', { name: 'Shipments by mode' })).toBeVisible();
  await view.getByRole('button', { name: 'Pin to my board' }).click();
  await expect(view.getByText('Pinned to your board.')).toBeVisible();
  await page.getByRole('button', { name: 'My board', exact: true }).click();
  const pin = page.getByLabel('Pinned: Shipments by mode');
  await expect(pin).toContainText('Saved query · workbench');
  await expect(pin).not.toContainText('no longer there');
  expect(app.errors).toEqual([]);
});
