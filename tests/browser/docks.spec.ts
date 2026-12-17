// Dock appointments (#129): sample records give a day at the docks and measured waiting; a proposed
// appointment is booked by a person.
import { test, expect, loadDemo } from './fixtures';

test('docks: a day view, measured waiting and detention, and a proposed appointment booked', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Docks', exact: true }).click();
  const view = page.getByLabel('Dock appointments');
  await expect(view).toContainText('No site has docks set up');
  await view.getByRole('button', { name: 'Use sample dock records' }).click();
  await expect(page.getByRole('table', { name: 'Day at the docks' })).toBeVisible({ timeout: 30_000 });
  await expect(view).toContainText('the dock setup, appointments and gate times are sample records');
  await expect(page.getByTestId('dock-free')).toContainText(/\d+ of \d+ slots free/);
  const stats = page.getByRole('table', { name: 'Waiting and detention by site' });
  await expect(stats).toContainText(/\d+% \(\d+% to \d+%\)/);
  await expect(stats).toContainText(/(min|h) \(\d/);
  const todo = page.getByRole('table', { name: 'Appointments to book or move' });
  await expect(todo).toContainText('Book');
  const before = await todo.getByRole('row').count();
  await todo.getByRole('button', { name: 'Book', exact: true }).first().click();
  await expect(view).toContainText('Nothing is sent to the site or the carrier from here');
  await expect.poll(async () => (await page.getByRole('table', { name: 'Appointments to book or move' }).count()) ? page.getByRole('table', { name: 'Appointments to book or move' }).getByRole('row').count() : 0).toBeLessThan(before);
  expect(app.errors).toEqual([]);
});
