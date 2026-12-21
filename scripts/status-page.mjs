#!/usr/bin/env node
// Build the status page (issue #488): node scripts/status-page.mjs <checks-dir> <incidents.json> <out-dir>
// checks-dir holds the monthly checks/*.jsonl files from the status-data branch; incidents.json is
// `gh issue list --label incident --state all --json number,createdAt,closedAt,author,body,comments`.
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseChecks, render, monthly } from './status-lib.mjs';

const [dir, incFile, out] = process.argv.slice(2);
if (!dir || !out) {
  console.error('Usage: node scripts/status-page.mjs <checks-dir> <incidents.json> <out-dir>');
  process.exit(2);
}
const text = existsSync(dir) ? readdirSync(dir).filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort().map((f) => readFileSync(join(dir, f), 'utf8')).join('\n') : '';
const rows = parseChecks(text);
const issues = incFile && existsSync(incFile) ? JSON.parse(readFileSync(incFile, 'utf8')) : [];
const now = Date.now();
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.html'), render({ rows, issues, now }));
writeFileSync(join(out, 'availability.json'), JSON.stringify({ madeAt: new Date(now).toISOString(), months: monthly(rows) }, null, 2));
console.log(`${rows.length} checks, ${issues.length} incident issues → ${out}/index.html`);
