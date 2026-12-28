// Not a test CI runs (#1612): the trace behind the issue's figures. To run it, copy it to tests/browser/longtasks.spec.ts and
// import from './fixtures'. OUT=file.json is needed; PROF=file.json keeps a CPU profile; OFF=20000 or 60000 silences the timers of
// that length; SECS, SCREEN and ARTIFACT as named. An unminified build (parcel build --no-optimize) gives readable names.
import { writeFileSync } from 'node:fs';
import { test, expect, loadDemo } from '../fixtures';
const OFF = Number(process.env.OFF ?? 0);
const SECS = Number(process.env.SECS ?? 330);
test('long tasks', async ({ app }) => {
  const { page } = app;
  test.setTimeout(1500_000);
  await page.addInitScript((off) => {
    const w = window as any;
    w.__log = []; w.__off = 0;
    const st = window.setTimeout.bind(window), si = window.setInterval.bind(window);
    const from = () => (new Error().stack ?? '').split('\n').slice(3, 5).map((s) => s.trim().replace(/https?:\/\/[^/]+\//, '').slice(0, 130)).join(' < ');
    const timed = (kind: string, ms: number, f: any, src: string) => (...a: any[]) => { const t = performance.now(); try { return typeof f === 'function' ? f(...a) : undefined; } finally { const d = performance.now() - t; if (d > 20 || kind === 'every') w.__log.push([Math.round(t), kind + ' ' + ms, Math.round(d), src]); } };
    w.setTimeout = (f: any, ms = 0, ...a: any[]) => st(timed('after', ms, f, from()), ms, ...a);
    w.setInterval = (f: any, ms = 0, ...a: any[]) => { const g = timed('every', ms, f, from()); return si((...x: any[]) => { if (off && ms === off && w.__off) return; return g(...x); }, ms, ...a); };
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { const t = performance.now(); try { return set.call(this, k, v); } catch (e) { w.__log.push([Math.round(t), 'STORE FULL', Math.round(performance.now() - t), `${k} ${Math.round(v.length / 1e6)}M`]); throw e; } finally { if (v.length > 1e5) w.__log.push([Math.round(t), 'setItem', Math.round(performance.now() - t), `${k} ${(v.length / 1e6).toFixed(1)}M`]); } };
    const js = JSON.stringify;
    JSON.stringify = function (...a: any[]) { const t = performance.now(); const r = (js as any)(...a); const d = performance.now() - t; if (d > 30) w.__log.push([Math.round(t), 'stringify', Math.round(d), `${((r?.length ?? 0) / 1e6).toFixed(1)}M`]); return r; } as any;
  }, OFF);
  await loadDemo(app);
  await app.open('data');
  await page.getByRole('group', { name: 'Scale test' }).getByRole('button', { name: '+10,000' }).click();
  await expect(page.getByText(/10,000 simulated shipments added/)).toBeVisible({ timeout: 400_000 });
  await page.waitForTimeout(30_000);
  await page.evaluate((h) => (location.hash = h), process.env.SCREEN ?? 'ops');
  await page.waitForTimeout(8000);
  const cdp = await page.context().newCDPSession(page);
  if (process.env.PROF) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 2000 }); await cdp.send('Profiler.start'); }
  const perf0 = await page.evaluate(() => { const w = window as any; w.__log = []; w.__off = 1; w.__t0 = performance.now(); w.__long = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__long.push([Math.round(e.startTime - w.__t0), Math.round(e.duration)]))).observe({ type: 'longtask' }); return w.__t0; });
  for (let s = 0; s < SECS; s += 15) await page.waitForTimeout(15_000);
  const out = await page.evaluate(() => { const w = window as any; return { long: w.__long, log: w.__log.map((x: any[]) => [x[0] - Math.round(w.__t0), ...x.slice(1)]) }; });
  if (process.env.PROF) writeFileSync(process.env.PROF, JSON.stringify((await cdp.send('Profiler.stop')).profile));
  writeFileSync(process.env.OUT!, JSON.stringify(out));
  const big = out.long.filter((x: number[]) => x[1] >= 300);
  console.log(`T off=${OFF} total long ${out.long.reduce((a: number, x: number[]) => a + x[1], 0)} ms, >=300 ms: ${big.map((x: number[]) => `${(x[0] / 1000).toFixed(1)}s:${x[1]}`).join(' ')}`);
  void perf0;
});
