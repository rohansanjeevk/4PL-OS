// Branches (#1380), the ordinary work: in a branch a person books a load through the Carrier desk and approves an ops
// room plan, moves the branch on ten days, and goes back. The workspace has not gained one event.
import { test, expect, sampleRateCards, type App } from './fixtures';
import type { Page } from '@playwright/test';

/** Event documents in this browser's copy of the workspace (the local backend's store). */
const originalEvents = (page: Page) =>
  page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}')).filter((k) => k.startsWith('events/')).length);

const nav = (app: App, label: string) => app.page.locator(`nav[aria-label="Apps"] button[title^="${label}"]`).click();

async function openLesson(app: App, title: string) {
  const { page } = app;
  await page.getByRole('button', { name: 'Academy', exact: true, description: /Hands-on lessons/ }).click();
  const main = page.locator('main');
  await main.getByRole('listitem', { name: `Lesson: ${title}` }).getByRole('button', { name: 'Start' }).click();
  const bar = page.getByRole('region', { name: 'Lesson' });
  await bar.getByRole('button', { name: /^Start (the lesson|again)$/ }).click();
  await expect(bar.getByTestId('lesson-step')).toBeVisible({ timeout: 20_000 });
  return bar;
}

test('in a branch: book a load and approve a plan, move on ten days, and the workspace has not gained one event', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await app.open();
  const main = page.locator('main');
  // the workspace's own simulator stays still, so any new event could only have come from the branch
  await page.evaluate(() => localStorage.setItem('fourpl.autoSim', '0'));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Branches' })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  const before = await originalEvents(page);

  await page.getByRole('button', { name: 'Branches' }).click();
  const panel = page.getByRole('dialog', { name: 'Branches' });
  await panel.getByLabel('Branch name').fill('Book and approve');
  await panel.getByRole('button', { name: 'Make the branch and open it' }).click();
  const bar = page.getByRole('status', { name: 'Working in a branch' });
  await expect(bar).toContainText('Branch: Book and approve', { timeout: 30_000 });

  // book a load: a practice load with no carrier, rate cards, and a person approves the Carrier desk's booking
  const lesson = await openLesson(app, 'Let the Carrier desk propose a carrier');
  await nav(app, 'Orders');
  await expect(lesson).toContainText(/LSN-[0-9A-Z]{5}-LD/);
  const ref = /LSN-[0-9A-Z]{5}-LD/.exec(await lesson.innerText())![0];
  await nav(app, 'Audit');
  await sampleRateCards(page);
  await nav(app, 'Orders');
  await main.getByRole('button', { name: 'Carrier desk', exact: true }).click();
  const desk = main.getByLabel('Carrier desk', { exact: true });
  const card = desk.getByTestId('booking-proposal').filter({ hasText: ref });
  await expect(async () => {
    await desk.getByRole('button', { name: 'Look for carriers' }).click();
    // the sample diesel prices can land after the rate cards: a booking proposed in between has another price, so the app turns
    // its button off and asks to look again
    await card.getByRole('button', { name: 'Approve and book' }).click({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await expect(desk.getByRole('region', { name: 'Approved by a person' }).getByTestId('booking-made').filter({ hasText: ref })).toBeVisible();

  // approve a plan: the ops room's practice plan, approved by a person
  const lesson2 = await openLesson(app, 'Approve an ops room plan');
  await nav(app, 'Ops room');
  const step = lesson2.getByTestId('lesson-step');
  await expect(step).toContainText(/OPS-[0-9A-Z]{5}/);
  const planRef = /OPS-[0-9A-Z]{5}/.exec(await step.innerText())![0];
  await main.getByRole('button').filter({ hasText: planRef }).first().click();
  await main.getByRole('button', { name: /^Approve 1 move/ }).click();
  await expect(main.getByRole('button', { name: /^Approve 1 move/ })).toHaveCount(0, { timeout: 15_000 });
  await expect(bar).toContainText('Branch: Book and approve');

  // move it on ten days
  await bar.getByRole('button', { name: 'Move on 10 days' }).click();
  await expect(bar).toContainText('Moved on 10 days', { timeout: 30_000 });
  await expect(bar.getByRole('button', { name: 'Move on 10 days' })).toBeEnabled({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  expect(await originalEvents(page), 'the branch wrote nothing to the workspace').toBe(before);
  const kinds = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('fourpl-branch-br_'))!;
    const docs = Object.values(JSON.parse(localStorage.getItem(key) ?? '{}')) as { event?: { type: string }; events?: { type: string }[] }[];
    return [...new Set(docs.flatMap((d) => (d?.event ? [d.event] : (d?.events ?? []))).map((e) => e.type))];
  });
  expect(kinds, 'the booking is in the branch').toEqual(expect.arrayContaining(['AGENT_BOOKING_DECIDED', 'AGENT_BOOKING_MADE', 'TENDER_SENT']));
  expect(kinds, 'the approval is in the branch').toEqual(expect.arrayContaining(['OPS_PLAN_DECIDED']));

  // back to the workspace: not one event more than before
  await bar.getByRole('button', { name: 'Back to Sandbox' }).click();
  await expect(bar).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Branches' })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  expect(await originalEvents(page), 'the workspace gained no event from the branch').toBe(before);
  expect(app.errors).toEqual([]);
});
