// The Executive home (#800): on sandbox data, choosing the Executive path shows the headline measures with their
// ranges and changes, estimates apart, the decisions waiting across processes (each opening where it is decided)
// and one line per live process with its health; the sandbox is labelled simulated.
import { test, expect, loadDemo } from './fixtures';

test('executive home: measures with ranges, decisions waiting and process health', async ({ app }) => {
  const { page } = app;
  test.setTimeout(300_000);
  await loadDemo(app);
  const main = page.locator('main');
  const rail = page.getByRole('navigation', { name: 'Apps' });

  await page.getByRole('button', { name: 'Choose a path' }).click();
  await page.getByRole('menu', { name: 'Paths' }).getByRole('menuitemradio', { name: /^Executive/ }).click();
  await rail.getByRole('button', { name: /^Home/ }).click();
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('Executive');

  const head = main.getByRole('region', { name: 'Headline measures' });
  await expect(head).toBeVisible({ timeout: 30_000 });
  await expect(head.getByTestId('exec-simulated')).toContainText('simulated');
  const onTime = head.getByTestId('exec-measure-onTime');
  await expect(onTime).toContainText('On-time rate');
  await expect(onTime).toContainText(/likely range \d/);
  await expect(onTime).toContainText(/Against the 28 days before: .*(a real improvement|a real decline|no clear change|too few shipments to say)/);
  await expect(head.getByTestId('exec-measure-delay')).toBeVisible();
  await expect(head.getByTestId('exec-measure-exceptions')).toBeVisible();
  await expect(head.getByTestId('exec-measure-costPerShipment')).toContainText('internal');
  await expect(head.getByTestId('exec-measure-recoveryRate')).toBeVisible();
  await expect(head.getByTestId('exec-measure-demandWmape')).toBeVisible();
  await expect(head.getByTestId('exec-measure-intensity')).toContainText('an estimate');
  await expect(head.getByRole('heading', { name: 'Estimated' })).toBeVisible();

  const procs = main.getByRole('region', { name: 'Processes at a glance' });
  // one line per live process; the hub has turned more processes live since this was written (#796/#798), so count at least the first eight
  await expect.poll(() => procs.getByTestId('exec-processes').getByRole('listitem').count()).toBeGreaterThanOrEqual(8);
  await expect(procs).toContainText('Control tower');

  const dec = main.getByRole('region', { name: 'Decisions waiting' });
  await expect(dec).toBeVisible();
  const rows = dec.getByTestId('exec-decisions').getByRole('button');
  if (await rows.count()) {
    await rows.first().click();
    await expect(page).not.toHaveURL(/#home$/);
  } else {
    await expect(dec).toContainText('No process has a decision waiting');
  }

  expect(app.errors).toEqual([]);
});
