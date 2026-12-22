// The Processes hub (#728): on sandbox data the hub lists every process with live status and the planned ones as
// coming; a stage link opens its screen; a learner completes the IBP track (demand to the plan in money) and takes its
// dated certificate, which the card, the Academy and team progress show.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('processes hub: live status, a stage link, a completed track and its certificate', async ({ app }) => {
  const { page } = app;
  test.setTimeout(420_000);
  await loadDemo(app);
  const main = page.locator('main');
  const nav = page.locator('nav[aria-label="Apps"] button[title^="Processes"]');
  await nav.click();
  await expect(main.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible();
  await expect(main.getByTestId('process-simulated')).toContainText('simulated');
  await expect(main.getByTestId('process-summary')).toContainText('8 processes live');
  const tower = main.getByTestId('process-control-tower');
  await expect(tower.getByRole('list', { name: 'Stages of Control tower' })).toBeVisible();
  await expect(tower.getByRole('button', { name: 'Open stage: Detect' })).toContainText(/\d+ not acknowledged/);
  await expect(tower.getByTestId('process-health')).not.toHaveText('Coming');
  const soe = main.getByTestId('process-soe');
  await expect(soe.getByTestId('process-health')).toHaveText('Coming');
  await expect(soe.getByTestId('process-line')).toContainText('#719');
  const ibp = main.getByTestId('process-ibp');
  await expect(ibp.getByRole('button', { name: 'Stock targets: coming, #714' })).toBeDisabled();

  // a stage link opens its screen at the right tab
  await ibp.getByRole('button', { name: 'Open stage: Sales history' }).click();
  await expect(page).toHaveURL(/#analytics$/);
  await expect(page.getByLabel('Demand planning', { exact: true }).getByLabel('Sales history', { exact: true })).toBeVisible({ timeout: 30_000 });

  // the IBP part 1 track, from the card
  await nav.click();
  const card = main.getByTestId('process-ibp');
  await card.getByRole('button', { name: 'Learn it (0 of 3 lessons)' }).click();
  await expect(card.getByTestId('certificate-locked')).toBeVisible();
  const bar = page.getByRole('region', { name: 'Lesson' });
  const step = bar.getByTestId('lesson-step');
  const begin = async () => {
    await expect(bar).toContainText('Why it matters');
    await bar.getByRole('button', { name: /^Start (the lesson|again)$/ }).click();
    await expect(step).toBeVisible({ timeout: 20_000 });
  };
  const answer = async (text: string) => {
    await bar.getByRole('button', { name: text, exact: true }).click();
  };
  const analytics = page.locator('nav[aria-label="Apps"] button[title^="Analytics"]');

  // 1. read a figure and its range
  await card.getByRole('listitem', { name: 'Track lesson: Read a figure and its range' }).getByRole('button', { name: 'Start' }).click();
  await begin();
  await analytics.click();
  await answer('The true figure is probably somewhere in it; with fewer shipments it is wider');
  await answer('Not shown yet: the change could be chance');
  await answer('Few shipments are behind it');
  await expect(bar.getByTestId('lesson-complete')).toBeVisible({ timeout: 20_000 });

  // 2. plan demand and agree it
  await nav.click();
  await main.getByTestId('process-ibp').getByRole('button', { name: 'Learn it (1 of 3 lessons)' }).click();
  await main.getByTestId('process-ibp').getByRole('listitem', { name: 'Track lesson: Plan demand and agree it' }).getByRole('button', { name: 'Start' }).click();
  await begin();
  await analytics.click();
  await expect(step).toContainText('sales history');
  await page.getByRole('button', { name: 'Demand planning', exact: true }).click();
  const view = page.getByLabel('Demand planning', { exact: true });
  await view.getByRole('button', { name: 'Add practice sales history' }).click();
  await expect(page.getByTestId('demand-msg')).toContainText('practice sales rows (simulated)', { timeout: 90_000 });
  await answer('The 80% range: where next month most likely lands');
  const table = page.getByRole('table', { name: 'Consensus plan' });
  await table.getByRole('row').nth(1).getByRole('button', { name: 'Open' }).click();
  const detail = page.getByTestId('demand-detail');
  await detail.getByLabel('New figure').fill('4321');
  await detail.getByLabel('Note').fill('Festival promotion agreed');
  await detail.getByRole('button', { name: 'Save the change' }).click();
  await expect(step).toContainText('Finalise the plan', { timeout: 20_000 });
  await view.getByRole('button', { name: 'Finalise the plan' }).click();
  await expect(step).toContainText('Value added by changes', { timeout: 30_000 });
  await answer('The changes made the plan a little worse than the statistical forecast');
  await expect(bar.getByTestId('lesson-complete')).toBeVisible({ timeout: 20_000 });
  await bar.getByRole('button', { name: 'Close the lesson' }).click();

  // 3. the plan in money: rate cards and client rates price the plan, then a practice budget
  await page.locator('nav[aria-label="Apps"] button[title^="Audit"]').click();
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await page.getByRole('button', { name: 'Client billing' }).click();
  await page.getByRole('button', { name: 'Use sample client rates' }).click();
  await expect(page.getByRole('button', { name: 'Use sample client rates' })).toHaveCount(0, { timeout: 30_000 });
  await nav.click();
  await main.getByTestId('process-ibp').getByRole('button', { name: 'Learn it (2 of 3 lessons)' }).click();
  await main.getByTestId('process-ibp').getByRole('listitem', { name: 'Track lesson: Put the plan in money and against budget' }).getByRole('button', { name: 'Start' }).click();
  await begin();
  await analytics.click();
  await page.getByRole('button', { name: 'Plan in money', exact: true }).click();
  await page.getByLabel('Plan in money', { exact: true }).getByRole('button', { name: 'Add a practice budget' }).click();
  await expect(page.getByTestId('money-msg')).toContainText('practice freight budget (simulated)', { timeout: 30_000 });
  await answer('More shipments than budgeted; mix and rate are a little better than budget');
  await answer('No: one is an estimate and the other measured, so they stay apart');
  await answer('Their volumes and service, not revenue, cost or margin');
  await expect(bar.getByTestId('lesson-complete')).toBeVisible({ timeout: 20_000 });
  await bar.getByRole('button', { name: 'Close the lesson' }).click();

  // the certificate
  await nav.click();
  const done = main.getByTestId('process-ibp');
  await expect(done.getByTestId('process-line')).toContainText('This cycle');
  await done.getByRole('button', { name: 'Learn it (3 of 3 lessons)' }).click();
  await done.getByRole('button', { name: 'Take the certificate' }).click();
  const year = String(new Date().getFullYear());
  await expect(done.getByTestId('certificate').first()).toContainText('IBP practitioner (demand to the plan in money)');
  await expect(done.getByTestId('certificate').first()).toContainText(`Certificate earned`);
  await expect(done.getByTestId('certificate').first()).toContainText(year);
  await expect(done.getByRole('button', { name: 'Take the certificate' })).toHaveCount(0);

  // in the Academy, and for admins in team progress; it survives a reload
  await page.reload();
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  await expect(main.getByLabel('Your certificates').getByTestId('certificate')).toContainText('IBP practitioner (demand to the plan in money)');
  await expect(main.getByRole('region', { name: 'Team progress' }).getByTestId('team-certificates').first()).toContainText(`IBP practitioner (demand to the plan in money) (`);
  expect(app.errors).toEqual([]);
});
