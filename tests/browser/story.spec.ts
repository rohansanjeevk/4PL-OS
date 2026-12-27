// The story in ten steps, with its actions taken (ported from smoke15.py, with smoke9.py, smoke10.py and smoke12.py):
// a strike nobody announces is triggered, the radar finds it from carriers' revised schedules, the ops room is
// convened and its plan approved, and the strike is ended. Then the radar's early warnings are in Exceptions, the
// radar scores itself against the answer key, and the globe replays the last 14 days. guide.spec.ts checks every
// step finds what it points at; this one checks the actions do what the steps say. In the demo, revised schedules land
// in about a minute and the simulator advances once a minute, so the test moves the page's clock on instead of waiting.
import { ahead, movableClock, test, expect, WITH_3D } from './fixtures';

test.use(WITH_3D);

test('the story: trigger a strike, the radar finds it, a plan is approved, the strike ends', async ({ app }) => {
  const { page } = app;
  test.setTimeout(540_000);
  await movableClock(page);
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Guided demo' }).click();
  const bar = page.getByRole('region', { name: 'Guided demo' });
  const next = bar.getByRole('button', { name: 'Next', exact: true });
  const title = async (t: string | RegExp) => expect(bar.locator('span.text-\\[14px\\]').first()).toHaveText(t);

  // 1. load the network
  await bar.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await bar.innerText());
      return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);

  // 2-4. the globe, then break something
  await next.click();
  await title('The network, live');
  await expect(page).toHaveURL(/#globe$/);
  await next.click();
  await next.click();
  await title('Now break something');
  await bar.getByRole('button', { name: 'Trigger the strike' }).click();
  await expect(bar).toContainText('The strike is on. The OS has not been told.');

  // 5. the twin sizes a strike like it
  await next.click();
  await expect(page).toHaveURL(/#twin$/);
  await expect(main.getByText('How many deliveries end up late')).toBeVisible({ timeout: 60_000 });

  // 6. the radar finds it, and lists the disruption that was triggered
  await next.click();
  await title('The radar finds it');
  await expect(page).toHaveURL(/#radar$/);
  await expect(main.getByText(/^Port strike at Nhava Sheva .*, triggered/)).toBeVisible();
  await ahead(page, bar.getByText(/Found: .*\d+ of ours in its path/), 'the radar finds the strike');

  // 7-8. on the globe, then convene the ops room and approve its plan
  await next.click();
  await expect(page).toHaveURL(/#globe$/);
  await next.click();
  await title('Convene the ops room');
  await expect(page).toHaveURL(/#ops$/);
  await bar.getByRole('button', { name: 'Convene the room' }).click();
  await expect(bar).toContainText(/Plan \S+ is waiting for your approval/, { timeout: 120_000 });
  await main.getByRole('button', { name: /^Approve / }).click();
  await expect(bar).toContainText(/Plan \S+ approved: \d+ moves ordered/, { timeout: 30_000 });

  // 9-11. emissions, evolution, then end the strike
  await next.click();
  await expect(page).toHaveURL(/#analytics$/);
  await next.click();
  await expect(page).toHaveURL(/#evolution$/);
  await next.click();
  await title('That is the arc');
  await bar.getByRole('button', { name: 'End the simulated strike' }).click();
  await expect(bar).toContainText('The simulated world is back to normal.');
  await bar.getByRole('button', { name: 'Exit the guided demo' }).click();
  await expect(bar).toHaveCount(0);

  // the radar's early warnings are exceptions like any other
  await page.evaluate(() => (location.hash = 'exceptions'));
  await main.getByLabel('Rule').selectOption('RADAR');
  await expect(main.getByRole('listbox', { name: 'Exceptions' }).getByRole('option').first()).toBeVisible({ timeout: 30_000 });

  // the radar scores itself against the simulator's answer key
  await page.evaluate(() => (location.hash = 'radar'));
  await main.getByRole('button', { name: 'Score the last 60 days' }).click();
  await expect(main.getByText('Real events caught')).toBeVisible({ timeout: 120_000 });
  await expect(main.getByText(/^\d+ of \d+$/).first()).toBeVisible();

  // the globe replays the last 14 days and comes back to now
  await page.evaluate(() => (location.hash = 'globe'));
  await main.getByRole('button', { name: 'Replay 14 days' }).click();
  await expect(main.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(main.getByText(/^\d+ d ago$/)).toBeVisible();
  await main.getByRole('button', { name: 'Pause' }).click();
  await main.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(main.getByLabel('Time')).toHaveValue('0');
  expect(app.errors).toEqual([]);
});
