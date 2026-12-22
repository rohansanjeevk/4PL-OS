// Live network flows (#833) on WebGPU: in a browser that offers a WebGPU adapter (here Chromium with SwiftShader's
// Vulkan), the trails are drawn with WebGPU rather than WebGL2. Skipped where the browser offers no adapter.
import { test, expect, loadDemo } from './fixtures';

test.use({ launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader'] } });

test('live flows draw with WebGPU where the browser offers it', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open('');
  const hasAdapter = await page.evaluate(async () => !!(await (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu?.requestAdapter()));
  test.skip(!hasAdapter, 'this browser offers no WebGPU adapter');
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Lanes map', exact: true }).click();
  await page.getByTestId('lanemap-flows').check();
  const flows = page.getByTestId('lanemap-flowlayer');
  await expect(flows).toBeVisible({ timeout: 60_000 });
  await expect(flows).toHaveAttribute('data-tier', 'webgpu', { timeout: 30_000 });
  await expect(flows).toHaveAttribute('data-drawn', 'webgpu', { timeout: 30_000 });
  await page.getByTestId('lanemap-flowlayer-now').click();
  await expect.poll(async () => Number(await flows.getAttribute('data-heads'))).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'test-results/mapflows/lanes-webgpu.png' });
  expect(app.errors.filter((e) => !/WebGL|GPU|webgpu/i.test(e))).toEqual([]);
});
