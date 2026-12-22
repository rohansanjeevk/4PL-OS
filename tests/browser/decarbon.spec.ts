// Decarbonisation programme (#726): in the sandbox a simulated example target shows its pathway, at least
// three levers on the cost curve and progress to date, measured apart from estimated; choosing a lever and
// setting a real target are recorded.
import { test, expect } from './fixtures';

test('decarbonisation programme: sandbox pathway, cost curve and progress', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(
      async () => {
        const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
        return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
      },
      { timeout: 90_000, message: 'demo data loaded' },
    )
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'Emissions', exact: true }).click();

  const prog = main.getByTestId('decarbon-programme');
  await expect(prog).toContainText('Decarbonisation programme');
  await expect(prog).toContainText('Simulated example target');
  await expect(prog.getByTestId('decarbon-target')).toContainText('Cut absolute emissions by 42%');
  await expect(prog.getByTestId('decarbon-target')).toContainText('never added together');
  await expect(prog.getByRole('img', { name: /Pathway: allowed tonnes a year/ })).toBeVisible();
  await expect(prog.getByTestId('decarbon-progress')).toContainText('Progress against the pathway');
  await expect(prog.getByRole('table', { name: 'Progress by series' })).toContainText('Estimated');

  const curve = prog.getByTestId('decarbon-curve');
  const table = curve.getByRole('table', { name: 'Levers by cost per tonne' });
  await expect(table.locator('tbody tr')).toHaveCount(6);
  await expect(table).toContainText('Alternative fuels');
  await expect(table).toContainText('Network changes');
  await expect(table).toContainText('Cost a tonne (internal)');
  const rows = await table.locator('tbody tr').allInnerTexts();
  const saving = rows.filter((r) => !/\b0 t\b/.test(r.split('\n')[2] ?? ''));
  expect(saving.length, `levers saving tonnes: ${rows.join(' | ')}`).toBeGreaterThanOrEqual(3);

  // the tick shows once the choice is recorded, a moment after the click, so check() can look too early
  const shift = curve.getByRole('checkbox', { name: 'Choose Mode shift' });
  await shift.click();
  await expect(shift).toBeChecked();
  await expect(curve.getByTestId('decarbon-gap')).toContainText('Chosen levers save an estimated');
  await expect(curve.getByTestId('decarbon-gap')).toContainText('never set against measured tonnes');

  // an admin replaces the example with a recorded target
  await prog.getByRole('button', { name: 'Fill base from last 12 months' }).click();
  await prog.getByRole('button', { name: 'Set target' }).click();
  await expect(prog).toContainText('Science-based target saved for the whole team.');
  await expect(prog).not.toContainText('Simulated example target');
  expect(app.errors).toEqual([]);
});
