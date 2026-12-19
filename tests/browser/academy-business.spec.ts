// Academy lessons, part B (#543): on an empty sandbox a learner completes one lesson from each of the money, clients
// and carriers, analytics and planning, and admin tracks, by doing the real thing; each step ticks only after it.
import { test, expect, type App } from './fixtures';

const nav = (app: App, label: string) => app.page.locator(`nav[aria-label="Apps"] button[title^="${label}"]`).click();
const bar = (app: App) => app.page.getByRole('region', { name: 'Lesson' });
const step = (app: App) => bar(app).getByTestId('lesson-step');

async function startLesson(app: App, track: string, title: string) {
  const { page } = app;
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  const main = page.locator('main');
  await expect(main.getByRole('article', { name: `Track: ${track}` })).toBeVisible();
  await main.getByRole('article', { name: `Track: ${track}` }).getByRole('listitem', { name: `Lesson: ${title}` }).getByRole('button', { name: 'Start' }).click();
  await expect(bar(app)).toContainText('Why it matters');
  await bar(app).getByRole('button', { name: /^Start (the lesson|again)$/ }).click();
  await expect(step(app)).toBeVisible({ timeout: 20_000 });
}
async function answer(app: App, question: string | RegExp, choice: string) {
  await expect(step(app)).toContainText(question);
  await bar(app).getByRole('group', { name: 'Choose an answer' }).getByRole('button', { name: choice, exact: true }).click();
}
async function finish(app: App, title: string) {
  await expect(bar(app).getByTestId('lesson-complete')).toBeVisible({ timeout: 20_000 });
  await expect(bar(app)).toContainText(`Lesson complete: ${title}`);
  await bar(app).getByRole('button', { name: 'Back to the Academy' }).click();
}

test('a learner completes one lesson in each of the four business tracks', async ({ app }) => {
  const { page } = app;
  test.setTimeout(300_000);
  await app.open();
  const main = page.locator('main');

  // Money: dispute an overbilled freight line
  await startLesson(app, 'Money', 'Check a carrier invoice and dispute a line');
  await expect(step(app)).toContainText('Open the Audit screen');
  await nav(app, 'Audit');
  await expect(step(app)).toContainText('Which line of invoice');
  const invoiceNo = /invoice ([A-Z]+-\d{7})/.exec(await step(app).innerText())![1];
  await bar(app).getByRole('button', { name: 'Show me' }).click();
  await main.getByRole('button').filter({ hasText: invoiceNo }).first().click();
  await expect(main.getByText('Over contract').first()).toBeVisible();
  await bar(app).getByRole('button', { name: 'Loading', exact: true }).click();
  await expect(bar(app)).toContainText('Not quite');
  await answer(app, 'Which line of invoice', 'Freight');
  await expect(step(app)).toContainText('Dispute the line');
  await main.getByRole('button', { name: /^Dispute 1 line/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Record dispute' }).click();
  await answer(app, 'while it is disputed', 'It is held, and none of it is paid until the dispute is settled');
  await finish(app, 'Check a carrier invoice and dispute a line');

  // Clients and carriers: notice and claim before the deadline
  await startLesson(app, 'Clients and carriers', 'Claim before the deadline');
  const ref = /LSN-[0-9A-Z]{5}/.exec(await bar(app).innerText())?.[0];
  await nav(app, 'Audit');
  await bar(app).getByRole('button', { name: 'Show me' }).click();
  await expect(main.getByRole('button').filter({ hasText: ref ?? 'LSN-' }).first()).toBeVisible();
  await main.getByRole('button').filter({ hasText: ref ?? 'LSN-' }).first().click();
  await answer(app, 'How long is left', 'About 1 day');
  await expect(step(app)).toContainText('Record that you have given the carrier notice');
  await main.getByRole('button', { name: 'Record notice given' }).click();
  await expect(step(app)).toContainText('File the claim');
  await main.getByRole('button', { name: 'Record claim filed' }).click();
  await answer(app, 'Why does this claim show 7 days', 'No convention covers road inside India, so 7 days is assumed until you enter the contract’s limit');
  await finish(app, 'Claim before the deadline');

  // Analytics and planning: a figure and its range
  await startLesson(app, 'Analytics and planning', 'Read a figure and its range');
  await nav(app, 'Analytics');
  await answer(app, 'What does the range mean?', 'The true figure is probably somewhere in it; with fewer shipments it is wider');
  await answer(app, 'Has it really improved?', 'Not shown yet: the change could be chance');
  await answer(app, 'wider range', 'Few shipments are behind it');
  await finish(app, 'Read a figure and its range');

  // Admin: change a setting and put it back
  await startLesson(app, 'Admin', 'Change a setting, then put it back');
  await nav(app, 'Sim & data');
  await expect(step(app)).toContainText('Change how late a road delivery may run');
  await main.getByRole('button', { name: 'Edit thresholds' }).click();
  const road = main.getByRole('table', { name: 'SLA thresholds by mode' }).getByRole('row').filter({ has: page.getByLabel('road etaDriftH') });
  await road.getByLabel('road etaDriftH').fill('7');
  await road.getByRole('button', { name: 'Save' }).click();
  await answer(app, 'Who is affected', 'Everyone: it applies to every open shipment at once, with your name on it');
  await expect(step(app)).toContainText('Put the road threshold back');
  await road.getByRole('button', { name: 'Reset' }).click();
  await finish(app, 'Change a setting, then put it back');

  // progress shows on each track
  for (const t of ['Money', 'Clients and carriers', 'Analytics and planning', 'Admin']) await expect(main.getByRole('article', { name: `Track: ${t}` })).toContainText('1 of');
  expect(app.errors).toEqual([]);
});
