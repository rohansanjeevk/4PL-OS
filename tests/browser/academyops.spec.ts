// The Academy's Control tower, Road operations and Ocean and air tracks (#543, part A): a learner completes lessons
// of each track on an empty sandbox by following their steps. Each step ticks only after the real action.
import { test, expect, type App, WITH_3D } from './fixtures';

test.use(WITH_3D);

async function openLesson(app: App, title: string) {
  const { page } = app;
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  const main = page.locator('main');
  await expect(main.getByRole('heading', { name: 'Academy' })).toBeVisible();
  await main.getByRole('listitem', { name: `Lesson: ${title}` }).getByRole('button', { name: 'Start' }).click();
  const bar = page.getByRole('region', { name: 'Lesson' });
  await expect(bar).toContainText('Why it matters');
  await bar.getByRole('button', { name: /^Start (the lesson|again)$/ }).click();
  await expect(bar.getByTestId('lesson-step')).toBeVisible({ timeout: 20_000 });
  const ref = /LSN-[0-9A-Z]{5}/.exec(await bar.innerText())![0];
  return { bar, step: bar.getByTestId('lesson-step'), ref, main };
}
async function finish(app: App, title: string) {
  const bar = app.page.getByRole('region', { name: 'Lesson' });
  await expect(bar.getByTestId('lesson-complete')).toBeVisible({ timeout: 20_000 });
  await expect(bar).toContainText(`Lesson complete: ${title}`);
  await bar.getByRole('button', { name: 'Close the lesson' }).click();
}
const nav = (app: App, label: string) => app.page.locator(`nav[aria-label="Apps"] button[title^="${label}"]`).click();
async function openShipment(app: App, ref: string) {
  const main = app.page.locator('main');
  await nav(app, 'Shipments');
  await main.getByLabel('Filter shipments').fill(ref);
  await main.locator('tbody tr').filter({ hasText: ref }).first().click();
  const drawer = app.page.locator('aside').filter({ hasText: ref }).last();
  await expect(drawer).toBeVisible();
  return drawer;
}
const answer = (bar: ReturnType<App['page']['locator']>, text: string) => bar.getByRole('group', { name: 'Choose an answer' }).getByRole('button', { name: text, exact: true }).click();

test('control tower: handle the worst first, and a weather warning on a lane', async ({ app }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await app.open();

  // exceptions by severity
  let { bar, step, main } = await openLesson(app, 'Handle the worst first');
  await nav(app, 'Exceptions');
  await expect(step).toContainText('Which of your two practice shipments');
  const options = main.getByRole('option');
  const refs = (await bar.getByRole('group', { name: 'Choose an answer' }).getByRole('button').allInnerTexts()).map((t) => t.trim());
  // the screen shows each one's severity tag: pick the more severe
  const rank = ['low', 'medium', 'high', 'critical'];
  const sevOf = async (ref: string) => rank.indexOf((await options.filter({ hasText: ref }).first().locator('span').first().innerText()).trim().toLowerCase());
  const [a, b] = refs;
  const urgent = (await sevOf(a)) > (await sevOf(b)) ? a : b;
  const other = urgent === a ? b : a;
  await answer(bar, urgent);
  await expect(step).toContainText(`Acknowledge the exception on ${urgent} first`);
  await options.filter({ hasText: urgent }).first().click();
  const panel = main.locator('div.bg-panel').filter({ hasText: urgent }).last();
  await panel.getByRole('button', { name: 'Acknowledge', exact: true }).click();
  await expect(step).toContainText(`Take the one on ${other} too`);
  await options.filter({ hasText: other }).first().click();
  await main.locator('div.bg-panel').filter({ hasText: other }).last().getByRole('button', { name: 'Assign to me', exact: true }).click();
  await finish(app, 'Handle the worst first');

  // a weather warning on a lane
  ({ bar, step, main } = await openLesson(app, 'Weather warned on a lane'));
  await nav(app, 'Radar');
  await expect(step).toContainText('What weather is it for?');
  const wx = main.getByRole('region', { name: 'Weather warned ahead' });
  await expect(wx.getByRole('list', { name: 'Weather warnings' })).toContainText('Dense fog');
  await answer(bar, 'Dense fog');
  await expect(step).toContainText('Enter a warning yourself');
  await wx.getByRole('button', { name: 'Add a practice warning' }).click();
  await finish(app, 'Weather warned on a lane');

  // the ops room plan
  ({ bar, step, main } = await openLesson(app, 'Approve an ops room plan'));
  await nav(app, 'Ops room');
  await expect(step).toContainText('What move does it propose');
  const planRef = /OPS-[0-9A-Z]{5}/.exec(await step.innerText())![0];
  await main.getByRole('button').filter({ hasText: planRef }).first().click();
  await expect(main).toContainText('Practice plan, simulated');
  await answer(bar, 'Express final leg');
  await expect(step).toContainText('approve the plan');
  await main.getByRole('button', { name: /^Approve 1 move/ }).click();
  await expect(step).toContainText('When may the room order a move');
  await answer(bar, 'Only within the money limit an admin set');
  await finish(app, 'Approve an ops room plan');
  expect(app.errors).toEqual([]);
});

