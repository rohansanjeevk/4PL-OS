// Weekly rate requests to transporters (#406): an admin sets up a request on a road lane, the sandbox adds practice
// answers, and each answer shows beside the contract. Links themselves need the team database (tests/backend/ratelinks.test.ts).
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('an admin sets up a weekly rate request, and practice answers show beside the contract', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await expect(page.locator('tbody tr').filter({ hasText: 'Road' }).first()).toBeVisible({ timeout: 30_000 });

  await app.open('analytics');
  await page.getByRole('button', { name: 'Freight spend', exact: true }).click();
  const sec = page.getByRole('region', { name: 'Rate requests to transporters' });
  await sec.getByRole('button', { name: 'New weekly request' }).click();
  const form = page.getByTestId('rate-request-form');
  await form.getByLabel('Request name').fill('Weekly road rates');
  await form.locator('input[type="checkbox"]').first().check();
  await form.getByLabel('Truck types').fill('32 ft MXL closed');
  await form.getByText('Delhivery').click();
  await form.getByText('TCI Freight').click();
  await form.getByRole('button', { name: 'Save the request' }).click();

  const req = page.getByTestId('rate-request');
  await expect(req).toContainText('Weekly road rates');
  await expect(req).toContainText('0 of 2 answered');
  await expect(req).toContainText('Links to transporters are made in the live workspace');
  await req.getByRole('button', { name: 'Add practice answers' }).click();
  await expect(req).toContainText('2 of 2 answered');
  const answers = page.getByTestId('rate-answers');
  await expect(answers).toContainText('(practice)');
  await expect(answers).toContainText('32 ft MXL closed');
  await expect(answers).not.toContainText(/margin/i);
});
