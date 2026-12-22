// The Academy (#542): a learner completes the "First day" track end to end on an empty sandbox. Each step is
// ticked only after the real action; progress and the badge survive a reload.
import { test, expect, type App } from './fixtures';

async function begin(app: App) {
  const bar = app.page.getByRole('region', { name: 'Lesson' });
  await expect(bar).toContainText('Why it matters');
  await bar.getByRole('button', { name: /^Start (the lesson|again)$/ }).click();
  await expect(bar.getByTestId('lesson-step')).toBeVisible({ timeout: 20_000 });
  const ref = /LSN-[0-9A-Z]{5}/.exec(await bar.innerText())![0];
  return { bar, ref };
}
async function finish(app: App, title: string) {
  const bar = app.page.getByRole('region', { name: 'Lesson' });
  await expect(bar.getByTestId('lesson-complete')).toBeVisible({ timeout: 20_000 });
  await expect(bar).toContainText(`Lesson complete: ${title}`);
}

test('a learner completes the First day track', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await app.open();
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  const main = page.locator('main');
  await expect(main.getByRole('heading', { name: 'Academy' })).toBeVisible();
  await expect(main.getByTestId('badge-locked').filter({ hasText: 'First day on the desk' })).toBeVisible();
  await main.getByRole('listitem', { name: 'Lesson: Find a shipment' }).getByRole('button', { name: 'Start' }).click();

  // 1. find a shipment
  let { bar, ref } = await begin(app);
  await expect(bar.getByTestId('lesson-step')).toContainText('Open the Shipments screen');
  await page.locator('nav[aria-label="Apps"] button[title^="Shipments"]').click();
  await expect(bar.getByTestId('lesson-step')).toContainText(`Find your practice shipment ${ref}`);
  await bar.getByRole('button', { name: 'Hint' }).click();
  await expect(bar.getByTestId('lesson-hint')).toContainText(ref);
  await main.getByLabel('Filter shipments').fill(ref);
  await main.locator('tbody tr').filter({ hasText: ref }).first().click();
  await finish(app, 'Find a shipment');
  await bar.getByRole('button', { name: 'Next lesson: Read its timeline' }).click();

  // 2. read its timeline: "Show me" opens the shipment; questions pass only on the right answer
  ({ bar, ref } = await begin(app));
  await bar.getByRole('button', { name: 'Show me' }).click();
  const drawer = page.locator('aside').filter({ hasText: ref });
  await expect(drawer).toBeVisible();
  await expect(bar.getByTestId('lesson-step')).toContainText('Which company is carrying it?');
  const choices = await bar.getByRole('group', { name: 'Choose an answer' }).getByRole('button').allInnerTexts();
  const legLine = await drawer.getByText(/^Leg 1/).locator('xpath=../following-sibling::div[1]').innerText();
  const right = choices.find((c) => legLine.includes(c))!;
  const wrong = choices.find((c) => c !== right)!;
  await bar.getByRole('button', { name: wrong, exact: true }).click();
  await expect(bar).toContainText('Not quite');
  await expect(bar.getByTestId('lesson-step')).toContainText('Which company is carrying it?');
  await bar.getByRole('button', { name: right, exact: true }).click();
  await expect(bar.getByTestId('lesson-step')).toContainText('How far behind plan');
  await bar.getByRole('button', { name: 'About 20 hours' }).click();
  await finish(app, 'Read its timeline');
  await page.keyboard.press('Escape');
  await bar.getByRole('button', { name: 'Next lesson: Resolve an exception' }).click();

  // 3. resolve an exception
  ({ bar, ref } = await begin(app));
  await page.locator('nav[aria-label="Apps"] button[title^="Exceptions"]').click();
  await expect(bar.getByTestId('lesson-step')).toContainText(`Acknowledge the exception on ${ref}`);
  await bar.getByRole('button', { name: 'Show me' }).click();
  await main.getByRole('option').filter({ hasText: ref }).first().click();
  const panel = main.locator('div.bg-panel').filter({ hasText: ref }).last();
  await panel.getByRole('button', { name: 'Acknowledge', exact: true }).click();
  await expect(bar.getByTestId('lesson-step')).toContainText('Resolve it with the reason');
  await panel.getByRole('button', { name: 'Resolve…' }).click();
  await panel.getByRole('button', { name: 'Resolve', exact: true }).click();
  await finish(app, 'Resolve an exception');
  await bar.getByRole('button', { name: 'Next lesson: Send the client an update' }).click();

  // 4. send the client an update for approval
  ({ bar, ref } = await begin(app));
  await page.locator('nav[aria-label="Apps"] button[title^="Client updates"]').click();
  await expect(bar.getByTestId('lesson-step')).toContainText(`Approve the delay notice for ${ref}`);
  await bar.getByRole('button', { name: 'Show me' }).click();
  const notice = main.getByRole('region', { name: `Delay notice for ${ref}` });
  await notice.getByRole('button', { name: 'Draft notice' }).click();
  await notice.getByRole('button', { name: 'Approve', exact: true }).click();
  await finish(app, 'Send the client an update');
  await expect(bar.getByTestId('badge-earned')).toContainText('First day on the desk');

  // progress survives a reload
  await bar.getByRole('button', { name: 'Back to the Academy' }).click();
  await page.reload();
  await expect(main.getByRole('heading', { name: 'Academy' })).toBeVisible();
  await expect(main.getByTestId('badge')).toContainText('First day on the desk', { timeout: 20_000 });
  await expect(main.getByRole('article', { name: 'Track: First day' })).toContainText('4 of 4 lessons done');
  await expect(main.getByRole('region', { name: 'Team progress' })).toContainText('4 of 4 lessons');
  // the glossary explains terms in plain words
  await main.getByLabel('Find a term').fill('demurrage');
  await expect(main.getByRole('region', { name: 'Glossary' })).toContainText('free days');
  expect(app.errors).toEqual([]);
});

test('the Running the day tour ends by offering its lesson', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  const demo = page.getByRole('region', { name: 'Guided demo' });
  await demo.getByRole('button', { name: 'All tours' }).click();
  await page.getByRole('list', { name: 'Tours' }).getByRole('listitem').filter({ hasText: 'Running the day' }).click();
  for (let i = 0; i < 40 && (await demo.getByRole('button', { name: 'Next', exact: true }).count()); i++) await demo.getByRole('button', { name: 'Next', exact: true }).click();
  await demo.getByRole('button', { name: 'Practise it: Find a shipment' }).click();
  await expect(page.getByRole('region', { name: 'Lesson' })).toContainText('Find a shipment');
  await expect(demo).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
