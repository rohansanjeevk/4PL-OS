// Layout (#807): on every screen, and on the tabs that were worst, nothing runs out of its box on a small laptop or a
// phone. It checks what a person would call broken and nothing finer: the page never scrolls sideways, the header's
// controls stay on screen and off each other, text stays inside its button, and long content can be scrolled to.
import type { Page } from '@playwright/test';
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);

const ROUTES = ['tower', 'home', 'mywork', 'globe', 'radar', 'twin', 'ops', 'shipments', 'exceptions', 'intake', 'network', 'data', 'orders', 'audit', 'clients', 'processes', 'analytics', 'evolution', 'academy'];
/** Tabs that overflowed or cut their content off before. */
const TABS: Record<string, string[]> = {
  orders: ['Stock by site', 'Compare landed cost'],
  audit: ['Accruals', 'Demurrage and detention'],
  analytics: ['Freight budget', 'Peers', 'Emissions', 'ML bench'],
  clients: ['Quarterly review'],
  evolution: ['Versions', 'Test data', 'Strategy'],
};

/** What is wrong with the screen as it stands, in words; empty when it fits. */
const problems = (page: Page) =>
  page.evaluate(() => {
    const PX = 4; // rounding and borders
    const out: string[] = [];
    const shown = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && e.checkVisibility();
    };
    const name = (e: Element) => (e.getAttribute('aria-label') || (e as HTMLElement).innerText || e.tagName).trim().slice(0, 40);
    if (document.documentElement.scrollWidth > innerWidth + PX) out.push(`the page is ${document.documentElement.scrollWidth - innerWidth} px too wide`);

    const controls = [...document.querySelectorAll('header button, header select')].filter(shown).filter((e) => !e.closest('[role=menu]'));
    const boxes = controls.map((e) => ({ e, r: e.getBoundingClientRect() }));
    boxes.forEach(({ e, r }, i) => {
      if (r.right > innerWidth + PX) out.push(`header: "${name(e)}" is off the screen`);
      for (const { e: f, r: q } of boxes.slice(i + 1)) {
        if (e.contains(f) || f.contains(e)) continue;
        if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > PX && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > PX) out.push(`header: "${name(e)}" covers "${name(f)}"`);
      }
    });

    for (const b of document.querySelectorAll('header button, main button')) {
      if (!shown(b) || b.closest('svg, .maplibregl-map')) continue;
      const box = b.getBoundingClientRect();
      const walk = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const n = walk.currentNode;
        const el = n.parentElement!;
        if (!n.textContent!.trim() || !shown(el) || el.closest('.sr-only, .truncate')) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const t = range.getBoundingClientRect();
        if (t.right > box.right + PX || t.left < box.left - PX) out.push(`"${name(b)}": its text runs out of the button`);
      }
    }

    // the screen itself never grows past the window: whatever is longer scrolls inside it
    const main = document.querySelector('main')!;
    if (main.getBoundingClientRect().bottom > innerHeight + PX) out.push('the screen runs past the bottom of the window');
    if (main.scrollHeight > main.clientHeight + 24 && !['auto', 'scroll'].includes(getComputedStyle(main).overflowY)) out.push(`${main.scrollHeight - main.clientHeight} px at the bottom cannot be reached`);
    return [...new Set(out)];
  });

for (const [width, height] of [
  [1024, 768],
  [390, 844],
] as const) {
  test(`every screen fits at ${width} px`, async ({ app }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await loadDemo(app);
    await page.setViewportSize({ width, height });
    const main = page.locator('main');
    const found: Record<string, string[]> = {};
    const check = async (where: string) => {
      // a screen's file loads on demand and charts measure themselves, so a problem counts only if it stays
      let p: string[] = [];
      for (let i = 0; i < 8; i++) {
        await page.waitForTimeout(250);
        p = await problems(page);
        if (i > 0 && !p.length) return;
      }
      found[where] = p;
    };
    for (const r of ROUTES) {
      await page.evaluate((h) => (location.hash = h), r);
      await expect(main, `#${r} shows something`).not.toBeEmpty();
      await check(r);
      for (const t of TABS[r] ?? []) {
        const pick = main.getByLabel('Tab', { exact: true });
        const button = main.getByRole('button', { name: new RegExp(`^${t}`) }).or(main.getByRole('tab', { name: new RegExp(`^${t}`) })).first();
        // on a phone the tabs are one list; wider, they are buttons
        await expect(pick.or(button).filter({ visible: true }).first()).toBeVisible();
        if (await pick.isVisible()) await pick.selectOption({ label: (await pick.locator('option').allInnerTexts()).find((x) => x.startsWith(t))! });
        else await button.click();
        await check(`${r}, ${t}`);
      }
    }
    // with invoices in the list, the one that is open can be read and decided to its last button
    await page.evaluate(() => (location.hash = 'audit'));
    const list = main.getByLabel('Tab', { exact: true });
    if (await list.isVisible()) await list.selectOption({ index: 0 });
    else await main.getByRole('button', { name: /^Invoices/ }).click();
    await main.getByRole('button', { name: 'Simulate carrier invoices' }).click();
    await main.getByRole('listitem').getByRole('button').filter({ hasText: 'over contract' }).first().click({ timeout: 30_000 });
    const decide = main.getByRole('button', { name: 'Approve in full anyway' });
    await decide.scrollIntoViewIfNeeded({ timeout: 15_000 });
    await expect(decide).toBeInViewport({ ratio: 1 });
    await check('audit, an invoice');
    // and a file waiting in the inbox
    await page.evaluate(() => (location.hash = 'intake'));
    if (await list.isVisible()) await list.selectOption('file');
    else await main.getByRole('button', { name: 'Import a file' }).click();
    await main.getByRole('button', { name: 'Ocean (DCSA)' }).click();
    await main.getByRole('button', { name: /^Send \d+ rows to the inbox/ }).click();
    if (await list.isVisible()) await list.selectOption('inbox');
    else await main.getByRole('button', { name: /^Inbox/ }).click();
    const post = main.getByRole('button', { name: /^Post \d+ events?/ });
    await post.scrollIntoViewIfNeeded({ timeout: 15_000 });
    await expect(post).toBeInViewport({ ratio: 1 });
    await check('intake, a file to post');
    // the path menu opens inside the window
    await page.getByRole('button', { name: 'Choose a path' }).click();
    const menu = (await page.getByRole('menu', { name: 'Paths' }).boundingBox())!;
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(menu.x + menu.width).toBeLessThanOrEqual(width);
    expect(found).toEqual({});
  });
}
