// The agents' control room (#1181): everything starts in shadow with limits at zero, an admin changes that and it shows on
// every screen, and a stop holds until an admin starts it again. The gate itself is proved in tests/logic/agentgatetest.ts.
import { ahead, test, expect, loadDemo, movableClock } from './fixtures';

test('agents: the team and its jobs, and stopping one agent and then all', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await loadDemo(app);
  await app.open('ops');
  await expect(page.getByText('Who is in the room')).toBeVisible();
  await page.getByRole('button', { name: /^Everyday work/ }).click();
  const team = page.getByRole('region', { name: 'The team' });
  await expect(team.getByRole('group', { name: 'Finance', exact: true })).toContainText('Freight audit');
  await expect(page.getByRole('region', { name: 'Changes to the agents' })).toContainText('limits at zero');

  // the Twin analyst's everyday job (#1188) counts what it tried
  await team.getByRole('button', { name: /^Rehearsals/ }).click();
  await expect(team.getByRole('group', { name: 'Twin analyst', exact: true })).toContainText('0 plans tried');

  await team.getByRole('button', { name: 'Stop Finance' }).click();
  await expect(team.getByRole('group', { name: 'Finance', exact: true })).toContainText('Stopped');
  await expect(team.getByRole('group', { name: 'Tower lead', exact: true }).getByText('Stopped')).toHaveCount(1); // the ops room, which Finance sits in
  await team.getByRole('button', { name: 'Start again' }).click();
  await expect(team.getByText('Stopped')).toHaveCount(0);

  await page.getByRole('button', { name: 'Stop all agents' }).click();
  await expect(page.getByRole('heading', { name: 'Every agent is stopped' })).toBeVisible();
  await page.getByRole('button', { name: 'Start all again' }).click();
  await expect(page.getByRole('button', { name: 'Stop all agents' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Changes to the agents' })).toContainText('Started again: every agent');
  expect(app.errors).toEqual([]);
});

test('agents: they look by themselves while the app is open, one tab at a time, and an admin sets the mode', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await movableClock(page);
  await loadDemo(app);
  await app.open('ops');
  await page.getByRole('button', { name: /^Everyday work/ }).click();
  const desk = page.getByLabel('Agents’ everyday work');
  await expect(desk).toContainText('They have not looked yet in this browser');
  // nobody presses anything: the first round comes some 15 seconds after opening
  await ahead(page, desk.getByText(/Last looked/), 'the agents look by themselves');
  await page.getByRole('button', { name: /^Exceptions queue/ }).click();
  await expect(desk).toContainText('until a person has decided'); // it worked in shadow, and its answers are only counted
  await expect(page.getByRole('heading', { name: 'Nothing waits for you' })).toBeVisible();

  await page.getByRole('group', { name: 'Mode of Exceptions queue' }).getByRole('button', { name: 'Proposes' }).click();
  await expect(page.getByRole('region', { name: 'Changes to the agents' })).toContainText('Exceptions queue: Shadow to Proposes');
  await page.getByRole('button', { name: 'Look now' }).click();
  await expect(page.getByRole('heading', { name: /proposals? waits? for you/ })).toBeVisible();

  // a second tab opened straight afterwards does not do the same round again
  const stamp = () => page.evaluate(() => localStorage.getItem('fourpl.agentsRun.sandbox'));
  const before = await stamp();
  const second = await page.context().newPage();
  await movableClock(second, await page.evaluate(() => Date.now()));
  await second.goto(page.url());
  await expect(second.getByText('Who is in the room')).toBeVisible();
  await second.clock.runFor(20_000);
  await second.waitForTimeout(2_000); // a round takes a moment to write its time
  expect(await stamp()).toBe(before);
  expect(app.errors).toEqual([]);
});
