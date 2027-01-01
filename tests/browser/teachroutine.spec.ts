// Teach a routine (#1190): with no Claude, a person builds the steps by hand, sees them on past cases, and starts the
// routine; it joins its desk in shadow mode. What the kernel refuses is proved in tests/logic/taughttest.ts.
import { test, expect } from './fixtures';
import { quietTrucks } from '../../src/kernel/lessons/teachroutine';

test('a routine built by hand is tested on past cases and starts in shadow mode', async ({ app }) => {
  test.setTimeout(120_000);
  const { page } = app;
  const c = quietTrucks({ learner: 'u', lessonId: 'l', attempt: 1, now: Date.now() });
  await page.addInitScript(([key, v]) => {
    localStorage.setItem('fourpl.autoSim', '0');
    if (!localStorage.getItem(key)) localStorage.setItem(key, v);
  }, ['fourpl-os-local-v1', JSON.stringify({ 'events/case': { kind: 'batch', source: 'sim', label: 'Practice case', events: c.events } })] as const);
  await app.open('ops');
  await page.getByRole('button', { name: 'Teach a routine' }).click();

  // no Claude here: the words are kept and the rule-read steps open in the same form
  await page.getByLabel('In your own words').fill('When a truck goes quiet, ask the carrier.');
  await page.getByRole('button', { name: 'Turn into steps with Claude' }).click();
  const steps = page.getByRole('region', { name: 'Steps of the routine' });
  await expect(steps.getByRole('alert')).toContainText('rule-read from your words');
  await expect(steps.getByRole('alert')).toContainText('from the list');
  await expect(page.getByLabel('In your own words')).toHaveValue('When a truck goes quiet, ask the carrier.');

  await steps.getByLabel('Name').fill('Quiet trucks');
  await expect(steps.getByRole('button', { name: 'Road leg has gone silent' })).toHaveAttribute('aria-pressed', 'true');
  await expect(steps.getByLabel('Step 1: action')).toHaveValue('chase'); // rule-read, not toggled or re-picked
  await expect(steps.getByRole('button', { name: 'Start in shadow mode' })).toHaveCount(0); // not before a test
  await steps.getByRole('button', { name: 'Test on past cases' }).click();
  const result = page.getByRole('region', { name: 'Test on past cases' });
  await expect(result).toContainText('It would have acted in 5 of 5 past cases');
  await expect(result).toContainText('3 of 5');
  await expect(result).toContainText('too few to judge by');
  await expect(result).toContainText('closed it as “No action needed”');

  // a change after the test asks for a new one
  await steps.getByRole('button', { name: 'Add a step' }).click();
  await expect(steps.getByRole('button', { name: 'Start in shadow mode' })).toHaveCount(0);
  await steps.getByLabel('Step 2: add a check').selectOption('asked');
  await steps.getByRole('button', { name: 'Test on past cases' }).click();
  await expect(result).toBeVisible();
  if (process.env.SHOTS) for (const [w, h] of [[1440, 1500], [390, 1800]] as const) for (const scheme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/1190-test-${w}-${scheme}.png` });
  }
  await steps.getByRole('button', { name: 'Start in shadow mode' }).click();

  const mine = page.getByRole('region', { name: 'Taught routines' }).getByRole('listitem', { name: 'Quiet trucks' });
  await expect(mine).toContainText('Shadow');
  await expect(mine).toContainText('Carrier desk');
  if (process.env.SHOTS) for (const w of [1440, 390]) (await page.setViewportSize({ width: w, height: 900 }), await page.screenshot({ path: `${process.env.SHOTS}/1190-used-${w}.png` }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Open Everyday work' }).click();
  const desk = page.getByRole('region', { name: 'The team' }).getByRole('group', { name: 'Carrier desk', exact: true });
  await desk.getByRole('button', { name: /Quiet trucks/ }).click();
  await expect(desk.getByRole('group', { name: 'Limits of Quiet trucks' })).toContainText('nothing is done alone');
  await page.getByRole('button', { name: 'Look now' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing waits for you' })).toBeVisible(); // in shadow, nobody is shown it

  await page.getByRole('button', { name: 'Teach a routine' }).click();
  await mine.getByRole('button', { name: 'Take out of use' }).click();
  await expect(mine).toHaveCount(0);
  if (process.env.SHOTS) {
    await page.getByRole('button', { name: 'Show past cases' }).click();
    await page.screenshot({ path: `${process.env.SHOTS}/1190-cases.png` });
  }
  expect(app.errors).toEqual([]);
});
