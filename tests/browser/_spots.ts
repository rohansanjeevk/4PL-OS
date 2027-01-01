// Marks read from the pixels of a drawn map (#1537, #1556).
import type { Locator, Page } from '@playwright/test';

/** The solid spots of one colour in a picture: how wide each is near its top and near its foot. A triangle is far wider below. */
export async function spots(page: Page, l: Locator, colour: string, size: [number, number] = [5, 18], near = 26) {
  const png = (await l.screenshot()).toString('base64');
  return page.evaluate(
    async ([b64, css, least, most, near]) => {
      const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' }));
      const g = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
      g.drawImage(img, 0, 0);
      const { data, width, height } = g.getImageData(0, 0, img.width, img.height);
      const [r0, g0, b0] = css.match(/\d+/g)!.map(Number);
      // asked of every pixel of a big picture, so nothing is made for each (#879)
      const is = (i: number) => Math.abs(data[i * 4] - r0) <= near && Math.abs(data[i * 4 + 1] - g0) <= near && Math.abs(data[i * 4 + 2] - b0) <= near;
      const seen = new Uint8Array(width * height);
      const out: { x: number; y: number; w: number; h: number; top: number; foot: number }[] = [];
      for (let s = 0; s < seen.length; s++) {
        if (seen[s] || !is(s)) continue;
        const rows = new Map<number, [number, number]>();
        const todo = [s];
        seen[s] = 1;
        while (todo.length) {
          const i = todo.pop()!;
          const [x, y] = [i % width, Math.floor(i / width)];
          const r = rows.get(y);
          rows.set(y, r ? [Math.min(r[0], x), Math.max(r[1], x)] : [x, x]);
          for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) if (j >= 0 && j < seen.length && !seen[j] && is(j)) ((seen[j] = 1), todo.push(j));
        }
        const ys = [...rows.keys()].sort((a, b) => a - b);
        const wide = (y: number) => rows.get(y)![1] - rows.get(y)![0] + 1;
        const h = ys.length;
        const w = Math.max(...ys.map(wide));
        // one mark, not a trail or several run together
        if (h < least || h > most - 2 || w < least || w > most) continue;
        out.push({ x: Math.min(...ys.map((y) => rows.get(y)![0])), y: ys[0], w, h, top: wide(ys[1]), foot: wide(ys[h - 2]) });
      }
      return out;
    },
    [png, colour, ...size, near] as const,
  );
}
export const triangles = (s: { top: number; foot: number }[]) => s.filter((q) => q.foot >= q.top + 4).length;
/** Most of them are not: a circle half under another mark can be left with a narrow top. */
export const mostlyRound = (s: { top: number; foot: number }[]) => s.length > 0 && triangles(s) <= s.length / 4;
