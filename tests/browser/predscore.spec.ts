// The prediction scorecard (#1404): opens on Prediction quality, gives a rate only where enough is known, keeps unknown
// outcomes apart, says what is practice data and lists what cannot be scored.
import { test, expect, loadDemo } from './fixtures';
import { agents, arrivals, books, later, money, ops } from '../logic/_predlog';

test('what the app said against what happened', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  const main = page.locator('main');
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'Prediction quality', exact: true }).click();
  const card = main.getByRole('region', { name: 'What it said, and what happened' });
  await expect(card).toContainText('Practice data: every shipment here is simulated.');
  // the arrival line, worked out again from the log: a rate with its range, or a count that says it is too few
  const arrival = card.getByTestId('said-arrival72');
  await expect(arrival).toContainText('Worked out again');
  await expect(arrival).toContainText(/\d+% to \d+%, \d+ of \d+|too few for a rate|no known outcome yet/);
  // no line shows a percentage without at least eight known outcomes
  for (const text of await card.locator('[data-testid^="said-"]').allInnerTexts()) {
    const m = /(\d+)% to (\d+)%, (\d+) of (\d+)/.exec(text);
    if (m) expect(Number(m[4])).toBeGreaterThanOrEqual(8);
  }
  await arrival.getByRole('button').click();
  await expect(card).toContainText('What counts as right.');
  await expect(card).toContainText('By the week it was said');
  await expect(card.getByRole('listitem').filter({ hasText: /Delivery on/ }).first()).toContainText(/Right|Wrong|Too early|Not known/);
  await card.getByRole('button', { name: 'What cannot be scored yet, and why' }).click();
  await expect(card).toContainText('Invoices passed as correct'); // the arrival range is kept as said now (#1447), so it left this list
  // on a phone the page does not scroll sideways
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(arrival).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(app.errors).toEqual([]);
});

test('known outcomes give the known answers on the screen', async ({ app }) => {
  const { page } = app;
  await page.clock.install({ time: later });
  const docs = { 'events/known': { kind: 'batch', events: [...arrivals, ...ops, ...agents, ...money, ...books] } };
  await page.addInitScript(([key, d]) => localStorage.getItem(key) || localStorage.setItem(key, d), ['fourpl-os-local-v1', JSON.stringify(docs)] as const);
  await app.open('analytics');
  const main = page.locator('main');
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'Prediction quality', exact: true }).click();
  const card = main.getByRole('region', { name: 'What it said, and what happened' });
  await expect(card.getByTestId('said-bookingRange')).toContainText('7 of 10; claims 80%');
  await expect(card.getByTestId('said-booking')).toContainText('9 of 10');
  await expect(card.getByTestId('said-booking')).toContainText('1 late, booked another way');
  const moves = card.getByTestId('said-move');
  await expect(moves).toContainText('1 of 2');
  await expect(moves).toContainText('too few for a rate');
  await expect(moves).toContainText('1 on time without it, 1 late without it, 1 not known');
  await expect(card.getByTestId('said-dispute')).toContainText('1 of 2');
  await moves.getByRole('button').click();
  await expect(card).toContainText('That does not prove the move did it.');
  if (process.env.SHOTS)
    for (const [w, h] of [[1440, 1900], [390, 2500]] as const)
      for (const scheme of ['light', 'dark'] as const) {
        await page.setViewportSize({ width: w, height: h });
        await page.emulateMedia({ colorScheme: scheme });
        await card.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${process.env.SHOTS}/${w}-${scheme}.png` });
      }
  expect(app.errors).toEqual([]);
});
