// The scenario room (#184): a description is read into settings a person checks, nothing runs before they
// press Run, the result says it is simulated and gives ranges, and a saved run can be compared and removed.
import { test, expect } from './fixtures';

test('scenario room on the demo book', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
      return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  const main = page.locator('main');

  await page.evaluate(() => (location.hash = 'twin'));
  await main.getByRole('tab', { name: 'Scenario room' }).click();
  const room = main.getByTestId('scenario-room');
  await expect(room).toBeVisible({ timeout: 60_000 });
  await expect(room).toContainText('Every figure here is simulated');

  // a description with no place: nothing is guessed, and it cannot run
  await room.getByLabel('Describe the scenario').fill('A strike');
  await room.getByRole('button', { name: 'Read it' }).click();
  await expect(room.getByTestId('scenario-read-by')).toContainText(/read by keyword|Read by Claude/);
  await expect(room.getByLabel('Settings to fix')).toContainText('Choose at least one port');
  await expect(room.getByRole('button', { name: 'Run this scenario' })).toBeDisabled();

  // a full description is read; the settings can be corrected before running
  await room.getByLabel('Describe the scenario').fill('Roads in India 40% slower for a week');
  await room.getByRole('button', { name: 'Read it' }).click();
  await expect(room.getByLabel('What happens')).toHaveValue('road');
  await expect(room.getByLabel('Road legs take longer by (%)')).toHaveValue('40');
  await expect(room.getByLabel('Lasts (days)')).toHaveValue('7');
  await expect(room).toContainText('What will be simulated');
  await expect(room.getByTestId('scenario-result')).toHaveCount(0);
  await room.getByRole('button', { name: 'Run this scenario' }).click();
  const result = room.getByTestId('scenario-result');
  await expect(result).toBeVisible({ timeout: 120_000 });
  await expect(result.getByTestId('scenario-summary')).toContainText(/shipments in flight/);
  await expect(result.getByRole('heading', { name: 'What the ops room would do' })).toBeVisible();

  // save it, and it shows in the comparison; remove it again
  await result.getByLabel('Name for this scenario').fill('Slow roads test');
  await result.getByRole('button', { name: 'Save scenario' }).click();
  const saved = room.getByRole('table', { name: 'Saved scenarios to compare' });
  await expect(saved).toContainText('Slow roads test');
  await saved.getByRole('button', { name: 'Remove' }).first().click();
  await expect(room.getByRole('table', { name: 'Saved scenarios to compare' })).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
