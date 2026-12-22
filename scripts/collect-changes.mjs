// Folds the per-pull-request note files into docs/CHANGELOG.md and docs/STATUS.md (issue #829).
//
// Every pull request used to add lines at the top of those two files, so whenever main changed either one GitHub
// marked every open pull request as conflicting. Now a pull request writes its notes to files of its own:
//   docs/changes/<issue>-<slug>.md    a changelog entry: "## Title (#issue)", a blank line, the body
//   docs/status.d/<issue>-<slug>.md   a STATUS note: front matter "section: must-know" or "section: session-log",
//                                     then the bullet(s) as they would be written in STATUS today
// The artifact session runs `pnpm changes:collect` in the docs commit that records a published version. It puts the
// entries where new ones go today (the top of the changelog; the top of each STATUS section), newest first, and
// deletes the fragments it folded in.
//
// Safety: every fragment is read and checked before anything is written, so an unknown section or a malformed file
// stops the run with nothing changed. Both files are written before any fragment is deleted. A fragment whose text is
// already in its file (a run that stopped half way) is not added twice. Running it again with no fragments does
// nothing. README.md and files starting with "." or "_" in the two folders are never collected.
//
//   node scripts/collect-changes.mjs              fold in and delete the fragments
//   node scripts/collect-changes.mjs --dry-run    say what would happen, change nothing
//   node scripts/collect-changes.mjs --root <dir> work on another copy of the repo (the unit test uses this)
// tests/logic/collectchangestest.ts checks it.

import { existsSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CHANGES_DIR = 'docs/changes';
export const STATUS_DIR = 'docs/status.d';
export const CHANGELOG = 'docs/CHANGELOG.md';
export const STATUS = 'docs/STATUS.md';

/** The STATUS sections a fragment may name, and the heading each goes under. */
export const SECTIONS = {
  'must-know': '## What the other session must know',
  'session-log': '## Session log',
};

/** Splits optional front matter ("---" lines at the top) from the body. Keys are lower case. */
export function parseFragment(text) {
  const src = String(text).replace(/\r\n/g, '\n');
  const front = {};
  let body = src;
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  if (m) {
    for (const line of m[1].split('\n')) {
      const kv = /^\s*([A-Za-z][\w-]*)\s*:\s*(.*?)\s*$/.exec(line);
      if (kv) front[kv[1].toLowerCase()] = kv[2].replace(/^["']|["']$/g, '');
    }
    body = src.slice(m[0].length);
  }
  return { front, body: body.replace(/^\n+/, '').replace(/\s+$/, '') };
}

const isFragment = (f) => f.endsWith('.md') && f !== 'README.md' && !f.startsWith('.') && !f.startsWith('_');

function listFragments(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(isFragment).sort();
}

/** When a fragment reached main: its "date:" line, else the commit that added it, else the file's time. */
function defaultAddedAt(root) {
  return (file, front) => {
    if (front.date) {
      const t = Date.parse(front.date);
      if (Number.isFinite(t)) return t;
    }
    try {
      const out = execFileSync('git', ['log', '--diff-filter=A', '--format=%ct', '-1', '--', file], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (out) return Number(out) * 1000;
    } catch {
      /* not a git checkout: fall back to the file's time */
    }
    return statSync(join(root, file)).mtimeMs;
  };
}

/** Inserts `block` (lines without a trailing newline) before line `at`, keeping one blank line after it if wanted. */
function insertAt(lines, at, block, blankAfter) {
  const add = [...block.split('\n')];
  if (blankAfter && lines[at] !== undefined && lines[at].trim() !== '') add.push('');
  lines.splice(at, 0, ...add);
}

/** Puts changelog entries (newest first) before the first entry heading, as new entries go today. */
export function foldChangelog(text, entries) {
  if (!entries.length) return text;
  const lines = text.split('\n');
  let at = lines.findIndex((l) => l.startsWith('## '));
  if (at < 0) {
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    lines.push('');
    at = lines.length;
  }
  insertAt(lines, at, entries.join('\n\n'), true);
  const out = lines.join('\n');
  return out.endsWith('\n') ? out : `${out}\n`;
}

/** Puts notes (newest first) at the top of a STATUS section's list: before its first bullet, else at its end. */
export function foldStatusSection(text, heading, notes) {
  if (!notes.length) return text;
  const lines = text.split('\n');
  const h = lines.findIndex((l) => l.trim() === heading);
  if (h < 0) throw new Error(`${STATUS} has no "${heading}" heading`);
  let end = lines.findIndex((l, i) => i > h && l.startsWith('## '));
  if (end < 0) end = lines.length;
  let at = lines.findIndex((l, i) => i > h && i < end && l.startsWith('- '));
  if (at < 0) {
    at = end;
    while (at - 1 > h && lines[at - 1].trim() === '') at--;
    lines.splice(at, 0, '');
    at++;
    insertAt(lines, at, notes.join('\n'), true);
  } else {
    insertAt(lines, at, notes.join('\n'), false);
  }
  return lines.join('\n');
}

/**
 * Reads and checks every fragment, then folds them in and deletes them.
 * @param {{ root?: string, dryRun?: boolean, addedAt?: (file: string, front: Record<string, string>) => number }} [opts]
 */
export function collectChanges(opts = {}) {
  const root = resolve(opts.root ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
  const addedAt = opts.addedAt ?? defaultAddedAt(root);
  const problems = [];
  const read = (dir) =>
    listFragments(join(root, dir)).map((name) => {
      const file = `${dir}/${name}`;
      const { front, body } = parseFragment(readFileSync(join(root, file), 'utf8'));
      return { name, file, front, body, at: addedAt(file, front) };
    });
  // newest first; fragments added in the same commit keep a stable order (higher issue number first)
  const newestFirst = (a, b) => b.at - a.at || b.name.localeCompare(a.name, 'en', { numeric: true });

  const changes = read(CHANGES_DIR).sort(newestFirst);
  for (const c of changes) {
    if (!c.body) problems.push(`${c.file}: empty`);
    else if (!/^## \S/.test(c.body)) problems.push(`${c.file}: must start with a "## " heading`);
    else if (/^# /m.test(c.body)) problems.push(`${c.file}: a "# " heading would break the changelog`);
  }
  const notes = read(STATUS_DIR).sort(newestFirst);
  for (const n of notes) {
    const s = n.front.section;
    if (!s) problems.push(`${n.file}: no "section:" line (one of ${Object.keys(SECTIONS).join(', ')})`);
    else if (!SECTIONS[s]) problems.push(`${n.file}: unknown section "${s}" (one of ${Object.keys(SECTIONS).join(', ')})`);
    if (!n.body) problems.push(`${n.file}: empty`);
    else if (!n.body.startsWith('- ')) problems.push(`${n.file}: must be a list item starting with "- "`);
    else if (/^#/m.test(n.body)) problems.push(`${n.file}: a heading would break STATUS`);
  }
  if (problems.length) {
    const err = new Error(`Nothing was changed. Fix these fragments first:\n  ${problems.join('\n  ')}`);
    err.problems = problems;
    throw err;
  }

  const logPath = join(root, CHANGELOG);
  const statusPath = join(root, STATUS);
  const oldLog = changes.length ? readFileSync(logPath, 'utf8') : '';
  const oldStatus = notes.length ? readFileSync(statusPath, 'utf8') : '';
  const already = (text, body) => text.includes(body);
  const skipped = [];

  const newChanges = changes.filter((c) => !already(oldLog, c.body) || (skipped.push(c.file), false));
  const log = foldChangelog(oldLog, newChanges.map((c) => c.body));

  let status = oldStatus;
  const bySection = {};
  for (const n of notes) {
    if (already(oldStatus, n.body)) skipped.push(n.file);
    else (bySection[n.front.section] ??= []).push(n.body);
  }
  // the sections are checked before anything is folded, so a missing heading changes nothing
  for (const s of Object.keys(bySection)) {
    if (!oldStatus.split('\n').some((l) => l.trim() === SECTIONS[s])) throw new Error(`Nothing was changed: ${STATUS} has no "${SECTIONS[s]}" heading`);
  }
  for (const [s, list] of Object.entries(bySection)) status = foldStatusSection(status, SECTIONS[s], list);

  const result = {
    changelog: newChanges.map((c) => c.file),
    status: notes.filter((n) => !skipped.includes(n.file)).map((n) => n.file),
    skipped,
    removed: [...changes, ...notes].map((f) => f.file),
  };
  if (opts.dryRun) return result;
  if (changes.length && log !== oldLog) writeFileSync(logPath, log);
  if (notes.length && status !== oldStatus) writeFileSync(statusPath, status);
  for (const f of result.removed) unlinkSync(join(root, f));
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const usage = 'Usage: node scripts/collect-changes.mjs [--dry-run] [--root <dir>]\nFolds docs/changes and docs/status.d into CHANGELOG.md and STATUS.md, then deletes the note files.\n--dry-run says what would happen and changes nothing.';
  if (args.includes('--help') || args.includes('-h')) {
    console.log(usage);
    process.exit(0);
  }
  const rootAt = args.indexOf('--root');
  // this command deletes files, so anything it does not understand stops it
  const unknown = args.filter((a, i) => a !== '--dry-run' && a !== '--root' && !(rootAt >= 0 && i === rootAt + 1));
  if (unknown.length || (rootAt >= 0 && (!args[rootAt + 1] || args[rootAt + 1].startsWith('-')))) {
    console.error(`Nothing was changed: ${unknown.length ? `unknown option ${unknown.join(' ')}` : '--root needs a folder'}.\n${usage}`);
    process.exit(1);
  }
  try {
    const r = collectChanges({ root: rootAt >= 0 ? args[rootAt + 1] : undefined, dryRun: args.includes('--dry-run') });
    const verb = args.includes('--dry-run') ? 'Would fold in' : 'Folded in';
    if (!r.removed.length) console.log('No fragments to collect.');
    else {
      console.log(`${verb} ${r.changelog.length} changelog entr${r.changelog.length === 1 ? 'y' : 'ies'} and ${r.status.length} STATUS note${r.status.length === 1 ? '' : 's'}.`);
      for (const f of r.skipped) console.log(`  already in its file, not added again: ${f}`);
      console.log(`${args.includes('--dry-run') ? 'Would delete' : 'Deleted'} ${r.removed.length} fragment${r.removed.length === 1 ? '' : 's'}.`);
    }
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
