// The place finder (#375): in Network → Master data → Places, typing a name offers matches from the list shipped
// with the app; picking one fills the position, country, code and time zone and drops a pin on the map; a click on
// the map moves the position. Nothing is fetched from outside the app.
import { test, expect, WITH_3D } from './fixtures';

test.use(WITH_3D);

test('a place is found by name, pinned on the map, and saved with its time zone', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await app.open();
  const main = page.locator('main');
  const outsideBefore = app.outside.length;
  await page.evaluate(() => (location.hash = 'network'));
  await main.getByRole('button', { name: /^Master data/ }).click();
  await main.getByRole('button', { name: /^Places \(/ }).click();
  await expect(main.getByTestId('place-found')).toContainText(/list of [\d,]+ towns, airports and seaports/, { timeout: 30_000 });
  await expect(main.getByTestId('place-map').locator('canvas')).toBeVisible();

  await main.getByRole('combobox', { name: /^Type/ }).selectOption('port');
  const name = main.getByPlaceholder('Type to find the place');
  await name.fill('Rotterdam');
  const list = main.getByRole('listbox', { name: 'Matching places' });
  await expect(list).toBeVisible();
  await expect(list.getByRole('option').first()).toContainText('Seaport · NL · NLRTM');
  await list.getByRole('option').first().getByRole('button').click();

  await expect(main.getByLabel('Latitude')).toHaveValue('51.9');
  await expect(main.getByLabel('Longitude')).toHaveValue('4.4833');
  await expect(main.getByLabel('Country')).toHaveValue('NL');
  await expect(main.getByLabel('Code')).toHaveValue('NLRTM');
  await expect(main.getByTestId('place-found')).toContainText('Time zone Europe/Amsterdam');
  await expect(main.getByTestId('place-pin')).toBeVisible();

  // a click on the map moves the position and borrows the nearest listed place's time zone
  const box = (await main.getByTestId('place-map').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2 + 20, box.y + box.height / 2);
  await expect(main.getByTestId('place-found')).toContainText('Position set on the map');
  await expect(main.getByLabel('Latitude')).not.toHaveValue('51.9');

  expect(app.outside.slice(outsideBefore), 'no request left the app').toEqual([]);
});
