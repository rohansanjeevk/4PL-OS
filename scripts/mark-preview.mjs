// Marks a built page as a preview deployment: writes window.__DEPLOY into its <head>, which the shell
// shows as a banner. Run after `pnpm build`, never on the artifact bundle.
//   node scripts/mark-preview.mjs dist/index.html "pull request #12" abc1234
import { readFileSync, writeFileSync } from 'node:fs';

const [file, label, commit = ''] = process.argv.slice(2);
if (!file || !label) {
  console.error('usage: node scripts/mark-preview.mjs <index.html> <label> [commit]');
  process.exit(1);
}
const html = readFileSync(file, 'utf8');
if (html.includes('<script>window.__DEPLOY=')) {
  console.error(`${file} is already marked`);
  process.exit(1);
}
const data = JSON.stringify({ label, commit: commit.slice(0, 7) }).replace(/</g, '\\u003c');
const tag = `<script>window.__DEPLOY=${data}</script>`;
// Before the app's own scripts: at the end of <head>, else straight after the doctype or <html> tag.
const at = html.includes('</head>') ? html.indexOf('</head>') : (/^\s*(<!doctype[^>]*>)?\s*(<html[^>]*>)?/i.exec(html)?.[0].length ?? 0);
writeFileSync(file, html.slice(0, at) + tag + html.slice(at));
console.log(`${file} marked as a preview of ${label}${commit ? ` at ${commit.slice(0, 7)}` : ''}`);
