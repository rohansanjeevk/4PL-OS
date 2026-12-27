// Colour tokens (#807): src/index.css keeps whole colours in most tokens (--muted: light-dark(#…)) and bare HSL
// numbers in the shadcn ones (--border: 40 12% 85%). A Tailwind colour that wraps a whole colour in hsl() is invalid
// CSS, the browser drops it, and the text silently shows in full ink.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { ok, done } from './_ok';

const css = readFileSync(resolve('src/index.css'), 'utf8');
const token = (name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1].trim();
const bare = (v: string) => /^[\d.]+ [\d.]+% [\d.]+%$/.test(v);

const config = readFileSync(resolve('tailwind.config.js'), 'utf8');
const mod: { exports: { theme?: { extend: { colors: Record<string, string | Record<string, string>> } } } } = { exports: {} };
new Function('module', 'require', config)(mod, createRequire(resolve('tailwind.config.js')));
const colours = mod.exports.theme!.extend.colors;

for (const [name, v] of Object.entries(colours))
  for (const [shade, value] of typeof v === 'string' ? [['DEFAULT', v]] : Object.entries(v)) {
    const m = /^(hsl\()?var\(--([\w-]+)\)\)?$/.exec(value);
    ok(`${name} ${shade} reads one token`, !!m, value);
    const held = m && token(m[2]);
    if (!m || !held) continue; // the unused shadcn scaffolding names tokens the app does not define
    ok(`${name} ${shade} is wrapped in hsl() only when --${m[2]} holds bare HSL numbers`, !!m[1] === bare(held), `${value} with ${held}`);
  }
ok('secondary text reads --muted as it is', colours.muted === 'var(--muted)', String(colours.muted));

// An opacity on a token (`bg-ink/70`) has to produce a colour: a bare var() made Tailwind drop the class, so bars were blank
const ink = colours.ink as unknown as (o: { opacityValue?: string }) => string;
ok('a token with an opacity is mixed with transparent', ink({ opacityValue: '0.7' }) === 'color-mix(in srgb, var(--ink) 70%, transparent)', ink({ opacityValue: '0.7' }));
ok('a token without one stays as it is', ink({}) === 'var(--ink)' && ink({ opacityValue: 'var(--tw-bg-opacity)' }) === 'var(--ink)');

// Text reads on every surface, light and dark: 4.5:1 or better (#826)
const pair = (name: string) => /light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)/i.exec(token(name) ?? '')?.slice(1) ?? [];
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
for (const text of ['ink', 'muted', 'faint'])
  for (const surface of ['bg', 'panel', 'raise'])
    ['light', 'dark'].forEach((scheme, i) => {
      const [t, on] = [pair(text)[i], pair(surface)[i]];
      const c = t && on ? contrast(t, on) : 0;
      ok(`${text} on ${surface} reads in ${scheme}`, c >= 4.5, `${c.toFixed(2)}:1`);
    });
// A count or a severity in a filled badge is written in the page's own colour, which turns dark when the fill turns light:
// white was 3.0:1 on the dark theme's red and 2.5:1 on its blue (#1435)
for (const fill of ['red', 'ai', 'amber'])
  ['light', 'dark'].forEach((scheme, i) => {
    const c = contrast(pair('bg')[i], pair(fill)[i]);
    ok(`bg on ${fill}, a filled badge, reads in ${scheme}`, c >= 4.5, `${c.toFixed(2)}:1`);
  });
for (const file of ['src/ui/bits.tsx', 'src/ui/InboxBell.tsx']) ok(`${file} puts no fixed white on a token's fill`, !/bg-(red|ai|amber|ok)\b[^'"`]*\btext-white\b/.test(readFileSync(resolve(file), 'utf8')));
// Amber and green as words (#1436), on every surface they are written on: their own background, a picked or pointed-at row, and
// amber on its own 15% tint. Read from the stylesheet's tokens, so a look's stylesheet can be added to the list.
const mixed = (a: string, b: string, t: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * t + parseInt(b.slice(i, i + 2), 16) * (1 - t)).toString(16).padStart(2, '0')).join('');
for (const file of ['src/index.css', 'src/ui/looks/waterline.css', 'src/ui/looks/engraved.css', 'src/ui/looks/shadow.css']) {
  const sheet = readFileSync(resolve(file), 'utf8');
  // a token the sheet does not set is the app's own
  const of = (name: string) => (/light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)/i.exec(new RegExp(`--${name}:\\s*([^;]+);`).exec(sheet)?.[1] ?? '') ?? [, ...pair(name)]).slice(1) as string[];
  for (const [text, tint] of [['amber', 0.15], ['ok', 0]] as const)
    ['light', 'dark'].forEach((scheme, i) => {
      const t = of(text)[i];
      const on: [string, string][] = ['bg', 'panel', 'raise', 'sel', 'hover', `${text}bg`].map((x) => [x, of(x)[i]]);
      if (tint) for (const x of ['bg', 'panel', 'raise']) on.push([`its tint on ${x}`, mixed(t, of(x)[i], tint)]);
      const low = on.map(([x, v]) => [x, contrast(t, v)] as const).filter(([, c]) => c < 4.5);
      ok(`${file}: ${text} reads on every surface in ${scheme}`, on.length > 5 && !low.length, low.map(([x, c]) => `${x} ${c.toFixed(2)}:1`).join(', '));
    });
}
done();
