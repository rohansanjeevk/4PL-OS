// Ask for a screen (#1411): a question becomes a page filled from the log, with no AI here; it can be kept, opened again
// and removed; its buttons open the usual screens; and a question nothing on record answers says so.
import { test, expect, type App } from './fixtures';
import type { Page } from '@playwright/test';

const load = async (app: App) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
      return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
};
const openAsk = async (page: Page, q = '') => {
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  if (q) await palette.getByLabel('Search').fill(q);
  await palette.getByRole('button', { name: q ? `Ask: “${q}”` : 'Ask a question about your shipments' }).click();
  return page.getByRole('dialog', { name: 'Ask the OS' });
};
const shot = async (page: Page, name: string) => {
  const dir = process.env.SHOTS;
  if (!dir) return;
  for (const [size, w, h] of [['1440', 1440, 1000], ['390', 390, 844]] as const)
    for (const scheme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${dir}/${name}-${size}-${scheme}.png` });
    }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ colorScheme: 'light' });
};

test('a question becomes a page; it is kept, opened again and removed; its buttons only open screens', async ({ app }) => {
  const { page } = app;
  await load(app);
  const dlg = await openAsk(page, 'Why is Kestrel unhappy?');
  await expect(dlg.getByTestId('page-headline')).toContainText('Kestrel');
  await expect(dlg).toContainText('No AI in this environment');
  await expect(dlg).toContainText('practice data, simulated');
  await expect(dlg.getByTestId('page-figures')).toContainText('On-time rate');
  await expect(dlg.getByTestId('page-figures')).toContainText(/likely|too few|nothing to measure/);
  await shot(page, 'good');
  // nothing wider than the phone
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await dlg.evaluate((e) => [...e.querySelectorAll('.scroll-y')].every((x) => x.scrollWidth <= x.clientWidth))).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });

  await dlg.getByRole('button', { name: 'Keep this page' }).click();
  await expect(dlg.getByRole('button', { name: 'Remove from your pages' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.reload();
  const again = await openAsk(page);
  const kept = again.getByRole('region', { name: 'Pages you kept' });
  await expect(kept).toContainText('Why is Kestrel unhappy?');
  await shot(page, 'kept');
  // Reopen the actual kept page directly from the command bar, without asking again.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog', { name: 'Command palette' });
  await search.getByLabel('Search').fill('Kestrel unhappy');
  await search.getByRole('button', { name: 'Kept page: Why is Kestrel unhappy?' }).click();
  await expect(again).toContainText('shown with today’s data');
  await expect(again.getByTestId('page-headline')).toContainText('Kestrel');
  await again.getByRole('button', { name: 'Remove from your pages' }).click();
  await expect(again.getByRole('button', { name: 'Keep this page' })).toBeVisible();

  // a button opens the screen where the person decides, and has decided nothing
  await again.getByRole('group', { name: 'Open to decide' }).getByRole('button', { name: 'Open client updates to approve' }).click();
  await expect(page.locator('main')).toContainText(/Delay notices|updates/i);
  const last = await openAsk(page);
  await expect(last.getByRole('region', { name: 'Pages you kept' })).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test('what to decide, a client left unnamed, and a question no record answers', async ({ app }) => {
  const { page } = app;
  await load(app);
  const dlg = await openAsk(page, 'What should I decide before lunch?');
  await expect(dlg.getByRole('region', { name: 'Waiting for a decision' })).toBeVisible();
  await expect(dlg.getByRole('region', { name: 'Open exceptions' })).toBeVisible();
  await shot(page, 'decide');
  const ask = async (q: string) => {
    await dlg.getByLabel('Question').fill(q);
    await dlg.getByRole('button', { name: 'Ask', exact: true }).click();
  };
  await ask('will it rain in Mumbai tomorrow?');
  await expect(dlg.getByTestId('page-cannot')).toContainText('Weather');
  await shot(page, 'cannot');
  await ask('kestral shipments');
  await expect(dlg.getByTestId('page-unknown-name')).toContainText('“kestral” is not a client, carrier or place on record');
  await expect(dlg.getByTestId('asked-page')).toHaveCount(0);
  await shot(page, 'unknown');
  await dlg.getByTestId('page-unknown-name').getByRole('button', { name: 'Kestrel' }).click();
  await expect(dlg.getByLabel('Question')).toHaveValue('Kestrel shipments');
  await expect(dlg.getByTestId('page-headline')).toContainText('Kestrel');
  await ask('why is this client unhappy?');
  await dlg.getByTestId('page-which-client').getByRole('button', { name: 'Aurum' }).click();
  await expect(dlg.getByTestId('page-headline')).toContainText('Aurum');
  await ask('where are my shipments right now');
  await dlg.getByRole('button', { name: 'Page', exact: true }).click();
  await expect(dlg.getByRole('img', { name: /^Map: \d+ shipments/ })).toBeVisible();
  await shot(page, 'map');
  // the map takes its colours from the page: a change of look while it is open draws it again (#1585)
  const map = dlg.getByRole('img', { name: /^Map: \d+ shipments/ });
  const panel = () => dlg.evaluate((d) => { const i = d.appendChild(document.createElement('i')); i.style.color = 'var(--panel)'; const c = getComputedStyle(i).color.match(/\d+/g)!.slice(0, 3).join(); i.remove(); return c; });
  const was = await panel();
  // a point at sea: the map frames the shipments, so by the hour a corner of it is sea or land (#879)
  const at = await map.evaluate((c, sea) => {
    const { width, height } = c as HTMLCanvasElement;
    const { data } = (c as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, width, height);
    for (let i = 0; i < width * height; i += 7) if (data.slice(i * 4, i * 4 + 3).join() === sea) return [i % width, Math.floor(i / width)];
    return null;
  }, was);
  expect(at, 'the sea has the colour of the panel').not.toBeNull();
  const ground = () => map.evaluate((c, [x, y]) => [...(c as HTMLCanvasElement).getContext('2d')!.getImageData(x, y, 1, 1).data].slice(0, 3).join(), at!);
  await page.evaluate(() => { const s = document.head.appendChild(document.createElement('style')); s.id = 'other-look'; s.textContent = ':root[data-look=other] { --panel: rgb(1, 90, 60); }'; document.documentElement.dataset.look = 'other'; });
  await expect.poll(ground).toBe('1,90,60');
  await page.evaluate(() => { delete document.documentElement.dataset.look; document.getElementById('other-look')!.remove(); });
  await expect.poll(ground).toBe(was);
  await ask('margin by client');
  await expect(dlg).toContainText('Shows cost or margin: for your team, not for a client');
  await shot(page, 'margin');
  await ask('which carrier is the least reliable');
  await expect(dlg.getByRole('region', { name: /by main carrier/ })).toBeVisible();
  await expect(dlg.getByTestId('page-headline')).toContainText('has the lowest on-time rate');
  await shot(page, 'carrier');
  await ask('how much do we owe Maersk');
  await expect(dlg.getByTestId('page-cannot').getByRole('button', { name: 'Open Payables & cash' })).toBeVisible();
  await shot(page, 'owe');
  await ask('what arrives this week');
  await dlg.getByRole('button', { name: 'Page', exact: true }).click();
  await expect(dlg.getByRole('region', { name: 'Planned against expected delivery' })).toBeVisible();
  await shot(page, 'arrivals');
  await ask('compare kestrel and velo');
  await expect(dlg.getByTestId('page-headline')).toContainText(/On-time rate: Kestrel .*Velo/);
  await expect(dlg.getByTestId('page-not-read')).toHaveCount(0);
  await expect(dlg).toContainText('Read as: Kestrel · Velo');
  await shot(page, 'compare');
  await ask('why did costs go up');
  await expect(dlg.getByTestId('page-caution')).toHaveText('This page shows costs, not why they changed.');
  await shot(page, 'why');
  await ask('which carrier is the smelliest');
  await expect(dlg.getByTestId('page-not-read')).toContainText('smelliest');
  await ask('did Kestrel renew');
  await expect(dlg.getByTestId('page-overview')).toContainText('not an answer to your question');
  await shot(page, 'overview');
  await ask('what will diesel cost next year');
  await dlg.getByRole('button', { name: 'Open Diesel prices' }).click();
  await expect(page.locator('main')).toContainText('Diesel');
  expect(app.errors).toEqual([]);
});

// A stand-in for Claude, not Claude: it answers with one good part, one that brings its own figure, and one about everybody.
test('Claude’s page is checked: what brings its own figure or widens the question is left out and said', async ({ app }) => {
  const { page } = app;
  await load(app);
  await page.addInitScript(() => {
    const json = async () => ({
      blocks: [
        { kind: 'headline', about: 'client', filter: { client: 'KES' } },
        { kind: 'figure', measure: 'onTime', filter: { client: 'KES' }, value: 99.9 },
        { kind: 'figure', measure: 'delay', filter: { client: 'KES' } },
        { kind: 'table', of: 'shipments', filter: {} },
      ],
    });
    (window as unknown as { claude: unknown }).claude = { use: async (n: string) => (n === 'sample' ? Object.assign(json, { json }) : null) };
  });
  await page.reload();
  const dlg = await openAsk(page, 'Why is Kestrel unhappy?');
  await expect(dlg).toContainText('Claude chose the parts.');
  await expect(dlg.getByTestId('page-headline')).toContainText('Kestrel');
  await expect(dlg.getByTestId('page-left-out')).toContainText('only the log may fill it');
  await expect(dlg.getByTestId('page-left-out')).toContainText('not about the client you asked for');
  await expect(dlg).not.toContainText('99.9');
  await expect(dlg.getByRole('region', { name: 'Shipments' })).toHaveCount(0);
  await shot(page, 'claude');
  expect(app.errors).toEqual([]);
});

test('the live workspace: nothing on record is said as that, never as practice data, and kept pages stay apart', async ({ app }) => {
  const { page } = app;
  await load(app);
  const first = await openAsk(page, 'What should I decide before lunch?');
  await first.getByRole('button', { name: 'Keep this page' }).click();
  await expect(first.getByRole('button', { name: 'Remove from your pages' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('group', { name: 'Workspace' }).getByRole('button', { name: 'Live' }).click();
  const dlg = await openAsk(page, 'how did we do last week');
  await expect(dlg.getByTestId('page-headline')).toContainText('Nothing was delivered');
  await expect(dlg).not.toContainText('practice data');
  await dlg.getByRole('button', { name: 'Keep this page' }).click();
  await page.keyboard.press('Escape');
  const list = (await openAsk(page)).getByRole('region', { name: 'Pages you kept' });
  await expect(list).toContainText('how did we do last week');
  await expect(list).not.toContainText('before lunch');
  expect(app.errors).toEqual([]);
});
