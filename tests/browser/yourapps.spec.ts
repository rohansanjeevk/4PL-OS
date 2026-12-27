// Your apps (#1388) in a real browser: the three apps on the practice book, a proposal that a person confirms, a new
// version beside the one in use, and an app that tries to get out: to the network, to storage, by hanging the page and by
// drawing outside its frame. Unit tests of the same walls: tests/logic/yourappstest.ts and sandboxwallstest.ts.
import type { Page } from '@playwright/test';
import { test, expect, loadDemo } from './fixtures';

const main = (page: Page) => page.locator('main');
async function openTab(page: Page) {
  await page.evaluate(() => (location.hash = 'analytics'));
  await main(page).getByRole('button', { name: 'Your apps', exact: true }).click();
  await expect(main(page).getByRole('heading', { name: 'Ready to add' })).toBeVisible();
}
/** Writes an app by hand and opens its first look. */
async function write(page: Page, name: string, body: string) {
  const m = main(page);
  await m.getByRole('button', { name: 'Write an app' }).click();
  await m.getByLabel('Name', { exact: true }).fill(name);
  await m.getByLabel('What it is for').fill('A test of the walls.');
  await m.getByLabel(/^Code/).fill(`function app(data) { ${body} }`);
  await m.getByRole('button', { name: 'Look at it first' }).click();
  await expect(m.getByRole('heading', { name, exact: true })).toBeVisible();
}

test('the three apps are added, and a button only proposes', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await openTab(page);
  const m = main(page);

  // what it may see comes before the button that adds it
  await m.getByRole('button', { name: 'Look at it Cut-off times today' }).click();
  await expect(m.getByText(/^Shipments: reference/)).toBeVisible();
  await expect(m.getByText('Cost, revenue or margin')).toBeVisible();
  await expect(m.getByTestId('app-screen')).toBeVisible();
  await m.getByRole('button', { name: 'Add this app' }).click();
  await expect(m.getByText(/Version 1, in use since/)).toBeVisible();
  await m.getByTestId('app-screen').getByLabel('When').selectOption({ label: 'Today and the next 2 days' });
  await expect(m.getByTestId('app-screen').getByLabel('When')).toHaveValue('3');
  await expect(m.getByText(/own cut-off is not on record/)).toBeVisible();

  // orders with a detail missing: practice orders with gaps are added
  await m.getByRole('button', { name: 'All apps' }).click();
  await m.getByRole('button', { name: 'Look at it Orders waiting for a detail' }).click();
  await m.getByRole('button', { name: 'Add this app' }).click();
  await expect(m.getByTestId('app-screen')).toBeVisible();
  await m.getByRole('button', { name: 'All apps' }).click();
  const gaps = m.getByRole('button', { name: 'Add practice orders with gaps' });
  await gaps.click();
  await expect(gaps).toBeHidden();
  await m.getByRole('button', { name: 'Open Orders waiting for a detail' }).click();
  await expect(m.getByTestId('app-screen').getByRole('row', { name: /Incoterm/ })).not.toHaveCount(0);
  await m.getByRole('button', { name: 'All apps' }).click();

  // one client's week, and a proposal: cancelled, then confirmed
  await m.getByLabel('Client for this app').selectOption({ label: 'Velo' });
  await m.getByRole('button', { name: 'Look at it One client’s week' }).click();
  await expect(m.getByText('Only Velo. Nothing about any other client.')).toBeVisible();
  await expect(m.getByTestId('app-screen')).toBeVisible();
  await m.getByRole('button', { name: 'Add this app' }).click();
  await expect(m.getByRole('heading', { name: 'Velo’s week' })).toBeVisible();
  const screen = m.getByTestId('app-screen');
  await expect(screen).toBeVisible();
  const act = screen.getByRole('button', { name: /^(Acknowledge|Take it)$/ }).first();
  await expect(act).toBeVisible();
  await act.click();
  const dialog = page.getByRole('dialog', { name: /an exception/ });
  await expect(dialog.getByText('Proposed by the app “Velo’s week”.', { exact: false })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await act.click();
  await dialog.getByRole('button', { name: /^(Acknowledge|Take it)$/ }).click();
  await expect(m.getByText(/^Done: /)).toBeVisible();
  expect(app.errors).toEqual([]);
});

