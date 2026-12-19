// Marks a built page as a preview deployment: sets window.__DEPLOY, which the shell shows as a banner. The value
// goes in deploy-marker.js beside the page, loaded by a <script src> in its <head>, so the page keeps no inline
// script and the Content-Security-Policy can refuse them (#487). Run after `pnpm build`, never on the artifact bundle.
//   node scripts/mark-preview.mjs dist/index.html "pull request #12" abc1234
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [file, label, commit = ''] = process.argv.slice(2);
if (!file || !label) {
  console.error('usage: node scripts/mark-preview.mjs <index.html> <label> [commit]');
  process.exit(1);
}
const html = readFileSync(file, 'utf8');
if (html.includes('deploy-marker.js')) {
  console.error(`${file} is already marked`);
  process.exit(1);
}
const data = JSON.stringify({ label, commit: commit.slice(0, 7) }).replace(/</g, '\\u003c');
writeFileSync(join(dirname(file), 'deploy-marker.js'), `window.__DEPLOY=${data};\n`);
const tag = '<script src="deploy-marker.js"></script>';
// Before the app's own scripts: at the end of <head>, else straight after the doctype or <html> tag.
const at = html.includes('</head>') ? html.indexOf('</head>') : (/^\s*(<!doctype[^>]*>)?\s*(<html[^>]*>)?/i.exec(html)?.[0].length ?? 0);
writeFileSync(file, html.slice(0, at) + tag + html.slice(at));
console.log(`${file} marked as a preview of ${label}${commit ? ` at ${commit.slice(0, 7)}` : ''}`);
