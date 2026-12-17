// Team workload (#132): a team lead sees open and expected work by shift and person, says the names are practice in
// the sandbox, suggests a rebalance that assigns only when pressed, and the screen is hidden from a contributor.
import { test, expect } from './fixtures';

test('team workload for team leads, with a rebalance that waits for a press', async ({ app }) => {
  const { page } = app;
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(main.locator('h1').first()).toBeVisible();
  await page.evaluate(() => (location.hash = 'mywork'));

  await main.getByRole('button', { name: 'Team workload' }).click();
  const team = main.getByTestId('team-workload');
  await expect(team).toBeVisible();
  await expect(team).toContainText('Sandbox: the simulator acts as one actor');
  await expect(team.getByRole('table', { name: 'Workload by shift' })).toContainText('Morning, 6 am to 2 pm');
  const people = team.getByRole('table', { name: 'Workload by person' });
  await expect(people).toContainText('(practice)');
  await expect(team).toContainText('not ranked');

  // a suggestion is assigned only when the lead presses Assign
  const moves = team.getByRole('region', { name: 'Suggested rebalance' });
  await expect(moves).toContainText('Nothing is assigned until you press Assign.');
  const assign = moves.getByRole('button', { name: 'Assign' });
  if (await assign.count()) {
    await assign.first().click();
    await expect(moves.getByText('Assigned').first()).toBeVisible();
  }

  // a contributor does not see the screen
  await main.getByRole('button', { name: 'Back to my desk' }).click();
  await page.evaluate(() => (location.hash = 'data'));
  await page.getByRole('region', { name: 'Roles' }).getByRole('button', { name: 'See as contributor' }).click();
  await page.evaluate(() => (location.hash = 'mywork'));
  await expect(main.getByRole('button', { name: 'Hand over my shift' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Team workload' })).toHaveCount(0);
  await page.getByRole('button', { name: /back to admin/ }).click();
  expect(app.errors).toEqual([]);
});
