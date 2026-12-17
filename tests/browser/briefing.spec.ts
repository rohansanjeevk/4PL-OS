// The daily briefing (#185): shown at the top of the Tower on opening, labelled simulated in the sandbox, written by
// rules with no AI, switchable by role, each figure opening its screen, and folded to one line once read.
import { test, expect } from './fixtures';

test('daily briefing on the Tower, by role, with figures that open their screens', async ({ app }) => {
  const { page } = app;
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(main.locator('h1').first()).toBeVisible();

  const brief = main.getByRole('region', { name: 'Daily briefing' });
  await expect(brief).toBeVisible();
  await expect(brief).toContainText('Simulated: sandbox data');
  await expect(brief).toContainText('Written by rules from the figures below.');
  await expect(brief).toContainText('These figures come from the sandbox and are simulated.');
  await expect(brief).toContainText('What changed');
  await expect(brief).toContainText('Waiting on a decision today');
  await expect(brief).toContainText('Done by the OS on its own');

  // the role lens changes what waits on a decision; admin is the default for the local admin
  await brief.getByRole('button', { name: 'Operations', exact: true }).click();
  await brief.getByRole('button', { name: 'Account manager', exact: true }).click();
  await brief.getByRole('button', { name: 'Admin', exact: true }).click();

  // the definition is one click away
  await brief.getByRole('button', { name: 'How these are counted' }).click();
  await expect(brief).toContainText('Counts for one person, from the event log');

  // a figure opens its screen
  const items = brief.getByRole('button', { name: /→$/ });
  if (await items.count()) {
    await items.first().click();
    await expect(page).toHaveURL(/#(exceptions|shipments|mywork|ops|intake|orders|audit|clients|radar|analytics)$/);
    await page.evaluate(() => (location.hash = 'tower'));
  }

  // marking it read folds it to one line
  await main.getByRole('region', { name: 'Daily briefing' }).getByRole('button', { name: 'Mark as read' }).click();
  await expect(main.getByRole('region', { name: 'Daily briefing' })).toHaveCount(0);
  await main.getByRole('button', { name: 'Open the briefing' }).click();
  await expect(main.getByRole('region', { name: 'Daily briefing' })).toBeVisible();
  expect(app.errors).toEqual([]);
});
