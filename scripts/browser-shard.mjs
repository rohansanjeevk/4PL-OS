// Runs one part of the browser tests: node scripts/browser-shard.mjs 2/4 [Playwright options]
// Playwright's own --shard cuts the list into blocks, so tests of the same kind (the maps, say) land on one machine and
// it finishes minutes after the rest. This deals the tests out by how long they take instead: browser-slow.json has the
// slowest, in seconds on GitHub, and every other test counts as 4. A test missing from it, or a line for a test since
// renamed, only makes the parts a little less even (#879).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The tests in `playwright test --list` output, one line each. */
export const testLines = (out) => out.split('\n').map((l) => l.trim()).filter((l) => /^\S+\.spec\.ts:\d+:\d+ › /.test(l));

const OTHER = 4;
/** A test's name in browser-slow.json: its line without the place in the file, which moves. */
export const nameOf = (line) => line.replace(/^(\S+\.spec\.ts):\d+:\d+ /, '$1 ');

/** The lines of part `part` (1 to `of`), in their order: the slowest first, each to the part with the least so far, so each
 *  test is in exactly one part. With no times this is every `of`-th line. */
export function share(lines, part, of, slow = {}) {
  const time = (l) => slow[nameOf(l)] ?? OTHER;
  const load = Array(of).fill(0);
  const mine = new Set();
  for (const i of lines.map((_, i) => i).sort((a, b) => time(lines[b]) - time(lines[a]) || a - b)) {
    const p = load.indexOf(Math.min(...load));
    load[p] += time(lines[i]);
    if (p === part - 1) mine.add(i);
  }
  return lines.filter((_, i) => mine.has(i));
}

/** "2/4" as numbers, or null when it is not a part of a whole. */
export function parsePart(arg) {
  const m = /^(\d+)\/(\d+)$/.exec(arg ?? '');
  const [part, of] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
  return part >= 1 && part <= of ? { part, of } : null;
}

const playwright = (args, stdio) => spawnSync('pnpm', ['exec', 'playwright', 'test', ...args], { encoding: 'utf8', stdio, maxBuffer: 1 << 26 });

function list(args) {
  const r = playwright(['--list', '--reporter=list', ...args], ['ignore', 'pipe', 'inherit']);
  const lines = testLines(r.stdout ?? '');
  const total = Number(/^Total: (\d+) tests? in/m.exec(r.stdout ?? '')?.[1]);
  if (r.status !== 0 || !lines.length || total !== lines.length) {
    console.error(`Could not list the browser tests: ${lines.length} read, Playwright says ${total}.\n${r.stdout ?? ''}`);
    process.exit(1);
  }
  return lines;
}

function main() {
  const p = parsePart(process.argv[2]);
  if (!p) {
    console.error('Usage: node scripts/browser-shard.mjs <part>/<parts> [Playwright options]');
    process.exit(1);
  }
  const slow = JSON.parse(readFileSync(new URL('./browser-slow.json', import.meta.url), 'utf8'));
  const mine = share(list([]), p.part, p.of, slow);
  const file = join(mkdtempSync(join(tmpdir(), 'browser-shard-')), 'tests.txt');
  writeFileSync(file, mine.join('\n') + '\n');
  // Playwright silently leaves out a line it cannot match, so check that it finds the same tests before running them
  const found = list(['--test-list', file]);
  const lost = mine.filter((l) => !found.includes(l));
  if (lost.length || found.length !== mine.length) {
    console.error(`Playwright found ${found.length} of this part's ${mine.length} tests. Missing:\n${lost.join('\n')}`);
    process.exit(1);
  }
  process.exit(playwright(['--test-list', file, ...process.argv.slice(3)], 'inherit').status ?? 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
