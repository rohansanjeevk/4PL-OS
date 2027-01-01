// Academy lessons for the features merged since 20 December (#699): on an empty sandbox a learner completes every new
// lesson by doing the real thing on its practice case; each checked step ticks only after it.
import { TRACKS } from '../../src/kernel/lessons';
import { test, expect, type App } from './fixtures';

const nav = (app: App, label: string) => app.page.locator(`nav[aria-label="Apps"] button[title^="${label}"]`).click();
const bar = (app: App) => app.page.getByRole('region', { name: 'Lesson' });
const step = (app: App) => bar(app).getByTestId('lesson-step');
const main = (app: App) => app.page.locator('main');

async function startLesson(app: App, track: string, title: string) {
  const { page } = app;
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  const lesson = main(app).getByRole('article', { name: `Track: ${track}` }).getByRole('listitem', { name: `Lesson: ${title}` });
  await lesson.getByRole('button', { name: /^Start/ }).click();
  await expect(bar(app)).toContainText('Why it matters');
  await bar(app).getByRole('button', { name: /^Start (the lesson|again)$/ }).click();
  await expect(step(app)).toBeVisible({ timeout: 20_000 });
}
async function answer(app: App, question: string | RegExp, choice: string) {
  await expect(step(app)).toContainText(question, { timeout: 20_000 });
  await bar(app).getByRole('group', { name: 'Choose an answer' }).getByRole('button', { name: choice, exact: true }).click();
}
async function expectStep(app: App, text: string | RegExp) {
  await expect(step(app)).toContainText(text, { timeout: 20_000 });
}
async function finish(app: App, title: string) {
  await expect(bar(app).getByTestId('lesson-complete')).toBeVisible({ timeout: 30_000 });
  await expect(bar(app)).toContainText(`Lesson complete: ${title}`);
  await bar(app).getByRole('button', { name: 'Back to the Academy' }).click();
}
const tab = (app: App, name: string | RegExp) => main(app).getByRole('button', { name, exact: typeof name === 'string' }).first().click();

