// ML bench (#936): the late-risk journey from question to past check, on practice data.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('ML bench: a person trains a late-risk prediction and checks it against the past', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('navigation', { name: 'Analytics views' }).getByRole('button', { name: 'ML bench', exact: true }).click();
  const bench = page.getByTestId('ml-bench');
  await expect(bench).toContainText('Practice data');
  await expect(bench.getByRole('button', { name: /5\. Past check/ })).toBeDisabled();
  await bench.getByRole('button', { name: 'Look at the data' }).click();
  await expect(bench).toContainText('Shipments to learn from');
  await bench.getByRole('button', { name: /^Add 400 practice shipments/ }).click();
  await expect(bench.getByRole('status')).toContainText('400 practice shipments added', { timeout: 60_000 });
  await bench.getByRole('button', { name: 'Look at the data again' }).click();
  await expect(bench).toContainText('There is enough to learn from');
  await bench.getByRole('button', { name: 'Use this data' }).click();
  await bench.getByRole('button', { name: 'Train the model' }).click();
  await expect(bench.getByRole('heading', { name: 'What drives the trained model' })).toBeVisible({ timeout: 90_000 });
  const used = (await bench.getByTestId('ml-used').textContent())!;
  expect(used).toMatch(/^Go by the (trained model|delay already showing): /);
  // both rankings, each with its past check, and the one recommended first
  const first = used.startsWith('Go by the trained') ? 'model' : 'simple';
  for (const way of ['simple', 'model']) {
    const list = bench.getByTestId(`ml-by-${way}`);
    await expect(list).toContainText(/Past check: \d+ of the \d+ it ranked riskiest were late/);
    await expect(list.getByText('Recommended', { exact: true })).toHaveCount(way === first ? 1 : 0);
    expect(await list.getByRole('listitem').count()).toBeGreaterThan(0);
  }
  await expect(bench.locator('[data-testid^="ml-by-"]').first()).toHaveAttribute('data-testid', `ml-by-${first}`);
  await expect(bench.getByRole('list', { name: 'What drives the prediction' }).getByRole('listitem').first()).toContainText(/%/);
  await bench.getByRole('button', { name: 'See the past check' }).click();
  await expect(bench.getByRole('heading', { level: 1 })).toHaveText(/Of the \d+ ranked riskiest, \d+ were late/);
  await expect(bench.getByTestId('ml-verdict')).toContainText(/by the delay already showing/);
  // the past check names the same way as the list
  await expect(bench.getByText(/\(recommended\)/)).toHaveCount(1);
  await expect(bench.getByText(first === 'model' ? 'Ranked by the trained model (recommended)' : 'Ranked by the delay showing (recommended)')).toBeVisible();
  await expect(bench.getByRole('table', { name: 'How often each risk level was late' }).getByRole('row')).toHaveCount(4);
  // another question starts again from the data
  await bench.getByRole('button', { name: /1\. Question/ }).click();
  await bench.getByLabel('How far ahead').selectOption('3');
  await expect(bench.getByRole('button', { name: /4\. Result/ })).toBeDisabled();
  expect(app.errors).toEqual([]);
});

