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
done();
