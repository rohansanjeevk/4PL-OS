// Security pack (#487): the data map covers every event type, store collection, database table and storage bucket
// the code and the migrations know; docs/security/pack.md is the generator's current output; and neither the pack nor
// the long-form evidence in docs/security claims a certification, audit or penetration test that has not happened.
import { ok, done } from './_ok';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { BUCKETS, CERT_PLAN, CONTROLS, EVENT_FAMILY, EVENT_TYPES, FAMILIES, STORE_COLLECTIONS, TABLES, certificationClaims, eventRows, packMarkdown } from '../../src/kernel/securitypack';
import { ADMIN_ONLY, ADMIN_ONLY_AWAITING_DB } from '../../src/kernel/roles';
import { PORTAL_EVENT_TYPES } from '../../src/kernel/portal';

const root = path.resolve(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');
const walk = (dir: string): string[] =>
  readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(`${dir}/${d.name}`) : /\.tsx?$/.test(d.name) ? [`${dir}/${d.name}`] : []));

// ---------- every event type in the KernelEvent union ----------
// The Record type of EVENT_FAMILY already refuses an unmapped type at type-check time; this reads the same union from
// the source: the inline members of KernelEvent in types.ts and the `type: '…'` literals of each module it imports.
function unionTypes(): string[] {
  const t = read('src/kernel/types.ts');
  const u = t.slice(t.indexOf('export type KernelEvent'), t.indexOf('export type DisruptionKind'));
  const out = new Set([...u.matchAll(/type: ['"]([A-Z][A-Z0-9_]+)['"]/g)].map((m) => m[1]));
  for (const m of u.matchAll(/import\('\.\/([a-z0-9]+)'\)/g)) for (const x of read(`src/kernel/${m[1]}.ts`).matchAll(/type: ['"]([A-Z][A-Z0-9_]+)['"]/g)) out.add(x[1]);
  return [...out];
}
const inUnion = unionTypes();
const mapped = new Set<string>(EVENT_TYPES);
ok('the source scan finds the event union (more than 200 types)', inUnion.length > 200, String(inUnion.length));
const missing = inUnion.filter((t) => !mapped.has(t));
ok('every event type in the log is in the data map', !missing.length, missing.join(', '));
const stale = EVENT_TYPES.filter((t) => !inUnion.includes(t));
ok('the data map names no event type that no longer exists', !stale.length, stale.join(', '));
ok(
  'every mapped event type has a family',
  EVENT_TYPES.every((t) => !!FAMILIES[EVENT_FAMILY[t]]),
);
ok(
  'every family holds at least one event type',
  Object.keys(FAMILIES).every((f) => EVENT_TYPES.some((t) => EVENT_FAMILY[t] === f)),
);

// ---------- roles and the client portal come from the kernel ----------
const rows = eventRows();
const admin = [...ADMIN_ONLY, ...ADMIN_ONLY_AWAITING_DB].filter((t) => mapped.has(t));
ok(
  'every admin-only type is shown with the admin as writer',
  admin.every((t) => rows.find((r) => r.type === t)?.writer === 'admin'),
);
ok(
  'every other type is shown with the contributor as writer',
  rows.filter((r) => !admin.includes(r.type)).every((r) => r.writer === 'contributor'),
);
ok(
  'the portal column is exactly the client-safe allowlist',
  rows
    .filter((r) => r.portal)
    .map((r) => r.type)
    .sort()
    .join() === [...PORTAL_EVENT_TYPES].sort().join(),
);
// a quote's price and a gainshare statement are what the client is charged, sent as a client copy; never cost or margin
const CLIENT_PRICED = /^(QUOTE_|GAINSHARE_STATEMENT_SHARED$)/;
ok('the portal reads no commercial type except a client’s own quotes and gainshare statements', rows.filter((r) => r.portal).every((r) => !FAMILIES[r.family].commercial || CLIENT_PRICED.test(r.type)));
ok('AI off for a client is admin only, awaiting its database rule', ADMIN_ONLY_AWAITING_DB.has('CLIENT_AI_SET') && rows.find((r) => r.type === 'CLIENT_AI_SET')?.writer === 'admin');

// ---------- store collections used in the code ----------
const src = walk('src').map(read).join('\n');
const used = new Set([...src.matchAll(/put\(\s*[`'"]([a-z_]+)\//g), ...src.matchAll(/subscribe\(\s*['"]([a-z_]+)['"]/g)].map((m) => m[1]));
const unmappedCols = [...used].filter((c) => !STORE_COLLECTIONS[c]);
ok('every store collection the code writes or reads is in the data map', used.size >= 4 && !unmappedCols.length, `${[...used].join(', ')} | missing: ${unmappedCols.join(', ')}`);

// ---------- tables and buckets the migrations create ----------
const sql = readdirSync(path.join(root, 'supabase/migrations'))
  .filter((f) => f.endsWith('.sql'))
  .map((f) => read(`supabase/migrations/${f}`))
  .join('\n');
const tables = new Set([...sql.matchAll(/create table (?:if not exists )?([a-z_]+\.[a-z_]+)/gi)].map((m) => m[1].toLowerCase()));
const unmappedTables = [...tables].filter((t) => !TABLES[t]);
ok('every table a migration creates is in the data map', tables.size > 20 && !unmappedTables.length, unmappedTables.join(', '));
const goneTables = Object.keys(TABLES).filter((t) => !tables.has(t));
ok('the data map names no table that no migration creates', !goneTables.length, goneTables.join(', '));
const buckets = new Set([...sql.matchAll(/insert into storage\.buckets[^;]*?values\s*\(\s*'([a-z_-]+)'/gi)].map((m) => m[1]));
ok('every storage bucket is in the data map', buckets.size >= 2 && [...buckets].every((b) => !!BUCKETS[b]), [...buckets].join(', '));

// ---------- the generated document ----------
const md = packMarkdown();
const head = '<!-- Generated by scripts/gen-security-pack.ts from src/kernel/securitypack.ts. Do not edit by hand. -->\n\n';
ok('docs/security/pack.md is current (run npx tsx scripts/gen-security-pack.ts)', read('docs/security/pack.md') === head + md);
ok(
  'the pack lists every event type',
  EVENT_TYPES.every((t) => md.includes(`\`${t}\``)),
);
ok(
  'the pack lists every table and bucket',
  [...Object.keys(TABLES), ...Object.keys(BUCKETS)].every((t) => md.includes(`\`${t}\``)),
);
for (const sec of [
  'Data map',
  'Sub-processors',
  'Data retention',
  'AI processing and data residency',
  'Access control',
  'Encryption',
  'Backups and restore',
  'Incident response',
  'DPDP Act terms (draft for a lawyer’s review)',
  'Certification plan and control mapping',
])
  ok(`the pack has the section "${sec}"`, md.includes(`. ${sec}\n`));
ok('the DPDP terms say they are a draft for a lawyer', /Draft\. Not legal advice\. Not reviewed by a lawyer\. Not signed\./.test(md));
ok('a stamp appears when asked for', packMarkdown({ stamp: ['Exported 1 Jan'] }).includes('- Exported 1 Jan'));

// ---------- no claim of a certification, audit or test ----------
ok('the claim finder catches a certification claim', certificationClaims('We are SOC 2 Type II certified.').length === 1 && certificationClaims('4PL OS is ISO 27001 certified').length === 1);
ok('the claim finder catches a penetration test claim', certificationClaims('A penetration test was completed in 2026.').length === 1 && certificationClaims('We hold ISO 27001.').length === 1);
ok('the claim finder lets a question through', certificationClaims('Do you hold SOC 2, ISO 27001 or similar certification? No.').length === 0);
ok('the claim finder lets a plan through', certificationClaims('SOC 2 Type I readiness, then the Type I report: not started').length === 0);
ok('the pack claims no certification, audit or penetration test', certificationClaims(md).length === 0, certificationClaims(md).join(' / '));
ok('the pack says no certification is held', md.includes('No certification is held, and no audit or penetration test has taken place.'));
const docs = (dir: string): string[] =>
  readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? docs(`${dir}/${d.name}`) : d.name.endsWith('.md') ? [`${dir}/${d.name}`] : []));
const claims = docs('docs/security').flatMap((f) => certificationClaims(read(f)).map((l) => `${f}: ${l.slice(0, 80)}`));
ok('no document in docs/security claims a certification, audit or penetration test', !claims.length, claims.join(' / '));
ok(
  'no certification step is marked done',
  CERT_PLAN.every((c) => c.status !== ('done' as string)),
);
ok(
  'the certification steps that are planned name their issue',
  ['#108', '#488', '#392'].every((n) => CERT_PLAN.some((c) => c.status === 'planned' && c.needs.includes(n))),
);
ok(
  'every control that is planned or a gap says what is missing',
  CONTROLS.filter((c) => c.status !== 'in place').every((c) => !!c.gap),
);
ok(
  'every control maps to SOC 2 and ISO 27001',
  CONTROLS.every((c) => c.soc2.length > 0 && c.iso.length > 0),
);
ok('control ids are unique', new Set(CONTROLS.map((c) => c.id)).size === CONTROLS.length);

done();
