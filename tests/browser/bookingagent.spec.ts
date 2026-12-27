// The Carrier desk's bookings (#1173) in the sandbox: with the limits at zero every booking waits for a person, and a limit
// by itself does not change that: booking alone has to be earned too (#1209; the earned path is in bookingagenttest.ts).
// A booking can be cancelled, with a reason.
import { test, expect, movableClock, sampleRateCards, type App } from './fixtures';
import { checkBothCopies } from './receiptfile';

/** A Sunday (11:30 India time): the practice load leaves next week, which has no diesel price yet (#1390). */
const SUNDAY = Date.UTC(2026, 11, 27, 6);

const LESSON = 'Let the Carrier desk propose a carrier';
/** Each start of the lesson plans one more practice load with no carrier; returns its reference. */
async function practiceLoad(app: App, before = '') {
  const { page } = app;
  const bar = page.getByRole('region', { name: 'Lesson' });
  if (!before) {
    await page.getByRole('button', { name: 'Academy', exact: true }).click();
    await page.locator('main').getByRole('listitem', { name: `Lesson: ${LESSON}` }).getByRole('button', { name: 'Start' }).click();
  }
  await bar.getByRole('button', { name: before ? 'Start again' : 'Start the lesson' }).click();
  if (before) await expect(bar).not.toContainText(before.replace(/-LD$/, ''), { timeout: 20_000 });
  await expect(bar.getByTestId('lesson-step')).toBeVisible({ timeout: 20_000 });
  await page.locator('nav[aria-label="Apps"] button[title^="Orders"]').click();
  await expect(bar).toContainText(/LSN-[0-9A-Z]{5}-LD/);
  const ref = /LSN-[0-9A-Z]{5}-LD/.exec(await bar.innerText())![0];
  expect(ref).not.toBe(before);
  return { ref, bar };
}

test('bookings wait at a zero limit, still wait below one until it is earned, and can be cancelled', async ({ app }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await movableClock(page, SUNDAY);
  await app.open();
  const main = page.locator('main');
  const { ref, bar } = await practiceLoad(app);
  await page.locator('nav[aria-label="Apps"] button[title^="Audit"]').click();
  await sampleRateCards(page);
  const openAgent = async () => {
    await page.locator('nav[aria-label="Apps"] button[title^="Orders"]').click();
    await expect(main.getByRole('button', { name: 'Carrier desk', exact: true })).toBeVisible();
    await main.getByRole('button', { name: 'Carrier desk', exact: true }).click();
  };
  await openAgent();
  const view = main.getByLabel('Carrier desk', { exact: true });
  await expect(view).toContainText('Practice: carriers, prices and bookings here are simulated.');
  await expect(view).toContainText('Off: every booking waits for a person');

  // at zero: it waits, a person approves, and the load is covered
  const card = view.getByTestId('booking-proposal').filter({ hasText: ref });
  // the practice diesel prices land a few seconds after the rate cards; until then a contract price says it is incomplete.
  // On a Sunday the load leaves next week, which has no price yet: fuel is then estimated at this week's price (#1390)
  await expect(async () => {
    await view.getByRole('button', { name: 'Look for carriers' }).click();
    await expect(view.getByRole('status').first()).toContainText('0 booked alone, 1 waiting', { timeout: 3_000 });
    await expect(card).toContainText('Contract rate', { timeout: 3_000 });
    await expect(card).not.toContainText('incomplete', { timeout: 1_000 });
  }).toPass({ timeout: 60_000 });
  await expect(card).toContainText('fuel estimated');
  await expect(card.getByTestId('booking-waits')).toContainText('No limit for booking alone is set');
  // the twin tried it first, in a background worker, and the proposal says so (#1188)
  await expect(card.getByRole('group', { name: 'Tried in the twin' })).toContainText(/Better than doing nothing\..*With no carrier the load does not move\./);
  await expect(bar).toContainText('While the limits are at zero');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wait.png` });
  await card.getByRole('button', { name: 'Approve and book' }).click();
  const byPerson = view.getByRole('region', { name: 'Approved by a person' }).getByTestId('booking-made');
  await expect(byPerson.filter({ hasText: ref })).toContainText('Covered, not yet a shipment');

  // its receipt (#1451): the limits it was measured against, and both copies checked without the app
  await byPerson.getByRole('button', { name: `Receipt: Carrier booking for ${ref}` }).click();
  const receipt = page.getByRole('dialog', { name: /^Receipt/ });
  await expect(receipt).toContainText('None: a person decided. Acting alone was off');
  expect(await checkBothCopies(page)).toContain('Decided by a person, not by the limits.');
  await expect(receipt).toContainText('Left out of this copy. It holds what carriers charge.');
  await page.keyboard.press('Escape');

  // cancelled, with a reason: the load needs a carrier again
  await byPerson.getByRole('button', { name: 'Cancel booking' }).click();
  await byPerson.getByLabel('Reason for cancelling').fill('client moved the date');
  await byPerson.getByRole('button', { name: 'Confirm cancellation' }).click();
  await expect(byPerson).toContainText('client moved the date');

  // a limit is set, but nothing has earned booking alone: both loads wait for a person
  const second = await practiceLoad(app, ref);
  await openAgent();
  const limits = view.getByRole('region', { name: 'Limits for booking alone' });
  await limits.getByLabel('Most a booking, ₹').fill('500000');
  await limits.getByLabel('Most in 24 hours, ₹').fill('500000');
  await limits.getByRole('button', { name: 'Save limits' }).click();
  await expect(limits).toContainText('limited to ₹5,00,000 a booking');
  await expect(limits.getByRole('note', { name: 'Limit all agents share' })).toContainText('is not set, so nothing is booked alone');
  await view.getByRole('button', { name: 'Look for carriers' }).click();
  await expect(view.getByRole('status').first()).toContainText('0 booked alone, 2 waiting');
  await expect(limits.getByLabel('Earned')).toContainText('not earned yet');
  await expect(view.getByTestId('booking-proposal').filter({ hasText: second.ref }).getByTestId('booking-waits')).toContainText('Booking alone is not earned yet');
  await expect(view.getByTestId('booking-proposal').filter({ hasText: ref })).toContainText('A person refused or cancelled a booking for this load before');

  // a limit too small for it: the next load waits
  await limits.getByLabel('Most a booking, ₹').fill('100');
  await limits.getByRole('button', { name: 'Save limits' }).click();
  await expect(limits).toContainText('limited to ₹100 a booking');
  const third = await practiceLoad(app, second.ref);
  await openAgent();
  await view.getByRole('button', { name: 'Look for carriers' }).click();
  await expect(view.getByTestId('booking-proposal').filter({ hasText: third.ref })).toContainText('is over the limit of ₹100 a booking');
  // cards side by side each keep their own choice
  await expect(view.getByTestId('booking-proposal').getByRole('radio', { checked: true })).toHaveCount(3);
  if (process.env.SHOTS) {
    for (const scheme of ['light', 'dark'] as const)
      for (const [w, h] of [[1440, 1000], [390, 844]]) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(500);
        await main.getByRole('heading', { level: 1 }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${process.env.SHOTS}/${scheme}-${w}.png` });
        await view.getByRole('group', { name: 'Tried in the twin' }).first().scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${process.env.SHOTS}/${scheme}-${w}-twin.png` });
        await limits.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${process.env.SHOTS}/${scheme}-${w}-limits.png` });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
  }
  expect(app.errors).toEqual([]);
});
