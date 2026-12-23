// Container and truck loading (#128): the Loading tab shows how a group that could travel together, and a
// load being planned, sit in the box, says the figures are sample and simulated, and plans nothing itself.
import { test, expect, WITH_3D } from './fixtures';

test.use(WITH_3D);

test('loading shows a packing plan for a group and for a planned load', async ({ app }) => {
  const { page } = app;
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  for (let i = 0; i < 3; i++) await main.getByRole('button', { name: '+ 10 sample orders' }).click();

  // the finder says whether each group fits the units its saving was priced on
  const panel = main.locator('section[aria-label="Could travel together"]');
  await expect(panel).toContainText(/Packs into .* (as priced|not the \d+ priced)/);

  await main.getByRole('button', { name: 'Loading', exact: true }).click();
  await expect(main.getByText('Sandbox: these orders are simulated, and package sizes and axle allowances are sample figures.')).toBeVisible();
  const loads = main.getByRole('complementary', { name: 'Loads to pack' });
  // a group that goes by container or truck (air flies loose and has no floor plan)
  await loads.getByRole('button').filter({ hasNotText: 'Loose cargo' }).first().click();
  const plan = main.getByTestId('loading-plan');
  await expect(plan).toBeVisible();
  await expect(plan.getByRole('table', { name: 'Separately and together' })).toContainText('Per package');
  await expect(plan.getByTestId('fit-verdict')).toContainText('Nothing is planned from here');
  await expect(plan.getByTestId('loading-fill')).toContainText(/Volume used \d+%/);
  await expect(plan.getByRole('img', { name: /Floor plan of .* 1, front on the left/ })).toBeVisible();
  await expect(plan.getByRole('list', { name: 'Checks' })).toContainText(/Packs into/);
  const loadsBefore = await main.getByRole('button', { name: /^Loads & tenders/ }).innerText();

  // plan a group as one load (a person decides, in the orders tab), then its packing plan is listed
  await main.getByRole('button', { name: /^Orders/ }).click();
  await panel.locator('div.rounded-\\[5px\\]').filter({ hasNotText: 'Loose cargo' }).first().getByRole('button', { name: 'Plan as one load' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Plan load$|^Plan and start tendering$/ }).click();
  await expect(main.getByRole('button', { name: /^Loads & tenders \(\d+\)/ })).toBeVisible();
  expect(await main.getByRole('button', { name: /^Loads & tenders/ }).innerText()).not.toBe(loadsBefore);
  await main.getByRole('button', { name: 'Loading', exact: true }).click();
  await expect(loads).toContainText('Loads being planned');
  await loads.getByRole('button').filter({ hasText: /· (Planning|Tendering|Covered)/ }).filter({ hasNotText: 'Loose cargo' }).first().click();
  await expect(plan).toBeVisible();
  await expect(plan.getByRole('img', { name: /Floor plan of/ }).first()).toBeVisible();
  await expect(plan.getByRole('table', { name: 'Separately and together' })).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
