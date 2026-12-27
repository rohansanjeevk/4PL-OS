// Empty screens in Live (#1549): they name what fills them there, never the simulator, the demo data or practice history,
// which exist only in the sandbox.
import { test, expect, WITH_3D } from './fixtures';

test.use(WITH_3D); // the globe

const ONLY_IN_SANDBOX = /simulator|simulated|Generate shipments|demo data|backfill|Trigger a disruption|running normally/i;

test('no empty screen in Live sends a new company to the simulator', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await app.open();
  const main = page.locator('main');
  const open = async (tab: string) => {
    const it = main.getByRole('button', { name: tab, exact: true }).or(main.getByRole('tab', { name: tab, exact: true })).or(main.getByRole('menuitem', { name: tab, exact: true })).first();
    const more = main.getByRole('button', { name: /^More \(/ });
    await expect(it.or(more).first()).toBeVisible();
    if (!(await it.isVisible())) await more.click(); // a path keeps some tabs behind it
    await it.click();
  };
  const connect = main.getByRole('button', { name: 'Connect your data' });

  // the sandbox keeps its own way
  await page.evaluate(() => (location.hash = 'analytics'));
  await open('Dashboard');
  await expect(main.getByRole('button', { name: 'Backfill 60 days of history' })).toBeVisible();

  await page.getByRole('button', { name: 'Live', exact: true }).click();
  for (const [hash, tab] of [
    ['analytics', 'Dashboard'],
    ['analytics', 'Carriers'],
    ['analytics', 'Emissions'],
    ['twin', 'Network design'],
    ['twin', 'Network change'],
    ['orders', 'Stock and transport cost'],
    ['radar', ''],
  ]) {
    await page.evaluate((h) => (location.hash = h), hash);
    if (tab) await open(tab);
    await expect(connect, `${hash} ${tab}`).toBeVisible();
    expect(await main.innerText(), `${hash} ${tab}`).not.toMatch(ONLY_IN_SANDBOX);
  }
  // still on Radar: with nothing to watch, it does not say that it looked and found nothing
  await expect(main.getByRole('heading', { name: 'Nothing on the network yet' })).toBeVisible();
  await expect(main.getByText('No disruptions found')).toHaveCount(0);
  await page.evaluate(() => (location.hash = 'globe'));
  await expect(main.getByRole('heading', { name: 'Nothing on the network yet' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'bring in your shipments' })).toBeVisible();
  await expect(main.getByText(ONLY_IN_SANDBOX)).toHaveCount(0);

  await page.evaluate(() => (location.hash = 'ops'));
  await expect(main.getByText('When the radar finds a disruption')).toBeVisible();
  await expect(main.getByText(ONLY_IN_SANDBOX)).toHaveCount(0);

  await page.evaluate(() => (location.hash = 'twin'));
  await open('What if');
  await expect(main.getByRole('heading', { level: 1 })).toContainText('Bring in shipments first.');
  await main.getByRole('button', { name: 'Bring in shipments' }).click();
  await expect(page).toHaveURL(/#intake$/);
  await expect(main.getByText('Drop a file here, or choose one').first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
