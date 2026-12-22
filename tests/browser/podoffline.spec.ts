// The driver link without signal (#391): pod.html, its service worker and manifest served from this repo on
// localhost, with the team's server answered by the test. The link is opened once with signal; then the network is
// cut, the page reopens from the phone's copy, a delivery is recorded and kept on the phone; when the network returns
// it is sent once, with the time it was taken, and opening the link again sends nothing more.
import { test, expect } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AddressInfo } from 'node:net';

const FILES: Record<string, [string, string]> = {
  '/pod.html': ['pod.html', 'text/html'],
  '/pod-sw.js': ['public/pod-sw.js', 'text/javascript'],
  '/pod.webmanifest': ['public/pod.webmanifest', 'application/manifest+json'],
  '/favicon.svg': ['public/favicon.svg', 'image/svg+xml'],
};
let server: Server;
let origin = '';
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const f = FILES[new URL(req.url ?? '/', 'http://x').pathname];
    if (!f) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': f[1], 'cache-control': 'no-store' }).end(readFileSync(resolve(f[0])));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://localhost:${(server.address() as AddressInfo).port}`;
});
test.afterAll(() => new Promise<void>((r) => server.close(() => r())));

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC', 'base64');

test('a delivery recorded without signal is sent once, with the time it was taken', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const SUPA = 'https://stub-team.supabase.co';
  await context.addInitScript(`window.__BACKEND = { supabaseUrl: '${SUPA}' };`);
  const calls: { op: string; captureId?: string; capturedAt?: number }[] = [];
  const recorded = new Set<string>();
  await context.route(`${SUPA}/functions/v1/pod`, async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}');
    calls.push({ op: body.op, captureId: body.captureId, capturedAt: body.capturedAt });
    const json = (o: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (body.op === 'view') return json(recorded.size ? { ok: true, state: 'done', delivery: { ref: '4PL-2612-0001' } } : { ok: true, state: 'open', delivery: { ref: '4PL-2612-0001', place: 'Bhiwandi DC', plannedAt: Date.UTC(2026, 11, 19, 8) } });
    if (body.op === 'upload') return json(recorded.has(body.captureId) ? { ok: true, state: 'recorded' } : { ok: true, photo: 'https://stub-storage.test/p', signature: 'https://stub-storage.test/s' });
    if (body.op === 'submit') {
      recorded.add(body.captureId);
      return json({ ok: true, milestone: 'recorded' });
    }
    return json({ ok: false, status: 400, reason: 'unknown' });
  });
  await context.route('https://stub-storage.test/**', (route) => route.fulfill({ status: 200, body: '' }));

  // opened once with signal: the page and the delivery details are kept on the phone
  await page.goto(`${origin}/pod.html#t=tok123`);
  await expect(page.getByRole('heading', { name: 'Proof of delivery' })).toBeVisible();
  await expect(page.locator('body')).toContainText('Bhiwandi DC');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload(); // controlled by the worker from here on
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  // no signal: the page opens from the phone's copy, with the details from before
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('body')).toContainText('Bhiwandi DC');
  await expect(page.locator('#net')).toContainText('No signal');

  await page.locator('#photo').setInputFiles({ name: 'goods.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('#preview')).toBeVisible();
  await page.locator('#name').fill('R. Shah');
  const box = (await page.locator('#sig').boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 90, { steps: 6 });
  await page.mouse.move(box.x + 200, box.y + 50, { steps: 6 });
  await page.mouse.up();
  const before = Date.now();
  await page.locator('#go').click();
  await expect(page.locator('body')).toContainText('Saved on this phone, sending when online.');
  const after = Date.now(); // the time is taken when the capture is saved, just after the tap
  expect(calls.filter((c) => c.op === 'submit')).toHaveLength(0);

  // still offline, the link opened again shows it waiting
  await page.reload();
  await expect(page.locator('body')).toContainText('Saved on this phone, sending when online.');

  // signal returns a while later: sent once, with the time it was taken
  await page.waitForTimeout(1500);
  const restored = Date.now();
  await context.setOffline(false);
  await expect(page.locator('body')).toContainText('Proof of delivery received.');
  const submits = calls.filter((c) => c.op === 'submit');
  expect(submits).toHaveLength(1);
  expect(submits[0].capturedAt!).toBeGreaterThanOrEqual(before - 5);
  expect(submits[0].capturedAt!).toBeLessThanOrEqual(after + 5);
  expect(submits[0].capturedAt!).toBeLessThan(restored);

  // opened again: nothing more is sent
  await page.reload();
  await expect(page.locator('body')).toContainText('already been sent');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(500);
  expect(calls.filter((c) => c.op === 'submit')).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('a pickup link asks for the pickup photo and the person handing over (#827)', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const SUPA = 'https://stub-team.supabase.co';
  await context.addInitScript(`window.__BACKEND = { supabaseUrl: '${SUPA}' };`);
  const submits: { captureId?: string }[] = [];
  await context.route(`${SUPA}/functions/v1/pod`, async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}');
    const json = (o: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (body.op === 'view') return json({ ok: true, state: 'open', delivery: { ref: '4PL-2612-0002', place: 'Nhava Sheva', plannedAt: Date.UTC(2026, 11, 22, 8), stage: 'pickup' } });
    if (body.op === 'upload') return json({ ok: true, photo: 'https://stub-storage.test/p', signature: 'https://stub-storage.test/s' });
    if (body.op === 'submit') {
      submits.push({ captureId: body.captureId });
      return json({ ok: true, milestone: 'recorded' });
    }
    return json({ ok: false, status: 400, reason: 'unknown' });
  });
  await context.route('https://stub-storage.test/**', (route) => route.fulfill({ status: 200, body: '' }));
  await page.goto(`${origin}/pod.html#t=tokpick1`);
  await expect(page.getByRole('heading', { name: 'Pickup photo' })).toBeVisible();
  await expect(page.locator('body')).toContainText('pickup at Nhava Sheva');
  await expect(page.getByText('Name of the person handing over')).toBeVisible();
  await page.locator('#photo').setInputFiles({ name: 'goods.png', mimeType: 'image/png', buffer: PNG });
  await page.locator('#name').fill('S. Iyer');
  const box = (await page.locator('#sig').boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 150, box.y + 80, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Send pickup photo' })).toBeEnabled();
  await page.getByRole('button', { name: 'Send pickup photo' }).click();
  await expect(page.locator('body')).toContainText('Pickup photo received.');
  expect(submits).toHaveLength(1);
  expect(errors).toEqual([]);
});
