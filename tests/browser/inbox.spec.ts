// The alerts inbox (#378) needs the standalone app signed in to Supabase: the bell reads the person's own
// notifications through the Supabase seam. The Claude artifact has no backend for it, so it shows no bell.
// The inbox itself is covered by tests/logic/inboxtest.ts and, against a running Supabase, tests/backend/alertsettings.test.ts.
import { test, expect, loadDemo } from './fixtures';

test('the artifact build shows no alerts bell', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  const header = page.locator('header').first();
  await expect(header.getByRole('button', { name: /Find a shipment/ })).toBeVisible();
  await expect(header.getByRole('button', { name: /^Alerts/ })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Alerts' })).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
