// The agents' control room (#1181): everything starts in shadow with limits at zero, an admin changes that and it shows on
// every screen, and a stop holds until an admin starts it again. The gate itself is proved in tests/logic/agentgatetest.ts.
import { test, expect, loadDemo } from './fixtures';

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
