// Driver photos on a practice shipment (#954): the sandbox attaches a simulated pickup and delivery photo, which show
// side by side; with no AI (the served artifact has no window.claude) asking for a suggestion says none is made; a
// person's "Damage seen" raises the damage exception, and the claim opened from it lists both photos as evidence.
// The gate itself is checked in tests/logic/samplephotostest.ts.
import { test, expect, loadDemo, type App } from './fixtures';

const nav = (app: App, label: string) => app.page.locator(`nav[aria-label="Apps"] button[title^="${label}"]`).click();

test('sample driver photos: side by side, no AI suggestion, a damage decision and the claim evidence', async ({ app }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await loadDemo(app);
  const main = page.locator('main');

  // a practice shipment in flight
  await nav(app, 'Shipments');
  const row = main.locator('tbody tr').filter({ has: page.locator('td.mono') }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  const ref = (await row.locator('td.mono').first().innerText()).trim();
  await row.click();
  const drawer = page.locator('aside').filter({ hasText: ref }).last();
  await expect(drawer).toBeVisible();
  const pod = drawer.getByRole('region', { name: 'Proof of delivery from the driver' });
  await pod.getByRole('button', { name: 'Attach sample driver photos (simulated)' }).click();
  await expect(pod).toContainText('Simulated: these are sample photos on a practice shipment');

  // both photos side by side
  const side = pod.getByTestId('pod-side-by-side');
  await expect(side.getByRole('img', { name: 'Pickup photo, simulated sample' })).toBeVisible();
  await expect(side.getByRole('img', { name: 'Delivery photo, simulated sample' })).toBeVisible();
  await expect(pod.getByTestId('pod-capture')).toHaveCount(2);

  // no AI here: asking says no suggestion is made, and none is written
  const delivery = pod.locator('[data-testid="pod-capture"][data-stage="delivery"]');
  const check = delivery.getByTestId('damage-check');
  await check.getByRole('button', { name: 'Ask Claude for a suggestion' }).click();
  await expect(check.getByTestId('damage-suggestion-fallback')).toContainText('No suggestion without AI');
  await expect(check.getByTestId('damage-suggestion')).toHaveCount(0);

  // a person decides: damage on the delivery photo raises the exception
  await check.getByLabel('What the damage is').fill('Corner crushed');
  await check.getByRole('button', { name: 'Damage seen' }).click();
  await expect(check).toContainText('A damage exception is open.');
  await drawer.getByRole('button', { name: 'Close (Esc)' }).click();

  await nav(app, 'Exceptions');
  await main.getByLabel('Rule').selectOption('DAMAGE');
  const exc = main.getByRole('option').filter({ hasText: ref }).first();
  await expect(exc).toContainText('Damage seen on the driver photo');
  await exc.getByRole('button').first().click();

  // the claim carries both photos
  await main.getByRole('button', { name: 'Open a claim against the carrier' }).click();
  const dlg = page.getByRole('dialog', { name: 'Open a claim' });
  await dlg.getByLabel('Amount claimed').fill('10,000');
  await dlg.getByRole('button', { name: 'Open the claim' }).click();
  await expect(main).toContainText(/Claim CL\w+: open/);
  await main.getByRole('button', { name: 'Open the claims desk' }).click();
  await main.getByRole('button', { name: /^Claims \(\d+ open\)/ }).click();
  await main.locator('li button').filter({ hasText: ref }).first().click();
  await expect(main).toContainText('Evidence from the event log');
  await expect(main).toContainText(/Driver photo at pickup on leg \d+, handed over by Sample sender \(simulated\)/);
  await expect(main).toContainText('Driver photo, signed by Sample receiver (simulated): damage confirmed: Corner crushed');
  expect(app.errors).toEqual([]);
});
