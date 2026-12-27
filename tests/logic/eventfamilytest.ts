// The FamilyId leaf type: every family named in eventfamily.ts is described in the security pack and
// holds at least one event type in some module's family map, and the leaf stays import-free so kernel
// modules can name it safely. Source scan only, like securitypacktest's union scan.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ok, done } from './_ok';
import type { FamilyId } from '../../src/kernel/eventfamily';

const root = path.resolve(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');
const src = read('src/kernel/eventfamily.ts');
const ids = [...src.slice(src.indexOf('export type FamilyId')).matchAll(/\|\s*'([a-z]+)'/g)].map((m) => m[1]) as FamilyId[];

const pack = read('src/kernel/securitypack.ts');
const familiesBlock = pack.slice(pack.indexOf('export const FAMILIES'), pack.indexOf('/** Every event type'));
const described = [...familiesBlock.matchAll(/^  ([a-z]+): \{ label:/gm)].map((m) => m[1]);

const walk = (dir: string): string[] =>
  readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(`${dir}/${d.name}`) : /\.tsx?$/.test(d.name) ? [`${dir}/${d.name}`] : []);
const mapped = new Set<string>();
for (const f of walk('src/kernel')) {
  if (f.endsWith('securitypack.ts')) continue;
  for (const m of read(f).matchAll(/\b[A-Z][A-Z0-9_]+:\s*'([a-z]+)'/g)) mapped.add(m[1]);
}

ok('the source scan finds the family union', ids.length >= 10, ids.join(','));
ok('no family is named twice', new Set(ids).size === ids.length);
ok('the pack describes exactly the named families', [...ids].sort().join(',') === [...described].sort().join(','));
ok('every named family holds at least one mapped event type', ids.every((id) => mapped.has(id)),
  ids.filter((id) => !mapped.has(id)).join(','));
ok('the leaf module imports nothing', !/^\s*import\s/m.test(src));

done();
