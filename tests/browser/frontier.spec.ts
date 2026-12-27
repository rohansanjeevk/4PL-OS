// The trade-off frontier (#244): after the room convenes, the paths at a range of budgets show side by side.
import { test, expect, loadDemo } from './fixtures';

test('ops room: the trade-off frontier for a plan', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('ops');
  await page.getByRole('button', { name: /Convene the room/ }).first().click({ timeout: 20_000 });
  const panel = page.getByLabel('Trade-off');
  await expect(panel).toBeVisible({ timeout: 60_000 });
  const paths = panel.getByRole('radiogroup', { name: /Paths by total cost/ });
  await expect(paths.getByRole('radio', { name: /^Do nothing.*range ₹.*on time/ })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('frontier-pick')).toContainText(/moves? for ₹[\d.,]+( lakh)?: late deliveries/);
  await expect(page.getByTestId('frontier-pick')).toContainText('this is the room’s plan');
  // moving an assumption moves the paths: with moves that never come off, doing nothing costs least
  const works = panel.getByRole('slider', { name: /Chance the moves come off/ });
  await works.focus();
  await page.keyboard.press('Home');
  await expect(panel.getByRole('heading', { name: /^(Doing nothing costs least|The room’s plan (is within|costs least)).*on these assumptions$/ })).toBeVisible();
  await panel.getByRole('button', { name: 'Back to as priced' }).click();
  await panel.getByRole('button', { name: 'Show as a table' }).click();
  await expect(panel.getByRole('table')).toContainText('Do nothing');
  expect(app.errors).toEqual([]);
});
