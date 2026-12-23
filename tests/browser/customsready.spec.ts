// Customs papers before arrival (#1186): from the Academy's practice import, a missing certificate and a difference are
// found days ahead, the message is written, a person says it was sent, and settling the difference makes it ready.
import { test, expect, loadDemo } from './fixtures';

test('papers missing or differing are found before an import arrives, and asked for', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  const lesson = page.locator('main').getByRole('article', { name: 'Track: Ocean and air' }).getByRole('listitem', { name: 'Lesson: Customs papers before the ship arrives' });
  await lesson.getByRole('button', { name: /^Start/ }).click();
  const bar = page.getByRole('region', { name: 'Lesson' });
  await bar.getByRole('button', { name: /^Start (the lesson|again)$/ }).click();
  const answer = (choice: string) => bar.getByRole('group', { name: 'Choose an answer' }).getByRole('button', { name: choice, exact: true }).click();

  await page.evaluate(() => (location.hash = 'audit'));
  await page.getByRole('navigation', { name: 'Audit views' }).getByRole('button', { name: 'Customs papers' }).click();
  const main = page.locator('main');
  const row = main.getByTestId('customs-row').filter({ hasText: 'LSN-' });
  const head = row.getByRole('button', { expanded: false }).first();
  if (await head.isVisible().catch(() => false)) await head.click();
  await expect(row).toContainText('Packages: the papers differ');
  await expect(row).toContainText('Certificate of origin not here');
  await expect(row).toContainText('days');
  await expect(row).toContainText('to ₹');
  await answer('The number of packages');
  await answer('The goods can clear, at the normal duty');
  const message = row.getByTestId('customs-message');
  await expect(message).toHaveCount(0);
  // in shadow the desk's choice stays hidden; once it may propose, its message waits for a person
  const desk = main.getByTestId('customs-desk');
  await desk.getByRole('button', { name: 'Look now' }).click();
  await expect(desk).toContainText('Looked.');
  await expect(message).toHaveCount(0);
  await desk.getByRole('button', { name: 'Let it propose' }).click();
  await expect(desk).toContainText('1 message proposed');
  await expect(message).toContainText('Proposed by the Customs desk');
  await expect(message).toHaveCount(1);
  await expect(message).toContainText('Practice Supplier FZE');
  await expect(message).not.toContainText('₹');
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/light.png` });
    await page.emulateMedia({ colorScheme: 'dark' });
    await row.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/dark.png` });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.SHOTS}/phone.png` });
    await message.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/phone2.png` });
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await message.getByRole('button', { name: 'I have sent it' }).click();
  await expect(message).toContainText('Sent by');
  await expect(row).toContainText('Asked for on');
  await expect(desk).toContainText('Nothing proposed is waiting');

  // the simulated supplier answers by itself; the reply goes through Intake, and the line is ready once it is attached
  await expect(row).toContainText('Answered: the reply waits in Intake', { timeout: 40_000 });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/answered.png` });
  await message.getByRole('button', { name: 'Open Intake' }).click();
  await main.getByRole('button', { name: /Reply from Practice Supplier FZE \(simulated\)/ }).first().click();
  const papers = main.getByTestId('intake-papers');
  await expect(papers).toContainText('Takes the place of Practice packing list');
  await expect(papers).toContainText('Practice certificate of origin');
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/intake.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await papers.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/intakephone.png` });
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await main.getByRole('button', { name: 'Attach to the shipment' }).click();
  await page.evaluate(() => (location.hash = 'audit'));
  await page.getByRole('navigation', { name: 'Audit views' }).getByRole('button', { name: 'Customs papers' }).click();
  await expect(row).toContainText('Ready');
  await expect(row).not.toContainText('the papers differ');
  await answer('Ready');
  await expect(bar.getByTestId('lesson-complete')).toBeVisible();
  await row.getByRole('button', { name: 'Open the shipment' }).click();
  const aside = page.locator('aside').filter({ hasText: 'Timeline' });
  await aside.getByRole('button', { name: /^Documents/ }).click();
  await expect(aside).toContainText(/was replaced by Practice packing list .* \(corrected\)/);
  expect(app.errors).toEqual([]);
});

test('the demo shows mostly ready imports, and the desk looks by itself', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  // a fresh visit with no round on record: the agents' timer must run the Customs desk with nobody pressing anything
  await page.evaluate(() => localStorage.removeItem('fourpl.agentsRun.sandbox'));
  await page.reload();
  await page.evaluate(() => (location.hash = 'audit'));
  await page.getByRole('navigation', { name: 'Audit views' }).getByRole('button', { name: 'Customs papers' }).click();
  const head = page.getByTestId('customs-ready').getByRole('heading', { level: 1 });
  await expect(head).toHaveText(/^\d+ of \d+ imports ready for customs$/);
  const [ready, all] = (await head.innerText()).match(/\d+/g)!.map(Number);
  expect(ready).toBeGreaterThan(all / 2);
  expect(ready).toBeLessThan(all);
  const rows = page.getByTestId('customs-row');
  await expect(rows).toHaveCount(all);
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/demo.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.SHOTS}/demophone.png` });
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  const byItself = () =>
    page.evaluate(() => {
      const store = JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: Ev; events?: Ev[] }>;
      type Ev = { type: string; duty?: string; proposals?: unknown[] };
      return Object.values(store).flatMap((d) => (d.event ? [d.event] : (d.events ?? []))).filter((e) => e.type === 'AGENT_PROPOSED' && e.duty === 'customs.readiness').reduce((n, e) => n + (e.proposals?.length ?? 0), 0);
    });
  await expect.poll(byItself, { timeout: 60_000, message: 'the timer ran the Customs desk' }).toBeGreaterThan(0);
  expect(app.errors).toEqual([]);
});
