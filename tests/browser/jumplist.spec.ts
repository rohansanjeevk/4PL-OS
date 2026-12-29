// Sim and data is one long page with a list of its sections (#946): the list goes to a section and marks the one in
// view, and on a phone it is a drop-down.
import { test, expect, loadDemo } from './fixtures';

test('sim and data: the section list goes to a section and follows the page', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await loadDemo(app);
  await app.open('data');
  const list = page.getByRole('navigation', { name: 'Sections' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(list.getByRole('button', { name: 'Simulator' })).toHaveAttribute('aria-current', 'location');
  await expect(page.getByTestId('security-privacy')).toBeAttached({ timeout: 30_000 });
  await list.getByRole('button', { name: 'Carriers and standards' }).click();
  await expect(page.getByRole('heading', { name: 'Milestones mapped to standards' })).toBeInViewport();
  await expect(list.getByRole('button', { name: 'Carriers and standards' })).toHaveAttribute('aria-current', 'location');
  await page.setViewportSize({ width: 390, height: 844 });
  await list.getByLabel('Go to section').selectOption({ label: 'Data sharing' });
  await expect(page.getByTestId('data-sharing')).toBeInViewport();
  await expect(list.getByLabel('Go to section')).toHaveValue('sd-sharing');
  // chosen while its content is still loading, so it is a line high: the mark is right again once the content is there (#879)
  await expect(page.getByTestId('data-sharing')).toBeAttached();
  const high = (h: string) => page.locator('#sd-sharing').evaluate((e, h) => Object.assign((e as HTMLElement).style, { height: h, overflow: h && 'hidden' }), h);
  await high('20px');
  await expect(list.getByLabel('Go to section')).toHaveValue('sd-security');
  await high('');
  await expect(list.getByLabel('Go to section')).toHaveValue('sd-sharing');
  expect(app.errors).toEqual([]);
});
