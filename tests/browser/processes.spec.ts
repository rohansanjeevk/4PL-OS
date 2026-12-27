// The Processes hub (#728, #796): on sandbox data the hub lists every process with live status, the modules merged
// since the hub live too, and only planned stages as coming; a stage link opens its screen at its tab, even one kept
// behind "More"; a learner works through IBP lessons, then completes the quality track and takes its dated
// certificate, which the card, the Academy and team progress show.
import { test, expect, loadDemo } from './fixtures';
import { processById } from '../../src/kernel/processes';

/** how many lessons the IBP track has now, so a new one needs no change here */
const IBP_LESSONS = processById('ibp')!.track!.lessons.length;

test('processes hub: live status, a stage link, a completed track and its certificate', async ({ app }) => {
  const { page } = app;
  test.setTimeout(420_000);
  await loadDemo(app);
  const main = page.locator('main');
  const nav = page.locator('nav[aria-label="Apps"] button[title^="Processes"]');
  await nav.click();
  await expect(main.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible();
  await expect(main.getByTestId('process-simulated')).toContainText('simulated');
  await expect(main.getByTestId('process-summary')).toContainText('16 processes live');
  await expect(main.getByTestId('process-summary')).not.toContainText('coming');
  const tower = main.getByTestId('process-control-tower');
  await expect(tower.getByRole('list', { name: 'Stages of Control tower' })).toBeVisible();
  await expect(tower.getByRole('button', { name: 'Open stage: Detect' })).toContainText(/\d+ not acknowledged/);
  await expect(tower.getByTestId('process-health')).not.toHaveText('Coming');
  // the modules merged since the hub: live, with counts and no coming stage
  for (const [id, stage] of [
    ['soe', 'Plan against actual'],
    ['client-lifecycle', 'Run and review'],
    ['contracts', 'Register'],
    ['risk', 'Register and score'],
    ['quality', 'Raise a non-conformance'],
    ['spend', 'See the spend'],
    ['decarbonisation', 'Set the target'],
    ['master-data', 'Approve changes'],
  ] as const) {
    const card = main.getByTestId(`process-${id}`);
    await expect(card.getByTestId('process-health')).not.toHaveText('Coming');
    await expect(card.getByRole('button', { name: `Open stage: ${stage}` })).toContainText(/\d+ /);
    await expect(card.getByRole('button', { name: /: coming, #/ })).toHaveCount(0);
    await expect(card.getByRole('button', { name: /^Learn it \(0 of \d lessons?\)$/ })).toBeVisible();
  }
  const ibp = main.getByTestId('process-ibp');
  await expect(ibp.getByRole('button', { name: 'Open stage: Stock targets' })).toBeEnabled();
  await expect(ibp.getByRole('button', { name: /^Open stage: Decide and sign off/ })).toBeEnabled();
  await expect(ibp.getByRole('button', { name: /^Open stage: Plan in money/ })).toBeEnabled();

  // a stage link opens a tab the path keeps behind "More" (quality improvement) and a network tab (risk)
  await main.getByTestId('process-quality').getByRole('button', { name: 'Open stage: Raise a non-conformance' }).click();
  await expect(page).toHaveURL(/#analytics$/);
  await expect(main.getByRole('region', { name: 'Quality improvement' })).toBeVisible({ timeout: 30_000 });
  await nav.click();
  await main.getByTestId('process-risk').getByRole('button', { name: 'Open stage: Register and score' }).click();
  await expect(page).toHaveURL(/#network$/);
  await expect(main.getByLabel('Risk and resilience', { exact: true })).toBeVisible({ timeout: 30_000 });
  await nav.click();

  // a stage link opens its screen at the right tab
  await ibp.getByRole('button', { name: 'Open stage: Sales history' }).click();
  await expect(page).toHaveURL(/#analytics$/);
  await expect(page.getByLabel('Demand planning', { exact: true }).getByLabel('Sales history', { exact: true })).toBeVisible({ timeout: 30_000 });

  // the IBP track, from the card
  await nav.click();
  const card = main.getByTestId('process-ibp');
  await card.getByRole('button', { name: `Learn it (0 of ${IBP_LESSONS} lessons)` }).click();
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
  await main.getByTestId('process-ibp').getByRole('button', { name: `Learn it (1 of ${IBP_LESSONS} lessons)` }).click();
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
  await expect(step).toContainText('client’s forecast proposal', { timeout: 20_000 });
  const proposals = page.getByTestId('demand-proposals');
  await proposals.getByLabel('Proposed figure').fill('5000');
  await proposals.getByLabel('Client comment').fill('Festival listing confirmed');
  await proposals.getByRole('button', { name: 'Record the client’s comment' }).click();
  await expect(proposals.getByRole('table', { name: 'Proposals waiting' })).toContainText('Festival listing confirmed');
  await proposals.getByRole('button', { name: 'Accept' }).click();
  await expect(proposals).toContainText('accepted by');
  await expect(step).toContainText('Finalise the plan', { timeout: 20_000 });
  await view.getByRole('button', { name: 'Finalise the plan' }).click();
  await expect(step).toContainText('Value added by changes', { timeout: 30_000 });
  await answer('The changes made the plan a little worse than the statistical forecast');
  await expect(bar.getByTestId('lesson-complete')).toBeVisible({ timeout: 20_000 });
  await bar.getByRole('button', { name: 'Close the lesson' }).click();

  // two of six: the IBP certificate is still locked
  await nav.click();
  const ibpDone = main.getByTestId('process-ibp');
  await expect(ibpDone.getByTestId('process-line')).toContainText('This cycle');
  await ibpDone.getByRole('button', { name: `Learn it (2 of ${IBP_LESSONS} lessons)` }).click();
  await expect(ibpDone.getByTestId('certificate-locked')).toBeVisible();
  await expect(ibpDone.getByRole('button', { name: 'Take the certificate' })).toHaveCount(0);

  // the quality track (#724), from its card
  const quality = main.getByTestId('process-quality');
  await quality.getByRole('button', { name: 'Learn it (0 of 1 lesson)' }).click();
  await quality.getByRole('listitem', { name: 'Track lesson: From a problem to an effectiveness check' }).getByRole('button', { name: 'Start' }).click();
  await begin();
  await analytics.click();
  const qtab = main.getByRole('button', { name: 'Quality improvement', exact: true });
  if (!(await qtab.isVisible())) await main.getByRole('button', { name: /^More \(/ }).click();
  await qtab.click();
  const panel = main.getByRole('region', { name: 'Quality improvement' });
  await panel.getByRole('button', { name: 'Add practice case' }).click();
  const item = panel.getByRole('article').first();
  await expect(item).toContainText('(simulated)');
  await item.getByRole('button', { name: 'Close action' }).click();
  await answer('Comparable groups, the same scope and rule, and named evidence');
  await item.getByText('Effectiveness check', { exact: true }).click();
  await item.getByLabel('Before total').fill('40');
  await item.getByLabel('Before affected').fill('18');
  await item.getByLabel('After total').fill('40');
  await item.getByLabel('After affected').fill('4');
  await item.getByLabel('Before evidence').fill('Practice before');
  await item.getByLabel('After evidence').fill('Practice after');
  await item.getByRole('button', { name: 'Record check' }).click();
  await expect(bar.getByTestId('lesson-complete')).toBeVisible({ timeout: 20_000 });
  await bar.getByRole('button', { name: 'Close the lesson' }).click();

  // the certificate
  await nav.click();
  const done = main.getByTestId('process-quality');
  await expect(done.getByTestId('process-line')).toContainText('Most pressing');
  await done.getByRole('button', { name: 'Learn it (1 of 1 lesson)' }).click();
  await done.getByRole('button', { name: 'Take the certificate' }).click();
  const year = String(new Date().getFullYear());
  await expect(done.getByTestId('certificate').first()).toContainText('Quality improvement practitioner');
  await expect(done.getByTestId('certificate').first()).toContainText(`Certificate earned`);
  await expect(done.getByTestId('certificate').first()).toContainText(year);
  await expect(done.getByRole('button', { name: 'Take the certificate' })).toHaveCount(0);

  // in the Academy, and for admins in team progress; it survives a reload
  await page.reload();
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  await expect(main.getByLabel('Your certificates').getByTestId('certificate')).toContainText('Quality improvement practitioner');
  await expect(main.getByRole('region', { name: 'Team progress' }).getByTestId('team-certificates').first()).toContainText(`Quality improvement practitioner (`);
  expect(app.errors).toEqual([]);
});