test('road operations: carton labels and piece counts, and a lorry receipt', async ({ app }) => {
  test.setTimeout(240_000);
  await app.open();

  let { bar, step, ref } = await openLesson(app, 'Carton labels and piece counts');
  let drawer = await openShipment(app, ref);
  await expect(step).toContainText('How many pieces');
  await drawer.getByRole('button', { name: 'Pieces', exact: true }).click();
  await expect(drawer).toContainText('12 pieces on the booking');
  await answer(bar, '12');
  await expect(step).toContainText('Count the pieces at pickup');
  const count = drawer.getByRole('region', { name: 'Count the pieces' });
  await count.getByRole('button', { name: 'Practice: scan all but one' }).click();
  await expect(count.getByTestId('piece-count')).toContainText('11 of 12 pieces scanned, 1 missing');
  await count.getByRole('button', { name: 'Record the pickup count' }).click();
  await expect(step).toContainText('If a piece is missing');
  await answer(bar, 'Raises an exception for the missing piece');
  await finish(app, 'Carton labels and piece counts');

  ({ bar, step, ref } = await openLesson(app, 'Papers made from a shipment'));
  drawer = await openShipment(app, ref);
  await expect(step).toContainText('Make and print a lorry receipt');
  await app.page.evaluate(() => (window.print = () => {}));
  await drawer.getByRole('button', { name: /^Documents/ }).click();
  const make = drawer.getByRole('region', { name: 'Make a document' });
  await make.getByRole('button', { name: 'Lorry receipt', exact: true }).click();
  await make.getByRole('button', { name: 'Print lorry receipt' }).click();
  await expect(step).toContainText('is…');
  await answer(bar, 'Left blank to fill in by hand');
  await finish(app, 'Papers made from a shipment');
  expect(app.errors).toEqual([]);
});

test('ocean and air: read a booking, settle a difference, and free time', async ({ app }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await app.open();

  // read a booking
  let { bar, step, ref, main } = await openLesson(app, 'Read an ocean booking');
  let drawer = await openShipment(app, ref);
  await expect(step).toContainText('Which ship is the container on?');
  const legLine = await drawer.getByText(/^Leg 1 · Ocean/).locator('xpath=../following-sibling::div[1]').innerText();
  const pickIn = async () => (await bar.getByRole('group', { name: 'Choose an answer' }).getByRole('button').allInnerTexts()).find((c) => legLine.includes(c.trim()))!.trim();
  await answer(bar, await pickIn());
  await expect(step).toContainText('container number');
  await answer(bar, await pickIn());
  await expect(step).toContainText('Record when it was discharged');
  const row = drawer.locator('tr').filter({ hasText: 'Discharged' }).first();
  await row.getByRole('button', { name: 'Record', exact: true }).click();
  await drawer.getByRole('button', { name: 'Record actual' }).click();
  await finish(app, 'Read an ocean booking');

  // settle a difference from the booking
  ({ bar, step, ref, main } = await openLesson(app, 'Settle a difference from the booking'));
  drawer = await openShipment(app, ref);
  await drawer.getByRole('button', { name: /^Documents/ }).click();
  await expect(drawer).toContainText('Differences');
  await answer(bar, 'Gross weight');
  await expect(step).toContainText('Decide which is right');
  await drawer.getByLabel('Note on Gross weight').fill('Checked with the shipping line');
  await drawer.getByRole('button', { name: 'Booking is right' }).click();
  await finish(app, 'Settle a difference from the booking');
  await page.keyboard.press('Escape');

  // free time and demurrage
  ({ bar, step, ref, main } = await openLesson(app, 'Free time and demurrage'));
  await nav(app, 'Audit');
  await expect(step).toContainText(`find ${ref}`);
  await main.getByRole('button', { name: /^Demurrage and detention/ }).click();
  const box = main.locator('tr').filter({ hasText: ref }).first();
  await expect(box).toContainText('In the terminal');
  await answer(bar, 'In the terminal at Nhava Sheva (JNPT)');
  await expect(step).toContainText('Is it being charged yet?');
  await answer(bar, 'Yes: its free days are used up');
  await expect(step).toContainText('acknowledge its free time exception');
  await nav(app, 'Exceptions');
  await main.getByLabel('Rule').selectOption({ label: 'Container free time' });
  await main.getByRole('option').filter({ hasText: ref }).first().click();
  await main.locator('div.bg-panel').filter({ hasText: ref }).last().getByRole('button', { name: 'Acknowledge', exact: true }).click();
  await finish(app, 'Free time and demurrage');
  expect(app.errors).toEqual([]);
});

