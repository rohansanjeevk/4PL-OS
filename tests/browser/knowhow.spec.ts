// Learning from experienced users (#547): in the sandbox, practice handling gives playbook drafts with their evidence;
// an admin publishes them and the steps appear in the exception's playbook; each person sees what was learned
// from their work and can opt out.
import { test, expect, loadDemo } from './fixtures';

test('playbook drafts from how cases were handled, reviewed, published and shown beside the exception', async ({ app }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'mywork'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Playbook drafts' }).click();
  await expect(main.getByRole('heading', { name: 'Playbook drafts' })).toBeVisible();
  await expect(main).toContainText('Sandbox: the cases here are simulated practice history');
  await main.getByRole('button', { name: 'Fill in practice handling' }).click();
  await expect(main.getByRole('heading', { name: /\d+ drafts? waiting for review/ })).toBeVisible({ timeout: 60_000 });
  const drafts = main.locator('section[aria-label^="Draft: "]');
  await expect.poll(() => drafts.count(), { timeout: 30_000, message: 'drafts for at least three kinds of case' }).toBeGreaterThanOrEqual(3);
  const first = drafts.first();
  await expect(first).toContainText(/Rests on \d+ good cases from \d+ experienced colleague/);
  await expect(first).toContainText('Simulated practice history');
  await expect(first.getByRole('table', { name: /Experienced colleagues against everyone else/ })).toBeVisible();
  await first.getByRole('button', { name: /Show the \d+ cases/ }).click();
  await expect(first.getByRole('table', { name: 'The cases this draft rests on' })).toBeVisible();
  // edit a step, keep it anonymous, publish every draft
  await first.getByLabel('Step 1').fill('Call the carrier first and ask what happened');
  await expect(first).toContainText('Wording: edited by you');
  const labels: string[] = [];
  for (let i = 0; i < 6 && (await drafts.count()) > 0; i++) {
    const d = drafts.first();
    labels.push(((await d.getAttribute('aria-label')) ?? '').replace('Draft: ', ''));
    await d.getByRole('button', { name: 'Publish to the team' }).click();
    await expect(main.getByRole('region', { name: 'Published playbooks' })).toContainText(labels[labels.length - 1]);
  }
  await expect(main.getByRole('region', { name: 'Published playbooks' })).toContainText('From experienced colleagues');
  // the published steps sit beside the built-in steps of a matching exception
  await page.evaluate(() => (location.hash = 'exceptions'));
  let shown = false;
  for (const label of labels) {
    await main.getByLabel('Rule').selectOption({ label });
    const pb = main.locator('section[aria-label="Playbook"]');
    if (!(await pb.isVisible().catch(() => false))) continue;
    const learned = pb.locator('[aria-label="Learned from experienced colleagues"]');
    await expect(learned).toBeVisible();
    await expect(learned).toContainText('Learned from simulated practice history');
    shown = true;
    break;
  }
  expect(shown, 'an open exception of a published kind shows the learned steps').toBe(true);
  expect(app.errors).toEqual([]);
});

test('what the app learned from my work, and the opt-out', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'mywork'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Learned from my work' }).click();
  await expect(main.getByRole('heading', { name: 'What the app learned from my work' })).toBeVisible();
  await expect(main).toContainText('nothing has been learned from your work');
  await main.getByLabel('See this page as').selectOption({ label: 'Asha (practice)' });
  await expect(main).toContainText('Simulated practice history, not a real person');
  await expect(main).toContainText('Only the person themselves can opt out.');
  await main.getByLabel('See this page as').selectOption({ index: 0 });
  await main.getByLabel('Leave my cases out of playbook drafts and comparisons').click();
  await expect(main).toContainText('Opted out: your cases are left out of drafts');
  await main.getByLabel('Leave my cases out of playbook drafts and comparisons').click();
  await expect(main).not.toContainText('Opted out: your cases');
  expect(app.errors).toEqual([]);
});
