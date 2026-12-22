// Checks that a pull request carries both per-pull-request note files (#914, following #829):
//   docs/changes/<issue>-<slug>.md
//   docs/status.d/<issue>-<slug>.md
// and does not edit docs/CHANGELOG.md or docs/STATUS.md directly. The collector
// (scripts/collect-changes.mjs) validates note contents at publish time; this checks only the
// changed-file list, so it can run before merge once a workflow feeds it that list.
//
//   git diff --name-only origin/main...HEAD | node scripts/check-note-files.mjs --issue 914
//   node scripts/check-note-files.mjs --issue 914 src/a.ts docs/changes/914-x.md docs/status.d/914-x.md
//
// CI wiring is deliberately not part of this script: a workflow would supply the pull request's
// changed paths and issue number. tests/logic/notefilestest.ts checks the rules.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const NOTE = /^docs\/(changes|status\.d)\/(\d+)-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;
const DIRECT = new Set(['docs/CHANGELOG.md', 'docs/STATUS.md']);

/**
 * @param {Iterable<string>} paths changed paths, as git or the GitHub API lists them
 * @param {{ issue?: number }} [opts] when set, the matched pair must be for this issue
 * @returns {string[]} problems, empty when the note files are in order
 */
export function checkNoteFiles(paths, opts = {}) {
  const changed = [...new Set([...paths].map((p) => String(p).trim().replace(/\\/g, '/').replace(/^\.\//, '')).filter(Boolean))];
  const problems = [];
  const notes = { changes: new Map(), 'status.d': new Map() };

  for (const path of changed) {
    if (DIRECT.has(path)) {
      problems.push(`${path}: do not edit it in a pull request; write docs/changes/<issue>-<slug>.md and docs/status.d/<issue>-<slug>.md instead (#829)`);
      continue;
    }
    const m = NOTE.exec(path);
    if (m) {
      notes[m[1]].set(`${m[2]}-${m[3]}`, Number(m[2]));
    } else if (/^docs\/(changes|status\.d)\/[^/]+\.md$/.test(path) && !/\/README\.md$/.test(path) && !/\/[._]/.test(path)) {
      problems.push(`${path}: note files are named <issue>-<slug>.md, for example docs/changes/914-note-files-check.md`);
    }
  }

  if (!notes.changes.size) problems.push('missing a changelog note: add docs/changes/<issue>-<slug>.md');
  if (!notes['status.d'].size) problems.push('missing a STATUS note: add docs/status.d/<issue>-<slug>.md');

  if (notes.changes.size && notes['status.d'].size) {
    const pairs = [...notes.changes.keys()].filter((name) => notes['status.d'].has(name));
    if (!pairs.length) {
      problems.push(
        `the note files do not match: docs/changes has ${[...notes.changes.keys()].join(', ')}, docs/status.d has ${[...notes['status.d'].keys()].join(', ')}; use the same <issue>-<slug> name in both`,
      );
    } else if (opts.issue !== undefined && !pairs.some((name) => notes.changes.get(name) === opts.issue)) {
      problems.push(`no matched note pair for #${opts.issue}: found ${pairs.join(', ')}`);
    }
  } else if (opts.issue !== undefined) {
    for (const [dir, found] of Object.entries(notes)) {
      if (found.size && ![...found.values()].includes(opts.issue)) {
        problems.push(`docs/${dir} has no note for #${opts.issue}: found ${[...found.keys()].join(', ')}`);
      }
    }
  }

  return problems;
}

function main(argv) {
  let issue;
  const paths = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--issue') {
      issue = Number(argv[++i]);
      if (!Number.isInteger(issue) || issue <= 0) throw new Error('--issue needs a positive issue number');
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/check-note-files.mjs [--issue <n>] [changed-path ...]\nWith no paths, changed paths are read from stdin, one per line.');
      return;
    } else if (arg.startsWith('--')) {
      throw new Error(`unknown option ${arg}`);
    } else {
      paths.push(arg);
    }
  }
  const changed = paths.length ? paths : readFileSync(0, 'utf8').split(/\r?\n/);
  const problems = checkNoteFiles(changed, { issue });
  if (problems.length) {
    console.error(`Note files are not in order:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`Note files are in order${issue ? ` for #${issue}` : ''}.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(2);
  }
}
