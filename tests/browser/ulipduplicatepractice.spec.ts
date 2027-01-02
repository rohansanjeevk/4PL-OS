import { test, expect, loadDemo } from './fixtures';

test('invented ULIP-style duplicate references are refused in sandbox practice', async ({ app }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.page.evaluate(() => (location.hash = 'data'));
  const box = app.page.getByTestId('ulip-duplicate-practice');
  await expect(box).toContainText('invented format, not a ULIP specification');
  await box.getByRole('button', { name: 'Review duplicate practice sample' }).click();
  await expect(box).toContainText('No milestone candidates; nothing selected or posted.');
  await expect(box).toContainText('Consignment 1: Consignment reference is missing or duplicated.');
  await expect(box).toContainText('Consignment 2: Consignment reference is missing or duplicated.');
  expect(app.errors).toEqual([]);
});
