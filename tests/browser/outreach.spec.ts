// Carrier outreach (#561) in the sandbox: nothing goes alone at the start; a drafted chase is approved, sent on the
// simulated network, and the carrier's reply waits in intake for a person to post.
import { test, expect, loadDemo } from './fixtures';

test('chases are drafted by rule, approved by a person and answered through intake', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'intake'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Read email' }).click();
  const box = main.getByTestId('outreach');
  await expect(box).toContainText('Chase carriers');
  await expect(box).toContainText('none: every message needs a person');
  await expect(box).toContainText('clients are never contacted from here');
  await expect(box.getByTestId('outreach-summary')).toContainText('Summary (simulated):');
  await expect(box.getByTestId('outreach-summary')).toContainText('waiting for a person');
  await expect(box.getByTestId('outreach-summary')).toContainText('approved, not sent');
  const draft = box.getByRole('button', { name: /^Draft chases/ });
  if (await draft.count()) {
    await draft.click();
    const chase = box.getByTestId('chase').first();
    await expect(chase).toContainText('Waiting for a person');
    await chase.getByRole('button', { name: 'Approve' }).click();
    await expect(chase).toContainText('Approved by');
    await chase.getByRole('button', { name: 'Send (simulated)' }).click();
    await expect(chase).toContainText(/Sent .*\(simulated\)/);
    await main.getByRole('button', { name: /^Inbox/ }).click();
    await expect(main.getByText(/Reply from .* \(simulated\)/).first()).toBeVisible();
  } else {
    await expect(box.getByRole('button', { name: 'Nothing to chase now' })).toBeDisabled();
  }
  expect(app.errors).toEqual([]);
});
