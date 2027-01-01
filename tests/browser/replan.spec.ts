// Continuous re-planning (#696): an approved trip whose facts change gets a proposal in Orders → Re-planning, beside the
// plan as approved with the differences. Turned down, it does not come back until the facts change; a moved pickup
// changes them, a new proposal is raised, and approving it records the new trip on the load. The Academy's practice
// case sets the trip up: two orders on a 7 t truck, one of them cancelled since.
import { test, expect, movableClock, type App } from './fixtures';
import type { Locator, Page } from '@playwright/test';

/** Nothing is proposed: the check starts 6 s after the facts settle (the clock is moved past it), then works in a real worker. */
async function nothingProposed(page: Page, proposals: Locator) {
  await page.clock.runFor(9_000);
  await page.waitForTimeout(1_500);
  await expect(proposals).toHaveCount(0);
}

async function openLesson(app: App, title: string) {
  const { page } = app;
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  const main = page.locator('main');
  await expect(main.getByRole('heading', { name: 'Academy' })).toBeVisible();
  await main.getByRole('listitem', { name: `Lesson: ${title}` }).getByRole('button', { name: 'Start' }).click();
  const bar = page.getByRole('region', { name: 'Lesson' });
  await bar.getByRole('button', { name: /^Start (the lesson|again)$/ }).click();
  await expect(bar.getByTestId('lesson-step')).toBeVisible({ timeout: 20_000 });
  const ref = /LSN-[0-9A-Z]{5}/.exec(await bar.innerText())![0];
  return { bar, step: bar.getByTestId('lesson-step'), ref, main };
}

test('a changed trip is proposed again, turned down, re-raised when the facts change, and approved', async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await movableClock(page);
  await app.open();
  const { bar, step, ref, main } = await openLesson(app, 'When the facts change: re-planning');
  await page.locator('nav[aria-label="Apps"] button[title^="Orders"]').click();
  await expect(step).toContainText(`Approve the proposal for your trip ${ref}-LD`);
  await main.getByRole('button', { name: 'Re-planning', exact: true }).click();
  const view = main.getByLabel('Re-planning', { exact: true });
  await expect(view).toContainText('Nothing changes until a person approves');

  // the background check raises a proposal: one order was cancelled, so a lighter truck carries the rest
  const proposal = view.getByTestId('replan-proposal').filter({ hasText: 'Kestrel' }).first();
  await page.clock.runFor(7_000);
  await expect(proposal).toBeVisible({ timeout: 60_000 });
  await expect(proposal.getByTestId('replan-why')).toContainText(`Order ${ref}-2 was cancelled`);
  await expect(proposal).toContainText('Tata 407 (2.5 t)');
  await expect(proposal.getByRole('table', { name: 'Differences' })).toContainText('Cost (estimate, internal)');
  await expect(proposal).toContainText(`${ref}-LD: 20 ft SXL (7 t)`);

  // turned down: recorded, and not raised again on the same facts
  await proposal.getByLabel('Reason for turning down').fill('checking with the client first');
  await proposal.getByRole('button', { name: 'Turn down' }).click();
  await expect(view.getByTestId('replan-decided').first()).toContainText('Turned down');
  await expect(view.getByTestId('replan-decided').first()).toContainText('checking with the client first');
  await nothingProposed(page, view.getByTestId('replan-proposal'));

  // a moved pickup changes the facts: the trip is checked again and a new proposal is raised
  const watched = view.getByTestId('replan-watched').filter({ hasText: `${ref}-LD` });
  await expect(watched).toContainText('No proposal on the current facts');
  const when = watched.getByLabel('New ready time');
  const was = await when.inputValue();
  const later = new Date(Date.parse(`${was}:00Z`) + 36e5).toISOString().slice(0, 16);
  await when.fill(later);
  await watched.getByRole('button', { name: 'Record the moved pickup' }).click();
  await expect(watched.getByRole('status')).toContainText(`Pickup of ${ref}-1 recorded`);
  const again = view.getByTestId('replan-proposal').first();
  await page.clock.runFor(7_000);
  await expect(again).toBeVisible({ timeout: 60_000 });
  await expect(again.getByTestId('replan-why')).toContainText(`The pickup of order ${ref}-1 moved`);

  // approving records the new trip on the same load, and the lesson step passes
  await again.getByRole('button', { name: 'Approve the new plan' }).click();
  await expect(step).toContainText('If you turn a proposal down', { timeout: 20_000 });
  await expect(view.getByTestId('replan-decided').first()).toContainText('Approved');
  await expect(watched).toContainText('No proposal on the current facts');
  await nothingProposed(page, view.getByTestId('replan-proposal'));
  await bar.getByRole('group', { name: 'Choose an answer' }).getByRole('button', { name: 'Only when the facts behind the trip change', exact: true }).click();
  await expect(bar.getByTestId('lesson-complete')).toBeVisible({ timeout: 20_000 });

  // the load now has the lighter truck (Loads & tenders)
  await main.getByRole('button', { name: /^Loads & tenders/ }).click();
  await expect(main.getByText(`${ref}-LD`).first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
