import { test, loadDemo } from '/home/claude/wt-1181b/tests/browser/fixtures';
test('shots', async ({ app }) => {
  const { page } = app; test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await loadDemo(app); await app.open('ops');
  await page.getByRole('button', { name: /^Everyday work/ }).click();
  await page.waitForTimeout(1500);
  for (const b of await page.getByRole('button', { name: /Freight audit|Ops room$|Exceptions queue/ }).all()) await b.click().catch(()=>{});
  const pages=[['light',1440],['light',390],['dark',1440],['dark',390]] as const;
  for (const [s,w] of pages){ await page.emulateMedia({ colorScheme: s }); await page.setViewportSize({ width: w, height: w===390?844:900 }); await page.waitForTimeout(500); await page.screenshot({ path: `/tmp/shots/${s}-${w}.png` });
   await page.getByRole('region',{name:'The team'}).scrollIntoViewIfNeeded(); await page.locator('[aria-label="Finance"]').first().scrollIntoViewIfNeeded(); await page.locator('[aria-label="Finance"]').first().evaluate(e=>e.scrollIntoView({block:'start'})); await page.waitForTimeout(300); await page.screenshot({ path: `/tmp/shots/${s}-${w}-team.png` }); await page.locator('.scroll-y').last().evaluate(e=>e.scrollTo(0,0)); }
});
