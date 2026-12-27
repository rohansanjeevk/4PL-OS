// The "g then a letter" shortcuts of the left bar (#1437): every app has its own letter, and the "?" sheet lists each one.
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';

const src = readFileSync(new URL('../../src/ui/Shell.tsx', import.meta.url), 'utf8');
const apps = [...src.matchAll(/label: "([^"]+)",\s*key: "([a-z])"/g)].map((m) => ({ label: m[1], key: m[2] }));
ok('the left bar’s apps were found', apps.length >= 18, String(apps.length));
for (const a of apps) {
  const same = apps.filter((b) => b.key === a.key);
  ok(`${a.label} has a letter of its own`, same.length === 1, same.map((b) => b.label).join(', '));
}
const sheet = src.slice(src.indexOf('const rows: [string, string][]'), src.indexOf('"This sheet"'));
for (const a of apps) ok(`the sheet lists g ${a.key} for ${a.label}`, new RegExp(`\\bg ${a.key}\\b`).test(sheet));
done();
