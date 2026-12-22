// Inventory optimisation (#714, IBP part 3): practice inputs give targets for every SKU and
// site, the central-versus-regional comparison at the same service level, and adopting a policy
// feeds the supply plan.
import { test, expect, loadDemo } from './fixtures';

test('inventory policy: practice targets, two-tier comparison, adoption', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Inventory policy', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Inventory policy' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Add practice inputs (sandbox)' }).click();
  await expect(page.getByRole('status')).toContainText('Practice inputs added in the sandbox', { timeout: 30_000 });
  const table = page.getByLabel('Target stock by SKU and site', { exact: true });
  await expect(table).toContainText('KES-TV55 · BOM');
  await expect(table).toContainText('shortfall');
  await expect(table).toContainText('excess');
  const compare = page.getByLabel('Central against regional', { exact: true });
  // sites sort alphabetically, so the default centre is BLR; choose DEL to pin the comparison
  await compare.getByLabel('Central site', { exact: true }).selectOption('DEL');
  await expect(compare).toContainText('Regional: every site holds');
  await expect(compare).toContainText('Central at DEL');
  await expect(compare).toContainText('less stock in total');
  await page.getByRole('button', { name: 'Propose every target as a policy' }).click();
  await expect(page.getByRole('status')).toContainText('policies proposed', { timeout: 30_000 });
  const proposals = page.getByLabel('Policy proposals', { exact: true });
  await proposals.getByRole('button', { name: 'Adopt' }).first().click();
  await expect(page.getByRole('status')).toContainText('Policy adopted', { timeout: 30_000 });
  await expect(proposals).toContainText('feeding the supply plan');
  expect(app.errors).toEqual([]);
});
