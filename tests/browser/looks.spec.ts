// Looks (#1506): the switch works on real screens. Every look is put on through the menu, on six screens at both widths,
// and nothing runs off the page; what was typed stays; the choice is kept; a look's files load only when it is chosen,
// from the app's own folder.
import { test, expect, loadDemo } from './fixtures';

const LOOKS = [['The Waterline', 'waterline'], ['Engraved Ledger', 'engraved'], ['Long Shadow', 'shadow'], ['The Mix', 'mix'], ['Current', null]] as const;
const SCREENS = ['tower', 'shipments', 'audit', 'analytics', 'exceptions', 'orders'];

for (const [size, width, height] of [['computer', 1440, 900], ['phone', 390, 844]] as const)
  test(`every look fits six screens on a ${size}`, async ({ app }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await page.setViewportSize({ width, height });
    await loadDemo(app);
    for (const [name, id] of LOOKS) {
      await page.locator('header').getByRole('button', { name: 'Look', exact: true }).click();
      const menu = page.getByRole('menu', { name: 'Look' });
      await menu.getByRole('menuitemradio', { name, exact: true }).click();
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.look ?? null)).toBe(id);
      const box = (await menu.boundingBox())!;
      expect(box.x >= 0 && box.x + box.width <= width, `the menu is on screen in ${name}`).toBe(true);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      for (const route of SCREENS) {
        await page.evaluate((r) => { location.hash = r; }, route);
        await expect(page.locator(`main[data-route="${route}"][aria-busy="false"]`)).toBeVisible();
        await expect(page.locator('main').getByText('Loading…')).toHaveCount(0);
        const wrong = await page.evaluate(() => {
          const out: string[] = [];
          if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`the page is ${document.documentElement.scrollWidth - innerWidth} px too wide`);
          for (const e of document.querySelectorAll<HTMLElement>('main h1, main .stat-row > *, header button, nav button')) {
            if (e.checkVisibility() && !e.closest('.truncate') && e.scrollWidth > e.clientWidth + 4 && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline') out.push(`"${e.innerText.slice(0, 40)}" is ${e.scrollWidth - e.clientWidth} px too wide`);
          }
          return out;
        });
        expect.soft(wrong, `${name}, ${route}`).toEqual([]);
      }
    }
    expect(app.errors).toEqual([]);
  });

test('a look loads only when it is chosen, keeps what was typed and is there on the next visit', async ({ app, site }) => {
  const { page } = app;
  const loaded: string[] = [];
  page.on('request', (r) => loaded.push(r.url()));
  const looks = () => loaded.filter((u) => /\/(anek|alegreya|rozha|archivo|waterline|engraved|shadow|mix|look)[.-][^/]*\.(woff2|css|js)/.test(u));
  await app.open('shipments');
  await page.waitForLoadState('networkidle');
  expect(looks(), 'nothing of a look for somebody on Current').toEqual([]);

  const field = page.locator('main input').first();
  await field.fill('4PL-26');
  await page.locator('header').getByRole('button', { name: 'Look', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Long Shadow', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-look', 'shadow');
  await page.getByRole('menuitemradio', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(field).toHaveValue('4PL-26');
  expect(looks().some((u) => u.includes('archivo')), 'its typeface came').toBe(true);
  expect(looks().every((u) => u.startsWith(site.url)), 'from the app itself').toBe(true);
  expect(looks().some((u) => /anek|rozha|alegreya/.test(u)), 'and no other look came with it').toBe(false);

  // the next visit starts in it: the first time the app is on the page, the look is already there
  await page.addInitScript(() => {
    new MutationObserver((_, o) => {
      if (!document.querySelector('nav[aria-label="Apps"]')) return;
      (window as unknown as { __first: string }).__first = `${document.documentElement.dataset.look} ${document.documentElement.dataset.theme} ${document.fonts.check("13px 'Look Archivo'")}`;
      o.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await expect(page.locator('main')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __first: string }).__first)).toBe('shadow dark true');

  // print and PDF always use Current
  await page.emulateMedia({ media: 'print' });
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('IBM Plex Sans');
  await page.emulateMedia({ media: null });
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Look Archivo');

  // from search
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('dialog').getByRole('textbox').or(page.getByRole('dialog').getByRole('combobox')).first().fill('look: current');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).not.toHaveAttribute('data-look', /.+/);
  expect(app.errors).toEqual([]);
});

for (const [what, file] of [['the look module', /\/look\.[^/]*\.js/], ['its stylesheet', /\/shadow\.[^/]*\.css/]] as const)
  for (const how of ['never arrives', 'fails'] as const)
    test(`a saved look never leaves a blank page: ${what} ${how}`, async ({ app }) => {
      const { page } = app;
      await page.addInitScript(() => localStorage.setItem('fourpl.look', 'shadow'));
      let asked = 0;
      await page.route(file, (route) => {
        asked++;
        return how === 'fails' ? route.abort() : undefined; // left open: no answer, ever
      });
      await app.open('shipments');
      await expect(page.locator('nav[aria-label="Apps"]')).toBeVisible({ timeout: 10_000 });
      expect(asked, 'the file was asked for').toBeGreaterThan(0);
      await expect(page.locator('html')).not.toHaveAttribute('data-look', /.+/);
    });
