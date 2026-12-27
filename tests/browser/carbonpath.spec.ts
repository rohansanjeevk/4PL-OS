// Pathways to a client's carbon target (#183): with a target set, the pathway shows each lever's saving with its
// range against the target, staff see cost marked internal, and the client's report pack carries the pathway with
// no cost.
import { test, expect } from './fixtures';

test('carbon pathway to a client target, with the client version free of cost', async ({ app }) => {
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
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'Emissions', exact: true }).click();
  const box = main.getByTestId('client-emissions');

  const values = await main.getByLabel('Client', { exact: true }).locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  let chosen = '';
  for (const v of values) {
    await main.getByLabel('Client', { exact: true }).selectOption(v);
    if (await box.getByRole('button', { name: 'Set target' }).isEnabled()) {
      chosen = v;
      break;
    }
  }
  expect(chosen, 'a client with enough deliveries for a baseline').not.toBe('');

  const path = box.getByTestId('carbon-pathway');
  await expect(path).toContainText('Pathway to the target');
  await expect(path.getByTestId('pathway-summary')).toContainText('No target set');

  await box.getByLabel('Cut intensity by').fill('30');
  await box.getByRole('button', { name: 'Set target' }).click();
  await expect(box.getByTestId('co2-target')).toContainText('Cut intensity by 30%');
  await expect(path.getByTestId('pathway-summary')).toContainText('against a goal of');
  const table = path.getByRole('table', { name: 'Levers in the pathway' });
  await expect(table).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(4);
  await expect(table).toContainText('Cost a month (internal)');
  await expect(table).toContainText('Lower-carbon carriers');
  await expect(path.getByRole('img', { name: /Pathway: projected emissions intensity/ })).toBeVisible();
  await expect(path.getByRole('list', { name: 'Pathway assumptions' })).toContainText('simulated');

  const planner = path.getByTestId('electric-planner');
  await planner.locator('summary').click();
  await expect(planner.getByRole('table')).toBeVisible();
  await planner.getByLabel('Usable range (km)').fill('1');
  await expect(planner).toContainText('unsaved preview');
  await expect(planner).toContainText('Not feasible');
  await expect(table).toContainText('0 of');
  await planner.getByRole('button', { name: 'Discard preview' }).click();
  await expect(planner.getByLabel('Usable range (km)')).toHaveValue('300');

  // leaving a lever out keeps it on the list as what it would add
  await path.getByRole('checkbox', { name: 'Electric trucks on reachable road lanes' }).uncheck();
  await expect(table).toContainText('Not chosen: Electric trucks on reachable road lanes');
  await path.getByRole('button', { name: '95% full' }).click();
  await expect(table).toContainText('to 95%');

  // the client's report pack: the pathway without cost
  await main.getByRole('button', { name: 'Client report pack' }).click();
  await main.getByLabel('Client', { exact: true }).selectOption(chosen);
  const article = main.locator('article');
  await expect(article).toContainText('A pathway to your target');
  await expect(article).toContainText('Pathway to the carbon target');
  const pack = await article.innerText();
  const section = pack.slice(pack.indexOf('A pathway to your target'), pack.indexOf('How these figures are calculated'));
  expect(section).not.toMatch(/cost|₹|INR/i);
  expect(app.errors).toEqual([]);
});
