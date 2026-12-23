// Load securing (#179): the Loading tab shows, for a planned load, what securing each unit needs against the
// CTU Code with the rule behind each line, and the loader ticks a line of the checklist.
import { test, expect, WITH_3D } from './fixtures';

test.use(WITH_3D);

test('load securing lists what each unit needs and the loader ticks a line', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  for (let i = 0; i < 3; i++) await main.getByRole('button', { name: '+ 10 sample orders' }).click();

  // plan a sea or road group as one load (air is not covered by the Code), with no tendering
  const panel = main.locator('section[aria-label="Could travel together"]');
  const group = panel.locator('div.rounded-\\[5px\\]').filter({ hasText: /Together: \d+ × / });
  await expect(group.first()).toBeVisible();
  await group.first().getByRole('button', { name: 'Plan as one load' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Plan load$/ }).click();
  await expect(main.getByRole('button', { name: /^Loads & tenders \(\d+\)/ })).toBeVisible();

  await main.getByRole('button', { name: 'Loading', exact: true }).click();
  const loads = main.getByRole('complementary', { name: 'Loads to pack' });
  await loads.getByRole('button').filter({ hasText: '· Planning' }).filter({ hasText: / \d+ × / }).first().click();
  const sec = main.getByTestId('securing');
  await expect(sec).toBeVisible();
  await expect(sec).toContainText('Load securing against the CTU Code');
  await expect(sec.getByRole('table').first()).toContainText('Left to secure');
  await expect(sec).toContainText('Rule:');
  await expect(sec).toContainText('annex 7');
  await expect(sec.getByRole('list', { name: 'Assumptions' })).toContainText('Floor material not on file');

  // the box is controlled by the log: a click writes SECURING_TICKED and the box turns checked once the event is
  // projected, so click it (not check(), which reads the state at once) and wait for the state with a retrying expect
  const box = sec.getByRole('checkbox').first();
  await expect(box).toBeVisible();
  await expect(box).toBeEnabled();
  await expect(box).not.toBeChecked();
  await expect(sec).toContainText(/0 of \d+ lines ticked/);
  await box.click();
  await expect(box).toBeChecked();
  await expect(sec).toContainText(/1 of \d+ lines ticked/);
  await expect(sec).toContainText('Ticked by');
  expect(app.errors).toEqual([]);
});
