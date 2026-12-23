// Planning desk (#1187): an ordinary month raises nothing, a jump raises one decision with options; in shadow mode the
// desk's answer is not shown; once an admin lets it propose, a person takes the decision up.
import { test, expect } from './fixtures';

test('planning desk: practice example, shadow mode, then a decision taken up', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Planning desk', exact: true }).click();
  const desk = page.getByLabel('Planning desk', { exact: true });
  await expect(desk.getByTestId('desk-mode')).toContainText('Shadow', { timeout: 30_000 });

  // the example, worked out on the page
  await desk.getByRole('button', { name: 'Show an ordinary month' }).click();
  await expect(desk.getByTestId('desk-example')).toContainText(/items watched, (nothing raised|\d decisions? raised)/);
  await desk.getByRole('button', { name: 'Show a jump in demand' }).click();
  const card = desk.getByTestId('desk-decision').filter({ hasText: 'KES-WM-7' });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Simulated');
  await expect(card.getByTestId('desk-option-nothing').first()).toContainText('Do nothing');
  await expect(card.getByTestId('desk-option-expedite').first()).toContainText('₹');
  await expect(card.getByRole('button', { name: 'Take up the suggestion' })).toHaveCount(0);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-example.png` });

  // the same jump in the sandbox: in shadow, the desk looks and says nothing of what it found
  await desk.getByRole('button', { name: 'Add the jump to the sandbox' }).click();
  await expect(desk.getByTestId('desk-added')).toContainText('Added to the sandbox', { timeout: 60_000 });
  await page.reload();
  await page.getByRole('button', { name: 'Planning desk', exact: true }).click();
  await desk.getByRole('button', { name: 'Look now' }).click();
  await expect(desk.getByRole('status').filter({ hasText: 'It has looked.' })).toBeVisible({ timeout: 30_000 });
  await expect(desk.getByTestId('desk-decision')).toHaveCount(0);
  await expect(desk.getByTestId('desk-watched')).toHaveCount(0);

  // an admin lets it propose (the control room's setting, written here as its event), and it looks again
  await page.waitForTimeout(600); // the local store saves 300 ms after a write
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => (localStorage.getItem(k) ?? '').includes('"DEMAND_PLAN_FINALISED"'))!;
    const docs = JSON.parse(localStorage.getItem(key)!);
    const me = Object.values(docs).map((d) => (d as { event?: { type: string; actor: string } }).event).find((e) => e?.type === 'DEMAND_PLAN_FINALISED')!.actor;
    const t = Date.now();
    docs['events/mode-test'] = { kind: 'event', event: { id: 'mode-test', aggregateId: '_agents', shipmentId: '_agents', type: 'AGENT_MODE_SET', duty: 'planning.stock', mode: 'propose', occurredAt: t, recordedAt: t, source: 'manual', actor: me } };
    localStorage.setItem(key, JSON.stringify(docs));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Planning desk', exact: true }).click();
  await desk.getByRole('button', { name: 'Look now' }).click();
  await expect(desk.getByRole('heading', { name: '1 planning decision to make' })).toBeVisible({ timeout: 30_000 });
  const mine = desk.getByTestId('desk-decision');
  await expect(mine).toHaveCount(1);
  await expect(mine).toContainText('Move');
  if (process.env.SHOT) {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 1440, height: 1500 });
      await page.screenshot({ path: `${process.env.SHOT}-d-${scheme}.png` });
      await page.setViewportSize({ width: 390, height: 1900 });
      await page.screenshot({ path: `${process.env.SHOT}-m-${scheme}.png` });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await mine.getByRole('button', { name: 'Turn it down' }).click();
  await expect(mine).toContainText('Say why');
  await mine.getByRole('button', { name: 'Take up the suggestion' }).click();
  await expect(desk.getByLabel('Decided', { exact: true })).toContainText('Taken up', { timeout: 30_000 });
  await expect(desk.getByTestId('desk-decision')).toHaveCount(0);
});
