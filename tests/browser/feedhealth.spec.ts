// Feed health (#1205): the practice feeds show one gone quiet and one with a renamed column; each is one item in My work, the
// screens resting on them say so, a person confirms the new match, and setting the quiet one aside clears My work only.
import { test, expect, loadDemo } from './fixtures';

test('a quiet feed and a renamed column are raised once, explained and settled by a person', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'intake'));
  await expect(page.getByTestId('stale-note')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Feed health' }).or(page.getByRole('button', { name: 'Feed health' })).first().click();
  const box = page.getByTestId('feed-health');
  await box.getByRole('button', { name: 'Add practice feeds' }).click();
  await expect(box.getByRole('heading', { name: '2 feeds to check' })).toBeVisible();
  await expect(box.getByTestId('feed-health-summary')).toContainText('Summary (simulated):');
  await expect(box.getByTestId('feed-health-summary')).toContainText('2 to check (1 gone quiet, 1 format changed');
  const quiet = page.getByTestId('feed-practice-daily-orders');
  const renamed = page.getByTestId('feed-practice-warehouse-orders');
  await expect(quiet).toContainText('Gone quiet');
  await expect(quiet).toContainText('Monday to Friday, from 20 arrivals');
  await expect(renamed).toContainText('Format changed');
  await expect(page.getByTestId('feed-practice-rate-sheet')).toContainText('Arriving as usual');
  await box.getByLabel('Show feeds marked simulated only').check();
  await expect(box).toContainText('The summary above includes all feeds.');
  await expect(quiet).toBeVisible();
  await expect(box.getByRole('heading', { name: '2 feeds to check' })).toBeVisible();
  await box.getByLabel('Show feeds marked simulated only').uncheck();

  // the list under Connect your data says the same, and opens it
  await page.getByRole('tab', { name: 'Connect your data' }).or(page.getByRole('button', { name: 'Connect your data' })).first().click();
  const list = page.getByTestId('feeds').getByRole('row', { name: /Practice daily orders/ });
  await expect(list).toContainText('Gone quiet');
  await list.getByRole('button', { name: 'Gone quiet' }).click();
  await expect(quiet).toBeVisible();

  await page.evaluate(() => (location.hash = 'orders'));
  await expect(page.getByTestId('stale-note')).toContainText('and 1 more feed');
  await page.evaluate(() => (location.hash = 'mywork'));
  await expect(page.getByTestId('feed-item')).toHaveCount(2);
  await page.getByTestId('feed-item').first().getByRole('button', { name: 'Open' }).click();

  await expect(renamed.getByRole('table')).toContainText('Gross wt kg (suggested match)');
  await renamed.getByRole('button', { name: 'Confirm the new match' }).click();
  await expect(renamed).toContainText('Waiting for the next run');
  await quiet.getByRole('button', { name: 'Set aside' }).click();
  await expect(quiet).toContainText('Set aside by');
  await expect(box.getByRole('heading', { name: 'No feed needs checking' })).toBeVisible();
  await page.evaluate(() => (location.hash = 'mywork'));
  await expect(page.getByRole('heading', { name: 'Waiting for a decision' })).toBeVisible();
  await expect(page.getByTestId('feed-item')).toHaveCount(0);
  await page.evaluate(() => (location.hash = 'orders'));
  await expect(page.getByTestId('stale-note')).toContainText('Practice daily orders (simulated)');
  await page.getByTestId('stale-note').getByRole('button', { name: 'See feeds' }).click();
  await quiet.getByRole('button', { name: 'It has stopped for good' }).click();
  await expect(quiet).toContainText('Stopped for good');
  // the refused warehouse file has not come again, so Orders still says so
  await page.evaluate(() => (location.hash = 'orders'));
  await expect(page.getByTestId('stale-note')).toContainText('Practice warehouse orders (simulated): some of the latest records were not taken');
  expect(app.errors).toEqual([]);
});
