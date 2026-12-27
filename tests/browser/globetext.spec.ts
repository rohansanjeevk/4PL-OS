// Globe text is readable in both themes (#451). The globe is always dark, so its headline, figures, panels and
// place labels must resolve light text in the light theme too. The standalone (Vite) build lowers light-dark()
// to variables resolved once at the root, which made the globe's own dark scheme a no-op there; the third case
// reproduces that by pinning the light values on the root.
import { test, expect, type Page } from '@playwright/test';
import { prepare, serve, ARTIFACT_DIR, WITH_3D } from './fixtures';

test.use(WITH_3D);

let site: Awaited<ReturnType<typeof serve>>;
test.beforeAll(async () => {
  site = await serve(ARTIFACT_DIR);
});
test.afterAll(async () => {
  await site?.close();
});

/** The light-theme token values, as the standalone build leaves them on the root in a light theme. */
const LIGHT_AT_ROOT = ':root{--ink:#17191c;--muted:#60646b;--faint:#8d9198;--panel:#fbfaf6;--line:#dedbd3;--line2:#ebe8e1;--ai:#2752b8;--amber:#a8660a;--red:#bf2f1c}';

interface Probe {
  text: string;
  shown: boolean;
  covered: string | null;
  ratio: number;
}

/** For each element: shown, the topmost element at its centre (with pointer events let through on its own chain), and the contrast of its text colour against the composited background behind it. */
async function probe(page: Page, selector: string): Promise<Probe[]> {
  return page.evaluate((sel) => {
    const parse = (c: string) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return [0, 0, 0, 0];
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    };
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const backdrop = (el: Element) => {
      const layers: number[][] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] >= 1) break;
      }
      let out = [255, 255, 255];
      for (const [r, g, b, a] of layers.reverse()) out = [r * a + out[0] * (1 - a), g * a + out[1] * (1 - a), b * a + out[2] * (1 - a)];
      return out;
    };
    return [...document.querySelectorAll(sel)].map((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const shown = r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.5;
      const chain: [HTMLElement, string][] = [];
      for (let e = el as HTMLElement | null; e && e !== document.body; e = e.parentElement) chain.push([e, e.style.pointerEvents]), (e.style.pointerEvents = 'auto');
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      for (const [e, v] of chain) e.style.pointerEvents = v;
      const covered = top && (top === el || el.contains(top)) ? null : (top?.outerHTML.slice(0, 120) ?? 'nothing');
      const fg = parse(cs.color);
      const bg = backdrop(el);
      const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
      return { text: (el.textContent ?? '').trim().slice(0, 60), shown, covered, ratio: (a + 0.05) / (b + 0.05) };
    });
  }, selector);
}

for (const scheme of ['light', 'dark', 'standalone light'] as const) {
  test(`globe text is readable: ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme === 'dark' ? 'dark' : 'light' });
    const app = await prepare(page, site.url + 'index.html');
    if (scheme === 'standalone light') await page.addInitScript(`document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(LIGHT_AT_ROOT)}; document.head.append(s); });`);
    await app.open('globe');
    const globe = page.getByTestId('globe');
    await expect(globe.locator('h1')).toBeVisible();
    await expect(page.getByText('Disruption radar')).toBeVisible();
    // the headline, its figures and their captions, the status line and the panels' own text
    const fixed = await probe(page, '[data-testid="globe"] h1, [data-testid="globe"] h1 ~ div div, [data-testid="globe"] h1 ~ div div div, [data-testid="globe"] aside span, [aria-label="Lane colours"] span');
    expect(fixed.length).toBeGreaterThan(5);
    for (const p of fixed) {
      expect.soft(p.shown, `shown: ${p.text}`).toBe(true);
      expect.soft(p.covered, `not covered: ${p.text}`).toBeNull();
      expect.soft(p.ratio, `contrast of "${p.text}"`).toBeGreaterThanOrEqual(4.5);
    }
    // place labels: those the scene shows, outside the panels, contrast with the dark globe
    await expect.poll(async () => (await probe(page, '[data-testid="globe-label"]')).filter((p) => p.shown).length, { message: 'place labels shown' }).toBeGreaterThan(0);
    const places = (await probe(page, '[data-testid="globe-label"]')).filter((p) => p.shown && !p.covered);
    expect(places.length).toBeGreaterThan(0);
    for (const p of places) expect.soft(p.ratio, `contrast of place "${p.text}"`).toBeGreaterThanOrEqual(4.5);
    expect(app.errors).toEqual([]);
  });
}