test('ML bench: a person forecasts the volume of a site and checks it against the past', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('navigation', { name: 'Analytics views' }).getByRole('button', { name: 'ML bench', exact: true }).click();
  const bench = page.getByTestId('ml-bench');
  await bench.getByRole('radio', { name: /Shipment volume/ }).check();
  await expect(bench.getByRole('radio', { name: /Shipment volume/ })).toBeFocused();
  await bench.getByLabel('Volume for').selectOption('site');
  await bench.getByRole('button', { name: 'Look at the data' }).click();
  await bench.getByRole('button', { name: /^Add 400 practice shipments/ }).click();
  await expect(bench.getByRole('status')).toContainText('400 practice shipments added', { timeout: 60_000 });
  await bench.getByRole('button', { name: 'Look at the data again' }).click();
  await expect(bench).toContainText('There is enough to forecast from');
  await bench.getByRole('button', { name: 'Use this data' }).click();
  await bench.getByRole('button', { name: 'Make the forecast' }).click();
  await expect(bench.getByRole('heading', { level: 1 })).toHaveText(/Expect about \d+ shipments? a week/, { timeout: 60_000 });
  await expect(bench.getByRole('table', { name: 'Forecast by week' }).getByRole('row')).toHaveCount(5);
  await expect(bench.getByRole('img', { name: /past weeks and the forecast/ })).toBeVisible();
  // on a phone the chart opens at its newest end, where the forecast is
  await page.setViewportSize({ width: 390, height: 844 });
  await bench.getByRole('button', { name: /2\. Your data/ }).click();
  await bench.getByRole('button', { name: /4\. Result/ }).click();
  await expect(bench.getByRole('img', { name: /past weeks and the forecast/ }).locator('circle').last()).toBeInViewport();
  await bench.getByRole('button', { name: 'See the past check' }).click();
  // both ways were compared, so the trained model's engine loaded and ran
  await expect(bench.getByRole('list', { name: 'Average miss of each way of forecasting' }).getByRole('listitem')).toHaveCount(2);
  await expect(bench.getByTestId('ml-verdict')).toContainText('the average of the last 8 weeks');
  await bench.getByRole('button', { name: /1\. Question/ }).click();
  await bench.getByRole('radio', { name: /Late shipments/ }).check();
  await expect(bench.getByLabel('How far ahead')).toBeVisible();
  expect(app.errors).toEqual([]);
});

test('ML bench: a person finds carrier invoices that do not look like their peers', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('audit');
  await sampleRateCards(page);
  await app.open('analytics');
  await page.getByRole('navigation', { name: 'Analytics views' }).getByRole('button', { name: 'ML bench', exact: true }).click();
  const bench = page.getByTestId('ml-bench');
  await bench.getByRole('radio', { name: /Unusual invoices/ }).check();
  await bench.getByRole('button', { name: 'Look at the data' }).click();
  await bench.getByRole('button', { name: /^Add 400 practice shipments/ }).click();
  await expect(bench.getByRole('status')).toContainText('400 practice shipments added', { timeout: 60_000 });
  await bench.getByRole('button', { name: 'Look at the data again' }).click();
  await bench.getByRole('button', { name: 'Add practice invoices' }).click();
  await expect(bench.getByRole('status')).toContainText(/\d+ practice invoices added/, { timeout: 60_000 });
  await bench.getByRole('button', { name: 'Look at the data again' }).click();
  await expect(bench).toContainText('There is enough to compare');
  await bench.getByRole('button', { name: 'Use this data' }).click();
  await bench.getByRole('button', { name: 'Find unusual invoices' }).click();
  await expect(bench.getByRole('heading', { level: 1 })).toHaveText(/\d+ open invoices? stands? out from (its|their) peers/, { timeout: 60_000 });
  await expect(bench.getByRole('table', { name: 'Invoices that stand out' }).getByRole('row').nth(1)).toContainText(/its peers|usually|than usual/);
  await expect(bench).toContainText('Unusual is not wrong');
  await bench.getByRole('button', { name: 'See the past check' }).click();
  await expect(bench.getByTestId('ml-verdict')).toContainText('above its peers');
  await expect(bench.getByRole('list', { name: 'Invoices with something found' }).getByRole('listitem')).toHaveCount(3);
  expect(app.errors).toEqual([]);
});