test('money: findings, tax abroad, the tariff, CBAM, the carrier review and a tender from history', async ({ app }) => {
  const { page } = app;
  test.setTimeout(420_000);
  await app.open();

  // recovery findings
  await startLesson(app, 'Money', 'Money owed back: recovery findings');
  await nav(app, 'Audit');
  await expectStep(app, 'Open a recovery case from a finding');
  await tab(app, 'Recoveries');
  await page.getByTestId('recoveries').getByRole('button', { name: 'Findings', exact: true }).click();
  const box = page.getByTestId('recovery-findings');
  await box.getByRole('button', { name: 'Add practice findings' }).click();
  await expect(box).toContainText(/practice events written/, { timeout: 30_000 });
  await page.getByTestId('finding-detail').getByRole('button', { name: 'Open recovery case' }).click();
  await answer(app, 'How much of it is money recovered', 'None yet: only a case the carrier pays counts as recovered');
  await finish(app, 'Money owed back: recovery findings');

  // tax beyond India
  await startLesson(app, 'Money', 'Billing outside India: VAT and US sales tax');
  await nav(app, 'Audit');
  await tab(app, /^Client billing/);
  await main(app).getByRole('button', { name: 'Use sample client rates' }).click();
  const tax = main(app).getByRole('region', { name: 'Tax by country' });
  await tax.getByRole('button', { name: 'Add practice markets' }).click();
  await expect(main(app).getByTestId('tax-msg')).toContainText('Practice markets added');
  await answer(app, 'What tax does the practice invoice to Hanse show', 'VAT, mixed');
  await answer(app, 'Why is no VAT charged', 'International transport is zero-rated');
  await expectStep(app, 'Approve the Hanse invoice');
  const invoices = main(app).locator('section').filter({ has: page.getByRole('heading', { name: 'Client invoices' }) });
  const hanse = invoices.getByRole('row').filter({ hasText: 'Hanse' });
  await hanse.getByRole('button', { name: 'Approve', exact: true }).click();
  await answer(app, 'Is its freight taxed', 'No, unless an admin ticks a state that taxes freight');
  await finish(app, 'Billing outside India: VAT and US sales tax');

  // the customs tariff
  await startLesson(app, 'Money', 'The customs tariff and duty');
  await nav(app, 'Network');
  await expectStep(app, 'Look up 8481 80 50');
  await tab(app, /^Master data/);
  await tab(app, 'Customs tariff');
  await main(app).getByLabel('Look up a tariff code').fill('8481 80 50');
  await expect(page.getByTestId('tariff-hit')).toContainText('6 digits (subheading): basic duty 7.5%');
  await answer(app, 'At which level', '6 digits (subheading)');
  await answer(app, 'total duty on ₹1,00,000', '₹30,980');
  await answer(app, 'Why does every rate show the date', 'Rates change with every budget, so you can see which schedule a figure came from');
  await finish(app, 'The customs tariff and duty');

  // CBAM
  await startLesson(app, 'Money', 'A CBAM data pack for an EU importer');
  const plant = /Record the plant’s answer for (plant-[0-9a-z]+)/;
  await nav(app, 'Analytics');
  await expectStep(app, 'Is the pack complete');
  const year = /the year (\d{4})/.exec(await step(app).innerText())![1];
  await tab(app, 'CBAM pack');
  const cbam = main(app);
  await cbam.getByLabel('EU importer').first().selectOption('Practice Steel Import GmbH');
  await cbam.getByRole('spinbutton', { name: 'Year' }).fill(year);
  await expect(cbam).toContainText('Not complete');
  await answer(app, 'Is the pack complete', 'No: the line has no producer answer yet');
  await expectStep(app, plant);
  const installation = plant.exec(await step(app).innerText())![1];
  const form = cbam.locator('form').filter({ has: page.getByRole('button', { name: 'Save producer answer' }) });
  await form.getByLabel('Installation id').fill(installation);
  await form.getByLabel('Period from').fill(`${year}-01-01`);
  await form.getByLabel('Period to').fill(`${year}-12-31`);
  await form.getByLabel('Direct emissions (t CO2e per unit)').fill('1.9');
  await form.getByLabel('How the producer worked it out').fill('Default values for hot-rolled steel (practice)');
  await form.getByLabel('Where the answer came from').fill('Producer email (practice)');
  await form.getByRole('button', { name: 'Save producer answer' }).click();
  await answer(app, 'default values', 'Marked as defaults, in a subtotal of their own');
  await finish(app, 'A CBAM data pack for an EU importer');

  // the carrier review pack
  await startLesson(app, 'Money', 'A quarterly review with a carrier');
  const carrier = /Record an action agreed with (.+)\./;
  await nav(app, 'Analytics');
  await tab(app, 'Carriers');
  const review = page.getByTestId('carrier-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await answer(app, 'What does it leave out', 'Other carriers’ names, rates and volume, and what the team charges clients');
  await expectStep(app, carrier);
  const name = carrier.exec(await step(app).innerText())![1];
  await review.getByLabel('Carrier', { exact: true }).selectOption({ label: name });
  await review.getByLabel('New action').fill('Send the driver’s number with every pickup');
  await review.getByLabel('New action').press('Tab');
  await review.getByRole('button', { name: 'Add action' }).click();
  await finish(app, 'A quarterly review with a carrier');

  // a tender from history
  await startLesson(app, 'Money', 'Draft a tender from your own history');
  await nav(app, 'Analytics');
  await tab(app, 'Tenders');
  await main(app).getByRole('button', { name: 'New tender', exact: true }).click();
  await main(app).getByRole('button', { name: 'Draft from last 12 full months' }).click();
  await main(app).getByRole('button', { name: /^Open the tender on/ }).click();
  await answer(app, 'What is the volume in the draft based on', 'Completed legs in the last twelve full months, not a forecast');
  await finish(app, 'Draft a tender from your own history');

  await expect(main(app).getByRole('article', { name: 'Track: Money' })).toContainText(`6 of ${TRACKS.find((t) => t.id === 'money')!.lessons.length}`);
  expect(app.errors).toEqual([]);
});

test('road, control tower, ocean and air: trip times, a spot load, learned delays and an HS review', async ({ app }) => {
  const { page } = app;
  test.setTimeout(300_000);
  await app.open();

  // road transit times
  await startLesson(app, 'Road operations', 'How long a truck really takes');
  await nav(app, 'Orders');
  await expectStep(app, 'Record a city’s no-entry hours');
  await tab(app, 'Trips');
  const view = main(app).getByLabel('Trip planning');
  const rt = view.getByTestId('road-time');
  await rt.locator('summary').click();
  await rt.getByRole('button', { name: 'Add sample no-entry hours' }).click();
  await expect(rt.getByRole('table', { name: 'No-entry windows' })).toContainText('sample');
  await answer(app, 'How is each stop’s time made up', 'Driving, rest stops and any wait for a city’s no-entry hours');
  await answer(app, 'during its no-entry hours', 'It waits at the edge of the city until the window ends');
  await finish(app, 'How long a truck really takes');

  // a spot load
  await startLesson(app, 'Road operations', 'Offer a load to a pool of carriers');
  const loadRef = /Offer load (LSN-[0-9A-Z]{5}-LD)/;
  await expectStep(app, 'Open the Analytics screen');
  await nav(app, 'Analytics');
  await expectStep(app, loadRef);
  const ref = loadRef.exec(await step(app).innerText())![1];
  await tab(app, 'Tenders');
  const spot = main(app).getByRole('region', { name: 'Spot loads' });
  const leg = spot.getByLabel('Load leg to offer');
  const value = await leg.locator('option', { hasText: ref }).first().getAttribute('value');
  await leg.selectOption(value!);
  await spot.getByRole('button', { name: /^Offer to \d+ carriers$/ }).click();
  await expectStep(app, 'Add bids from the carriers');
  await spot.locator('article').filter({ hasText: ref }).getByRole('button', { name: 'Add practice bids' }).click();
  await expect(spot.locator('article').filter({ hasText: ref }).getByTestId('spot-practice-range')).toContainText('Simulated sample bids');
  await answer(app, 'Who awards it', 'An admin');
  await finish(app, 'Offer a load to a pool of carriers');

  // learned delays
  await startLesson(app, 'Control tower', 'Delays learned from history');
  await nav(app, 'Twin');
  await main(app).getByRole('tab', { name: 'Stress test' }).click();
  await answer(app, 'where does each library scenario’s delay come from', 'A fixed assumption, unless an admin adopted a delay learned from history');
  await answer(app, 'before it learns a delay', 'At least 8 legs that met the disruption and 8 similar ones that did not');
  await answer(app, 'Can it be adopted', 'No: only a real difference can be adopted');
  await finish(app, 'Delays learned from history');

  // the exporter's documents and the HS review
  await startLesson(app, 'Ocean and air', 'An exporter’s documents and HS codes');
  await bar(app).getByRole('button', { name: 'Show me' }).click();
  const aside = page.locator('aside');
  await expectStep(app, 'Why could its HS codes not be read');
  await aside.getByRole('button', { name: /^Documents/ }).click();
  await aside.getByRole('button', { name: /Commercial invoice as sent/ }).first().click();
  await expect(aside).toContainText('HS codes: unsupported length');
  await answer(app, 'Why could its HS codes not be read', 'A code in the list has an unsupported length');
  await aside.getByLabel('Replacement document').selectOption({ label: 'Commercial invoice, corrected — 848180' });
  await aside.getByRole('combobox', { name: /^Reason/ }).selectOption('corrected-document');
  await aside.getByLabel('I checked that the replacement covers this document’s whole HS list.').check();
  await aside.getByRole('button', { name: 'Record HS review' }).click();
  await answer(app, 'What happens to the first invoice now', 'It stays on record but is left out of landed cost');
  await finish(app, 'An exporter’s documents and HS codes');
  expect(app.errors).toEqual([]);
});

test('analytics and admin: warehouse pace, a connector sync and AI off for a client', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await app.open();

  // warehouse pace
  await startLesson(app, 'Analytics and planning', 'Warehouse pace from scans');
  await nav(app, 'Network');
  await tab(app, 'Warehouse twin');
  const samples = main(app).getByRole('button', { name: 'Use sample layouts' });
  if (await samples.count()) await samples.click();
  const pace = main(app).getByLabel('Pace from scans');
  await pace.getByRole('button', { name: 'Pick', exact: true }).click();
  await answer(app, 'Some gaps between scans are very long', 'They count as breaks and are left out');
  await answer(app, 'When does the twin use it', 'When there are enough scans and an admin adopts it');
  await finish(app, 'Warehouse pace from scans');

  // connectors
  await startLesson(app, 'Admin', 'Connect an ERP');
  await nav(app, 'Sim & data');
  await expectStep(app, 'Sync the simulated ERP’s orders');
  const box = page.getByTestId('connectors');
  const setup = box.getByTestId('connect-orders');
  await setup.getByRole('button', { name: 'Set up a connection' }).click();
  const pick = (field: string, v: string) => setup.getByLabel(`Connector field for ${field}`, { exact: true }).selectOption(v);
  await pick('PO', 'Purchasing document');
  await pick('Client', 'Sold-to party');
  await pick('Origin', 'Shipping point');
  await pick('Destination', 'Ship-to location');
  await pick('Ready', 'Material availability');
  await pick('Required', 'Requested delivery');
  await pick('Weight kg', 'Gross weight (KG)');
  await pick('Volume cbm', 'Volume (M3)');
  await setup.getByRole('button', { name: 'Save the connection' }).click();
  await box.getByTestId('connection-orders').getByRole('button', { name: 'Sync now' }).click();
  await answer(app, 'Some records were refused', 'They are listed with the reason, and nothing is guessed');
  await answer(app, 'What is added', 'Nothing new: records already taken are not taken twice');
  await finish(app, 'Connect an ERP');

  // the security pack and AI off for a client
  await startLesson(app, 'Admin', 'The security pack and AI off for a client');
  await nav(app, 'Sim & data');
  await expectStep(app, 'Switch AI off for Kestrel Home Appliances');
  const switches = page.getByTestId('ai-switches');
  await switches.getByLabel('AI for Kestrel Home Appliances').click(); // the box follows the log, so click rather than uncheck
  await expect(page.getByTestId('ai-state-KES')).toHaveText('AI off');
  await answer(app, 'A delay notice is drafted for a Kestrel shipment', 'The rule-based draft is used; nothing about Kestrel goes to Claude');
  await expectStep(app, 'Switch AI back on for Kestrel');
  await switches.getByLabel('AI for Kestrel Home Appliances').click();
  await expect(page.getByTestId('ai-state-KES')).toHaveText('AI on');
  await answer(app, 'What does the pack say about certification today', 'None is held yet; the plan names what each step needs');
  await finish(app, 'The security pack and AI off for a client');
  expect(app.errors).toEqual([]);
});
