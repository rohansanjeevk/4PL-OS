// Checks the artifact folder that `pnpm build:artifact` writes (#309), as Claude needs it:
// - index.html at the top, at most 256 files, none over 32 MiB, at most FOLDER_BUDGET (150 MiB) in all (#357, #361; it is published in parts by
//   scripts/publish-plan.mjs), no name starting with
//   _ or . (the publishing limits);
// - every file ends in an extension the artifact service serves (#359: .drc and .ktx2 were refused);
// - every file the page or its scripts refer to is in the folder, by a relative path (Claude serves the
//   artifact under a sub-path, so "/x.js" would miss);
// - what the page downloads before its first screen stays within FIRST_SCREEN_BUDGET (bundle-limit.mjs, #1044);
// - the document readers' files (scripts/vendor.mjs, #314) are in the folder;
// - no script or stylesheet from an outside address other than the few listed in bundle-hosts.mjs.
//   node scripts/check-bundle.mjs [folder]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { ALLOWED_HOSTS, LINK_ONLY_HOSTS } from './bundle-hosts.mjs';
import { firstScreenOverLimit, folderOverLimit, publishPlan } from './bundle-limit.mjs';
import { VENDOR } from './vendor.mjs';

const dir = process.argv[2] ?? 'artifact';
if (!existsSync(join(dir, 'index.html'))) {
  console.error(`${dir}/index.html not found: run pnpm build:artifact first`);
  process.exit(1);
}
const MAX_FILES = 256;
const MAX_BYTES = 32 * 1024 * 1024;
const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => statSync(join(dir, f)).isFile());
const have = new Set(files.map((f) => f.split('\\').join('/')));
const problems = [];

for (const f of files) {
  if (f.split(/[\\/]/).some((part) => part.startsWith('_') || part.startsWith('.'))) problems.push(`${f}: names starting with _ or . cannot be published`);
}
// Extensions the artifact service is known to serve. Anything else (.drc, .ktx2, .gz, .onnx…) is refused at
// publish time, so a binary the page fetches as bytes ships with a .wasm name instead (#326, #359).
const SERVED = new Set(['html', 'js', 'mjs', 'css', 'wasm', 'txt', 'json', 'svg', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'ico', 'woff', 'woff2']);
for (const f of files) {
  const ext = f.includes('.') ? f.slice(f.lastIndexOf('.') + 1).toLowerCase() : '';
  if (!SERVED.has(ext)) problems.push(`${f}: .${ext || '(none)'} is not served by the artifact service; ship it under a served extension such as .wasm`);
}
if (files.length > MAX_FILES) problems.push(`${files.length} files: at most ${MAX_FILES} can be published`);
for (const f of files) {
  const size = statSync(join(dir, f)).size;
  if (size > MAX_BYTES) problems.push(`${f} is ${Math.round(size / 1048576)} MiB: at most 32 MiB a file`);
}

// the whole folder, every file the publish sends (#357)
const kb = (n) => `${Math.round(n / 1024).toLocaleString('en')} KB`;
const folder = folderOverLimit(files.map((f) => ({ name: f.split('\\').join('/'), size: statSync(join(dir, f)).size })));
if (folder.over)
  problems.push(
    `${kb(folder.total)} in all: at most ${kb(folder.limit)} (64 MiB) is the folder budget (bundle-limit.mjs), ${kb(-folder.headroom)} over. Largest files: ${folder.largest.map((f) => `${f.name} (${kb(f.size)})`).join(', ')}`,
  );

for (const [to] of VENDOR) if (!have.has(to)) problems.push(`${to} is missing: build:artifact copies it with scripts/vendor.mjs`);

const html = readFileSync(join(dir, 'index.html'), 'utf8');
const first = [];
for (const m of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*["']?([^"'\s>]+)/gi)) {
  const ref = m[1];
  if (ref.startsWith('data:') || ref.startsWith('#')) continue;
  if (/^https?:\/\//i.test(ref)) {
    const host = new URL(ref).hostname.toLowerCase();
    if (!ALLOWED_HOSTS.includes(host)) problems.push(`index.html loads from ${host}`);
    continue;
  }
  if (ref.startsWith('/')) problems.push(`index.html refers to ${ref}: not relative`);
  const name = ref.replace(/^\.\//, '').split(/[?#]/)[0];
  if (!have.has(name)) problems.push(`index.html refers to ${ref}, which is not in the folder`);
  else first.push(name);
}

// build files named in scripts and stylesheets: name.<hash>.<ext>
const BUILT = /["'`(]((?:\.{0,2}\/)?[\w.-]+\.[0-9a-f]{8}\.(?:js|mjs|css|wasm|json|png|jpg|svg|woff2?))["'`)]/g;
for (const f of have) {
  if (!/\.(js|mjs|css)$/.test(f)) continue;
  const text = readFileSync(join(dir, f), 'utf8');
  for (const m of text.matchAll(BUILT)) {
    const ref = m[1];
    if (ref.startsWith('/')) problems.push(`${f} refers to ${ref}: not relative`);
    const name = ref.replace(/^(\.\.?\/)+/, '');
    if (!have.has(name)) problems.push(`${f} refers to ${ref}, which is not in the folder`);
  }
  // Addresses that only appear as text (XML namespaces, React error links) are not requests;
  // flag only those used as a script or stylesheet source in code.
  for (const m of text.matchAll(/\.(?:src|href)\s*=\s*["'`]https?:\/\/([a-z0-9.-]+)/gi)) {
    const host = m[1].toLowerCase();
    if (!ALLOWED_HOSTS.includes(host) && !LINK_ONLY_HOSTS.includes(host)) problems.push(`${f} loads from ${m[1]}`);
  }
}

const total = folder.total;
const startFiles = [{ name: 'index.html', size: statSync(join(dir, 'index.html')).size }, ...first.map((f) => ({ name: f, size: statSync(join(dir, f)).size }))];
const firstScreen = firstScreenOverLimit(startFiles);
const start = firstScreen.total;
if (firstScreen.over)
  problems.push(
    `${kb(start)} before the first screen: the budget is ${kb(firstScreen.limit)} (FIRST_SCREEN_BUDGET in bundle-limit.mjs), ${kb(-firstScreen.headroom)} over. Largest: ${firstScreen.largest.map((f) => `${f.name} (${kb(f.size)})`).join(', ')}. Move what the first paint does not need behind a lazy import (#1044)`,
  );
if (problems.length) {
  console.error(`${dir}/ (${files.length} files, ${kb(total)}) is not ready to publish:`);
  for (const p of [...new Set(problems)]) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(
  `${dir}/ is ready to publish: ${files.length} files, ${kb(total)} in all (${kb(folder.headroom)} under the 150 MiB folder budget, ${publishPlan(files.map((f) => ({ name: f.split('\\').join('/'), size: statSync(join(dir, f)).size }))).batches.length} publish calls), ${kb(start)} before the first screen (${kb(firstScreen.headroom)} under its ${kb(firstScreen.limit)} budget); outside hosts allowed: ${ALLOWED_HOSTS.join(', ')}`,
);