test('ML bench: a kept question is checked again when the bench opens, and can be stopped', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  const views = page.getByRole('navigation', { name: 'Analytics views' });
  await app.open('analytics');
  await views.getByRole('button', { name: 'ML bench', exact: true }).click();
  const bench = page.getByTestId('ml-bench');
  await bench.getByRole('radio', { name: /Shipment volume/ }).check();
  await bench.getByRole('combobox', { name: 'Volume for' }).selectOption('client');
  await bench.getByRole('button', { name: 'Look at the data' }).click();
  await bench.getByRole('button', { name: /^Add 400 practice shipments/ }).click();
  await expect(bench.getByRole('status')).toContainText('400 practice shipments added', { timeout: 60_000 });
  await bench.getByRole('button', { name: 'Look at the data again' }).click();
  await bench.getByRole('button', { name: 'Use this data' }).click();
  await bench.getByRole('button', { name: 'Make the forecast' }).click();
  await bench.getByRole('button', { name: 'Keep as a watch' }).click({ timeout: 60_000 });
  await expect(bench).toContainText('Kept as a watch');

  await views.getByRole('button', { name: 'Dashboard', exact: true }).click();
  await views.getByRole('button', { name: 'ML bench', exact: true }).click();
  const watch = bench.getByRole('list', { name: 'Your watches' }).getByRole('listitem');
  await expect(watch).toHaveCount(1);
  await expect(watch).toContainText(/About \d+ shipments a week over the 4 weeks after this one/, { timeout: 60_000 });
  await expect(watch).toContainText('Nothing new since');
  await watch.getByRole('button', { name: 'Open' }).click();
  await expect(bench.getByRole('radio', { name: /Shipment volume/ })).toBeChecked();
  await expect(bench.getByRole('combobox', { name: 'Volume for' })).toHaveValue('client');
  await watch.getByRole('button', { name: 'Stop' }).click();
  await expect(bench.getByRole('list', { name: 'Your watches' })).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test('ML bench: a person forecasts a lane’s rate, checks it and keeps it as a watch', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  const views = page.getByRole('navigation', { name: 'Analytics views' });
  await app.open('analytics');
  await views.getByRole('button', { name: 'ML bench', exact: true }).click();
  const bench = page.getByTestId('ml-bench');
  await bench.getByRole('radio', { name: /Carrier rates/ }).check();
  await bench.getByRole('button', { name: 'Add practice prices' }).click();
  await expect(bench.getByRole('status')).toContainText('Practice prices added', { timeout: 60_000 });
  const lane = bench.getByLabel('Which lane and price');
  await lane.selectOption({ label: 'Bhiwandi DC → Gurugram DC, road, per trip (32 ft MXL (15 t)) (tender bids)' });
  await bench.getByRole('button', { name: 'Look at the data' }).click();
  await expect(bench).toContainText('There is enough to forecast from');
  await bench.getByRole('button', { name: 'Use this data' }).click();
  await bench.getByRole('button', { name: 'Make the forecast' }).click();
  await expect(bench.getByRole('heading', { level: 1 })).toHaveText(/Expect about ₹[\d,]+ per trip/, { timeout: 60_000 });
  await expect(bench.getByRole('table', { name: 'Rate forecast by week' }).getByRole('row')).toHaveCount(5);
  await bench.getByRole('button', { name: 'Keep as a watch' }).click();
  await expect(bench).toContainText('Kept as a watch');
  await bench.getByRole('button', { name: 'See the past check' }).click();
  await expect(bench.getByRole('list', { name: 'Average miss of each way of forecasting' }).getByRole('listitem')).toHaveCount(3);
  await views.getByRole('button', { name: 'Dashboard', exact: true }).click();
  await views.getByRole('button', { name: 'ML bench', exact: true }).click();
  await expect(bench.getByRole('list', { name: 'Your watches' }).getByRole('listitem')).toContainText(/About ₹[\d,]+ over the 4 weeks after this one/, { timeout: 60_000 });
  expect(app.errors).toEqual([]);
});

test('ML bench: a person sees what to expect from each carrier and how far off that was before', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('navigation', { name: 'Analytics views' }).getByRole('button', { name: 'ML bench', exact: true }).click();
  const bench = page.getByTestId('ml-bench');
  await bench.getByRole('radio', { name: /Carrier outlook/ }).check();
  await bench.getByRole('button', { name: 'Look at the data' }).click();
  await bench.getByRole('button', { name: /^Add 400 practice shipments/ }).click();
  await expect(bench.getByRole('status')).toContainText('400 practice shipments added', { timeout: 60_000 });
  await bench.getByRole('button', { name: 'Look at the data again' }).click();
  await expect(bench).toContainText('There is enough for');
  await bench.getByRole('button', { name: 'Use this data' }).click();
  await bench.getByRole('button', { name: 'Make the outlook' }).click();
  await expect(bench.getByRole('table', { name: 'On-time outlook by carrier' }).getByRole('row').nth(1)).toContainText(/\d+% to \d+%/, { timeout: 60_000 });
  await bench.getByRole('button', { name: 'See the past check' }).click();
  await expect(bench.getByTestId('ml-verdict')).toContainText('the trained model');
  expect(app.errors).toEqual([]);
});
