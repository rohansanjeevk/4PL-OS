// Looks (#1506): each look sets the tokens of src/index.css again, so each has to pass what Current passes. Text reads at
// 4.5:1 on every surface, a status reads on its own tint, a chart's two colours stay apart with colour-blind vision, and
// nothing of a look reaches print.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { ok, done } from './_ok';

const dir = resolve('src/ui/looks');
const base = readFileSync(resolve('src/index.css'), 'utf8');
const names = readdirSync(dir).filter((f) => f.endsWith('.css'));
ok('there are looks to check', names.length >= 3, names.join(', '));

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
const lum = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(rgb(a)), lum(rgb(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// Machado, Oliveira and Fernandes 2009, severity 1, on linear light
const BLIND: Record<string, number[][]> = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const lab = (c: number[]) => {
  const [r, g, b] = c.map((v) => Math.min(1, Math.max(0, v)));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const [x, y, z] = [(0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, lum([r, g, b]), (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883].map(f);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const apart = (a: string, b: string, m: number[][]) => {
  const see = (hex: string) => lab(m.map((row) => row.reduce((t, k, i) => t + k * rgb(hex)[i], 0)));
  const [p, q] = [see(a), see(b)];
  return Math.hypot(...p.map((v, i) => v - q[i]));
};

for (const file of names) {
  const css = readFileSync(resolve(dir, file), 'utf8');
  const look = file.replace('.css', '');
  const pair = (name: string) => /light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)/i.exec(new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1] ?? '')?.slice(1) ?? [];
  for (const [, name] of base.matchAll(/^ {2}--([\w-]+): light-dark\(#/gm)) ok(`${look} sets --${name}`, pair(name).length === 2);
  ['light', 'dark'].forEach((scheme, i) => {
    const at = (text: string, on: string, least: number) => {
      const c = pair(text)[i] && pair(on)[i] ? contrast(pair(text)[i], pair(on)[i]) : 0;
      ok(`${look}, ${scheme}: ${text} on ${on}`, c >= least, `${c.toFixed(2)}:1`);
    };
    for (const text of ['ink', 'muted', 'faint', 'red', 'amber', 'ok', 'ai']) for (const on of ['bg', 'panel', 'raise']) at(text, on, 4.5);
    for (const text of ['ink', 'muted']) for (const on of ['sel', 'hover']) at(text, on, 4.5);
    for (const text of ['red', 'amber', 'ok', 'ai']) for (const on of ['sel', 'hover']) at(text, on, 4.5);
    for (const on of ['bg', 'panel', 'raise']) {
      const [a, b] = [pair('amber')[i], pair(on)[i]];
      const tint = '#' + [1, 3, 5].map((n) => Math.round(parseInt(a.slice(n, n + 2), 16) * 0.15 + parseInt(b.slice(n, n + 2), 16) * 0.85).toString(16).padStart(2, '0')).join('');
      ok(`${look}, ${scheme}: amber on its own 15% tint over ${on}`, contrast(a, tint) >= 4.5, `${contrast(a, tint).toFixed(2)}:1`);
    }
    for (const tone of ['red', 'amber', 'ok', 'ai']) at(tone, `${tone}bg`, 4.5);
    for (const mark of ['s1', 's2']) at(mark, 'bg', 3);
    for (const [kind, m] of Object.entries(BLIND)) {
      const d = apart(pair('s1')[i], pair('s2')[i], m);
      ok(`${look}, ${scheme}: the two chart colours stay apart with ${kind}`, d >= 20, d.toFixed(0));
    }
    // red, amber and green stay red, amber and green
    const hue = (name: string) => {
      const [, a, b] = lab(rgb(pair(name)[i]));
      return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
    };
    const near = (h: number, want: number, by: number) => Math.abs(((h - want + 540) % 360) - 180) <= by;
    ok(`${look}, ${scheme}: red is red`, near(hue('red'), 25, 30), hue('red').toFixed(0));
    ok(`${look}, ${scheme}: amber is amber`, near(hue('amber'), 72, 18), hue('amber').toFixed(0));
    ok(`${look}, ${scheme}: ok is green`, near(hue('ok'), 155, 22), hue('ok').toFixed(0));
  });
  // print and PDF always use Current: every rule but the typefaces sits inside @media screen
  const outside = css.slice(0, css.indexOf('@media screen')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/@font-face \{[^}]*\}/g, '').trim();
  ok(`${look} is for the screen only`, outside === '' && css.trimEnd().endsWith('}') && css.split('@media screen').length === 2, outside.slice(0, 80));
}
done();
