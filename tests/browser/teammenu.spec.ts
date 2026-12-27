// The team's menu (#1406): an admin starts from a ready-made menu, the bar gets short, a hidden app is found by search,
// by link and by its keys and added back in one click, and a new live workspace starts short.
import { test, expect, loadDemo } from './fixtures';

test('a short menu, and the way back to a hidden app', async ({ app }) => {
  const { page } = app;
  await app.open('home');
  const rail = page.getByRole('navigation', { name: 'Apps' });
  const main = page.locator('main');
  const card = main.getByRole('region', { name: 'Your team’s menu' });
  const note = page.getByRole('note', { name: 'Not in your menu' });
  await expect(rail.getByRole('button', { name: /^Globe/ })).toBeVisible();
  await expect(card).toContainText('it is not a permission');
  await expect(card).toContainText('Every app shows now');

  // from a ready-made menu, then one app more
  await card.getByRole('radio', { name: 'Finance teams' }).check();
  await expect(card.getByRole('checkbox', { name: 'Radar', exact: true })).not.toBeChecked();
  await card.getByRole('checkbox', { name: 'Tower', exact: true }).check();
  await card.getByRole('button', { name: 'Save the team’s menu' }).click();
  await expect(card.getByRole('status')).toContainText('Saved. The team’s menu has 5 of 17 apps.');
  await expect(rail.getByRole('button')).toHaveText([/Home/, /Tower/, /Intake/, /Orders/, /Audit/, /Analytics/, /Keys/]);

  // tabs outside it are behind More
  await rail.getByRole('button', { name: /^Audit/ }).click();
  await expect(main.getByRole('button', { name: /^Invoices/ })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Compliance', exact: true })).toHaveCount(0);
  await expect(main.getByRole('button', { name: /^More \(\d+\)/ })).toBeVisible();

  // search finds a hidden app and says so; it opens as usual, and one click puts it in the bar
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Search').fill('radar');
  await expect(palette.getByRole('button', { name: /Go to Radar/ })).toContainText('Not in your menu');
  await palette.getByRole('button', { name: /Go to Radar/ }).click();
  await expect(page).toHaveURL(/#radar$/);
  await expect(note).toContainText('Radar is not in your team’s menu');
  await note.getByRole('button', { name: 'Add to my menu' }).click();
  await expect(note).toHaveCount(0);
  await expect(rail.getByRole('button', { name: /^Radar/ })).toBeVisible();

  // a link and the keys open hidden apps too; an admin can add one for everybody
  await page.keyboard.press('g');
  await page.keyboard.press('s');
  await expect(note).toContainText('Shipments is not in');
  await page.evaluate(() => (location.hash = 'processes'));
  await expect(note).toContainText('Processes is not in');
  await note.getByRole('button', { name: 'Add for the team' }).click();
  await expect(rail.getByRole('button', { name: /^Processes/ })).toBeVisible();

  // it is still there after a reload, and an added app can be taken out again
  await page.reload();
  await page.evaluate(() => (location.hash = 'home'));
  await expect(rail.getByRole('button', { name: /^Radar/ })).toBeVisible();
  await expect(card).toContainText('You added, in this browser');
  await card.getByRole('button', { name: /^Radar · Remove/ }).click();
  await expect(rail.getByRole('button', { name: /^Radar/ })).toHaveCount(0);

  // back to everything
  await card.getByRole('radio', { name: 'Everything' }).check();
  await card.getByRole('button', { name: 'Save the team’s menu' }).click();
  await expect(rail.getByRole('button', { name: /^Shipments/ })).toBeVisible();
  expect(app.errors).toEqual([]);
});

test('a decision waiting in a hidden app is on Home, and opens there', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(page.getByRole('navigation', { name: 'Apps' }).getByRole('button', { name: /^Exceptions/ })).toContainText(/\d/, { timeout: 60_000 });
  await page.evaluate(() => (location.hash = 'home'));
  const main = page.locator('main');
  const outside = main.getByRole('region', { name: 'Waiting in apps outside your menu' });
  const card = main.getByRole('region', { name: 'Your team’s menu' });
  await expect(card).toBeVisible();
  await expect(outside).toHaveCount(0);
  await card.getByRole('radio', { name: 'Finance teams' }).check();
  await card.getByRole('button', { name: 'Save the team’s menu' }).click();
  await expect(card.getByRole('status')).toContainText('Saved');
  await expect(main).toContainText('Every app in your team’s menu.');
  // it is there on a path that does not count exceptions, too
  await page.getByRole('button', { name: 'Choose a path' }).click();
  await page.getByRole('menu', { name: 'Paths' }).getByRole('menuitemradio', { name: /^Finance/ }).click();
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('Finance');
  await outside.getByRole('button', { name: /Open exceptions/ }).click();
  await expect(page).toHaveURL(/#exceptions$/);
  await expect(page.getByRole('note', { name: 'Not in your menu' })).toBeVisible();
  expect(app.errors).toEqual([]);
});

test('a plan waiting in a hidden ops room shows on Home in the bar, and on the page', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'ops'));
  const main = page.locator('main');
  const rail = page.getByRole('navigation', { name: 'Apps' });
  const convene = main.getByRole('button', { name: /Convene the room|Convene again/ }).first();
  await expect(convene).toBeVisible({ timeout: 90_000 });
  await convene.click();
  await expect(rail.getByRole('button', { name: /^Ops room/ })).toHaveText(/1$/, { timeout: 90_000 });
  await page.evaluate(() => (location.hash = 'home'));
  const card = main.getByRole('region', { name: 'Your team’s menu' });
  await card.getByRole('radio', { name: 'Finance teams' }).check();
  await card.getByRole('button', { name: 'Save the team’s menu' }).click();
  await expect(rail.getByRole('button', { name: /^Ops room/ })).toHaveCount(0);
  await expect(rail.getByRole('button', { name: /^Home/ })).toHaveText(/1$/);
  await main.getByRole('button', { name: /Ops room plans waiting for a decision/ }).first().click();
  await expect(page).toHaveURL(/#ops$/);
  await expect(main.getByRole('heading', { name: '1 plan waits for your decision' })).toBeVisible();
  await expect(main.getByRole('button', { name: /Awaiting you/ })).toBeVisible();
  expect(app.errors).toEqual([]);
});

test('a new live workspace starts with a short menu; the sandbox keeps every app', async ({ app }) => {
  const { page } = app;
  await app.open();
  const rail = page.getByRole('navigation', { name: 'Apps' });
  await expect(rail.getByRole('button', { name: /^Globe/ })).toBeVisible();
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(rail.getByRole('button', { name: /^Orders/ })).toBeVisible();
  await expect(rail.getByRole('button', { name: /^Globe/ })).toHaveCount(0);
  await page.evaluate(() => (location.hash = 'home'));
  await expect(page.getByRole('region', { name: 'Your team’s menu' })).toContainText('A new team starts with “4PLs and forwarders”');
  await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
  await expect(rail.getByRole('button', { name: /^Globe/ })).toBeVisible();
  expect(app.errors).toEqual([]);
});