test('control tower: an escalation and the twin', async ({ app, context }) => {
  test.setTimeout(240_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await app.open();

  let { bar, step, ref, main } = await openLesson(app, 'Push the carrier: an escalation');
  await nav(app, 'Exceptions');
  await expect(step).toContainText(`Draft an escalation to the carrier for ${ref}`);
  await main.getByRole('option').filter({ hasText: ref }).first().click();
  await main.locator('div.bg-panel').filter({ hasText: ref }).last().getByRole('button', { name: 'Draft escalation' }).click();
  const dialog = app.page.getByRole('dialog', { name: 'Draft escalation' });
  await dialog.getByRole('button', { name: 'Draft with Claude' }).click();
  await expect(dialog.getByText('Claude isn’t available in this view.', { exact: false })).toBeVisible();
  await dialog.getByLabel('Subject').fill(`Breakdown on ${ref}: revised arrival needed`);
  await dialog.getByLabel('Body').fill(`Your truck on ${ref} has broken down. Please send the revised arrival time and the recovery plan by 4 pm today.`);
  await dialog.getByRole('button', { name: 'Copy text' }).click();
  await expect(step).toContainText('Who sends the escalation');
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await answer(bar, 'You do, after reading it');
  await finish(app, 'Push the carrier: an escalation');

  ({ bar, step, main } = await openLesson(app, 'Ask the twin “what if”'));
  await nav(app, 'Twin');
  await expect(step).toContainText('What does the twin do');
  await answer(bar, 'Runs many possible futures of every shipment in flight, with and without the event');
  await expect(step).toContainText('make it happen in the sandbox');
  await main.getByLabel('Starts').selectOption({ label: 'now' });
  await main.getByRole('button', { name: /^Simulate \d+ futures/ }).click();
  await main.getByRole('button', { name: 'Make it happen in the simulator' }).click({ timeout: 60_000 });
  await finish(app, 'Ask the twin “what if”');
  expect(app.errors).toEqual([]);
});

test('road operations: orders, a trip, loading and the driver’s proof of delivery', async ({ app }) => {
  test.setTimeout(300_000);
  const { page } = app;
  await app.open();

  // client orders
  let { bar, step, ref, main } = await openLesson(app, 'Client orders');
  await nav(app, 'Orders');
  await expect(main.locator('tbody tr').filter({ hasText: `${ref}-1` })).toContainText('Gurugram');
  await answer(bar, 'Gurugram DC');
  await expect(step).toContainText('Enter an order yourself');
  await main.getByRole('button', { name: 'New order' }).first().click();
  const form = page.getByRole('dialog', { name: 'New order' });
  await form.getByPlaceholder('PO-KES-123456').fill('PO-KES-900001');
  await form.locator('select').nth(0).selectOption('KES');
  await form.locator('select').nth(1).selectOption('BHW');
  await form.locator('select').nth(2).selectOption('GGN');
  // days from today, never fixed dates: once they are past, no trip can be approved
  const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await form.getByLabel('Ready (origin local time)').fill(`${inDays(6)}T09:00`);
  await form.getByLabel('Required by (date)').fill(inDays(10));
  await form.getByRole('button', { name: 'Create order' }).click();
  await finish(app, 'Client orders');

  // a trip
  ({ bar, step, ref, main } = await openLesson(app, 'Plan a truck trip'));
  await nav(app, 'Orders');
  await main.getByRole('button', { name: 'Trips', exact: true }).click();
  const trips = main.getByLabel('Trip planning');
  await trips.locator('select').nth(0).selectOption({ label: 'Bhiwandi DC' });
  await trips.locator('select').nth(1).selectOption('KES');
  await trips.getByRole('button', { name: /^Plan trips for/ }).click();
  const trip = trips.getByTestId('trip').filter({ hasText: ref }).first();
  await trip.getByRole('button', { name: 'Approve as a load' }).click();
  await expect(step).toContainText('once you approve it');
  await answer(bar, 'It becomes a load, ready to offer to carriers');
  await finish(app, 'Plan a truck trip');

  // loading and the 3D view
  ({ bar, step, ref, main } = await openLesson(app, 'Loading and the 3D view'));
  await nav(app, 'Orders');
  await main.getByRole('button', { name: /^Orders/ }).first().click();
  for (let n = 1; n <= 4; n++) await main.getByLabel(`Select ${ref}-${n}`).check();
  await main.getByRole('button', { name: 'Plan load from 4 orders' }).click();
  await page.getByRole('dialog', { name: /^Plan a load/ }).getByRole('button', { name: /^Plan (load|and start tendering)$/ }).click();
  await expect(step).toContainText('In the 3D view, what does each colour stand for?');
  await main.getByRole('button', { name: 'Loading', exact: true }).click();
  // the load planned from this lesson's orders: its packing plan lists them
  const picks = main.getByLabel('Loads to pack').getByRole('button').filter({ hasText: 'Kestrel · ' });
  for (let i = (await picks.count()) - 1; i >= 0; i--) {
    await picks.nth(i).click();
    if ((await main.getByTestId('loading-plan').innerText()).includes(`${ref}-1`)) break;
  }
  await expect(main.getByTestId('loading-plan')).toContainText(`${ref}-1`);
  await answer(bar, 'One order (or one stop of a trip)');
  await expect(step).toContainText('Tick a line of the load securing list');
  await main.getByTestId('securing').getByRole('checkbox').first().click();
  await finish(app, 'Loading and the 3D view');

  // the driver's proof of delivery
  ({ bar, step, ref } = await openLesson(app, 'Proof of delivery from the driver'));
  const drawer = await openShipment(app, ref);
  const pod = drawer.getByRole('region', { name: 'Proof of delivery from the driver' });
  await expect(pod).toContainText('Signed by');
  const signer = /Signed by (.+?) on leg/.exec(await pod.innerText())![1];
  await answer(bar, signer);
  await expect(step).toContainText('Can you make a delivery link');
  await answer(bar, 'No: links are only for live shipments in the standalone app');
  // the completion panel shows the lesson wrap, including the damage suggestion (#897): a suggestion, not a decision
  const complete = bar.getByTestId('lesson-complete');
  await expect(complete).toContainText('ask Claude for a damage suggestion');
  await expect(complete).toContainText('It is a suggestion, not a decision');
  await expect(complete).toContainText('only a person pressing “Damage seen” or “No damage” decides');
  await finish(app, 'Proof of delivery from the driver');
  expect(app.errors).toEqual([]);
});

test('ocean and air: an air waybill read by rules, and landed cost', async ({ app }) => {
  test.setTimeout(240_000);
  await app.open();

  let { bar, step, ref } = await openLesson(app, 'Read an air waybill');
  let drawer = await openShipment(app, ref);
  await drawer.getByRole('button', { name: /^Documents/ }).click();
  await drawer.getByRole('button', { name: 'Attach a document' }).click();
  await drawer.getByRole('button', { name: 'Use a sample document' }).click();
  await drawer.getByRole('button', { name: 'Read with rules and attach' }).click();
  await expect(step).toContainText('Which field on the air waybill differs');
  await expect(drawer).toContainText('Differences');
  await answer(bar, 'Gross weight');
  await finish(app, 'Read an air waybill');

  ({ bar, step, ref } = await openLesson(app, 'Landed cost'));
  drawer = await openShipment(app, ref);
  await drawer.getByRole('button', { name: /^Documents/ }).click();
  const landed = drawer.getByRole('region', { name: 'Landed cost' });
  await expect(landed).toContainText('USD 48,200');
  await answer(bar, 'USD 48,200');
  await answer(bar, 'An estimate, once the freight to the port is priced');
  await finish(app, 'Landed cost');
  expect(app.errors).toEqual([]);
});
