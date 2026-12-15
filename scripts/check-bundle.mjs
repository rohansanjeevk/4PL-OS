// Checks that bundle.html is one self-contained file, as the Claude artifact needs:
// no script or stylesheet loaded from a file next to it, no dynamic import() chunk, and no outside
// address other than the few listed below. Run after `pnpm build:artifact`.
//   node scripts/check-bundle.mjs [path/to/bundle.html]
import { readFileSync, existsSync } from 'node:fs';

import { ALLOWED_HOSTS } from './bundle-hosts.mjs';

const file = process.argv[2] ?? 'bundle.html';
if (!existsSync(file)) {
  console.error(`${file} not found: run pnpm build:artifact first`);
  process.exit(1);
}
const html = readFileSync(file, 'utf8');
const problems = [];

for (const m of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/gi)) {
  if (!m[1].startsWith('data:')) problems.push(`script loaded from ${m[1]}`);
}
for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
  const href = /\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(m[0])?.[1];
  if (href && !href.startsWith('data:') && !href.startsWith('#')) problems.push(`link to ${href}`);
}
for (const m of html.matchAll(/\bimport\(\s*["'`]([^"'`]+)["'`]\s*\)/g)) {
  problems.push(`dynamic import of ${m[1]}`);
}
for (const m of html.matchAll(/["'`(]((?:\.{0,2}\/)?[\w.-]+\.[0-9a-f]{8}\.(?:js|css|mjs))["'`)]/g)) {
  problems.push(`reference to a build chunk ${m[1]}`);
}
// Addresses that only appear as text (XML namespaces, React error links) are not requests;
// flag only those used as a script or stylesheet source in code.
for (const m of html.matchAll(/\.(?:src|href)\s*=\s*["'`]https?:\/\/([a-z0-9.-]+)/gi)) {
  if (!ALLOWED_HOSTS.includes(m[1].toLowerCase())) problems.push(`code loads from ${m[1]}`);
}

const kb = Math.round(html.length / 1024);
if (problems.length) {
  console.error(`${file} (${kb} KB) is not self-contained:`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`${file} (${kb} KB) is one self-contained file; outside hosts allowed: ${ALLOWED_HOSTS.join(', ')}`);