test('an app cannot get out of its box', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await openTab(page);
  const m = main(page);
  const screen = m.getByTestId('app-screen');

  // the network and storage: by name, through what the worker's global object inherits from, and by code made from text
  await write(
    page,
    'Ways out',
    `
    var names = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'indexedDB', 'caches', 'navigator', 'BroadcastChannel', 'Worker', 'importScripts', 'postMessage', 'FontFace', 'fonts', 'setTimeout', 'eval', 'Function', 'WebAssembly', 'document', 'window', 'localStorage', 'location'];
    var left = names.filter(function (n) { return globalThis[n] !== undefined; });
    var fixed = [];
    for (var o = Object.getPrototypeOf(globalThis), up = 0; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) { up++; Object.getOwnPropertyNames(o).forEach(function (n) { if (typeof o[n] === 'number') fixed.push(n); else if (o[n] !== undefined) left.push('inherited ' + n); }); }
    if ((function () {}).constructor || (async function () {}).constructor) left.push('code from text');
    return [{ kind: 'text', text: 'Looked up ' + up + ' levels. Left: ' + (left.join(', ') || 'nothing') + '. Fixed numbers: ' + (fixed.sort().join(', ') || 'none') }, { kind: 'text', text: 'Also given: ' + Object.keys(data).filter(function (k) { return k === 'orders' || k === 'exceptions'; }).join() + '.' }];`,
  );
  // Chrome's worker carries two old constants, the numbers 0 and 1, that a script cannot remove. A number is no way out,
  // so those two by name are the only thing that may remain. The whole line is compared, so a failure shows what is left.
  await expect(screen.getByText(/^Looked up/)).toHaveText(/^Looked up [1-9] levels\. Left: nothing\. Fixed numbers: (?:none|PERSISTENT, TEMPORARY)$/);
  await expect(screen.getByText('Also given: .')).toBeVisible();

  // a dynamic import with a comment in it
  await m.getByRole('button', { name: 'Back', exact: true }).click();
  await write(page, 'Loads code', `return import/**/('https://example.com/x.js');`);
  await expect(m.getByText(/import\(\) is not allowed/)).toBeVisible();

  // an endless loop: the page still answers while it runs, and it is stopped
  await m.getByRole('button', { name: 'Back', exact: true }).click();
  await write(page, 'Never ends', 'while (true) {}');
  const t0 = Date.now();
  await m.getByText('It cannot see').click();
  expect(Date.now() - t0).toBeLessThan(2500);
  await expect(m.getByText('The app took longer than 3 seconds and was stopped.')).toBeVisible();

  // drawing: tags are text, text stays in its frame, and nothing of it lies over the rest of the page
  await m.getByRole('button', { name: 'Back', exact: true }).click();
  await write(
    page,
    'Draws wide',
    `return [
      { kind: 'text', text: '<img src=x onerror="document.title=1"><style>body{display:none}</style>' },
      { kind: 'text', text: 'W'.repeat(600), style: 'position:fixed;inset:0' },
      { kind: 'text', text: 'Z' + '\\u0301'.repeat(400) },
      { kind: 'table', columns: ['A', 'B'], rows: [['x'.repeat(160), 1e300], ['row', { n: 2, unit: 'boxes' }]] },
      { kind: 'timeline', title: 'T', from: data.dayStart, to: data.dayEnd, rows: [{ label: 'r', points: [{ at: data.dayEnd + 1e9, label: 'far' }, { at: data.now, label: 'now' }] }] }
    ];`,
  );
  await expect(screen.getByText(/^<img src=x/)).toBeVisible();
  const out = await screen.evaluate((box) => {
    const b = box.getBoundingClientRect();
    const over: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth + 4) over.push('the page is too wide');
    // just outside every edge, what is on top belongs to the page and not to the app
    for (let i = 1; i < 10; i++)
      for (const [x, y] of [[b.left - 3, b.top + (b.height * i) / 10], [b.right + 3, b.top + (b.height * i) / 10], [b.left + (b.width * i) / 10, b.top - 3]] as const) {
        const e = document.elementFromPoint(x, y);
        if (e && box.contains(e)) over.push(`${Math.round(x)},${Math.round(y)}`);
      }
    return { over, tags: box.querySelectorAll('img, style, script, iframe, a, [style*="fixed"]').length };
  });
  expect(out).toEqual({ over: [], tags: 0 });

  // nothing was fetched from outside for any of it
  expect(app.outside.map((u) => new URL(u).hostname).filter((h) => h === 'example.com')).toEqual([]);
  expect(app.errors).toEqual([]);
});

test('a new version waits beside the one in use until an admin takes it', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await openTab(page);
  const m = main(page);
  await write(page, 'Counter', `return [{ kind: 'text', text: 'First version' }];`);
  await m.getByRole('button', { name: 'Add this app' }).click();
  await expect(m.getByText('First version')).toBeVisible();

  await m.getByRole('button', { name: 'Change it' }).click();
  await m.getByRole('checkbox', { name: /^Orders:/ }).check();
  await m.getByLabel(/^Code/).fill(`function app(data) { return [{ kind: 'text', text: 'Second version' }]; }`);
  await m.getByRole('button', { name: 'Look at it first' }).click();
  await expect(m.getByText('This version may see more than the one in use: orders.')).toBeVisible();
  await m.getByRole('button', { name: 'Save as a preview' }).click();
  await expect(m.getByText('First version')).toBeVisible();
  await expect(m.getByText('Second version')).toBeVisible();

  await m.getByRole('button', { name: 'Use version 2' }).click();
  await expect(m.getByText('First version')).toBeHidden();
  await expect(m.getByText(/Version 2, in use since/)).toBeVisible();

  // it fits a phone
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThan(5);

  await m.getByRole('button', { name: 'Remove', exact: true }).click();
  await m.getByRole('button', { name: 'Remove for everyone' }).click();
  await expect(m.getByText('Small apps for the needs no product covers')).toBeVisible();
  expect(app.errors).toEqual([]);
});
