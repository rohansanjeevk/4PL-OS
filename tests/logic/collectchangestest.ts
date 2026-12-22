// Changelog and STATUS notes as one file per pull request (#829): `pnpm changes:collect` folds docs/changes/*.md and
// docs/status.d/*.md into CHANGELOG.md and STATUS.md, newest first, where new entries go today, and deletes them.
// Runs on temporary copies of the real files, never on the repo's own.
import { ok, done } from './_ok';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectChanges, foldChangelog, foldStatusSection, parseFragment, SECTIONS } from '../../scripts/collect-changes.mjs';

const repo = join(import.meta.dirname, '..', '..');
const made: string[] = [];
function copy() {
  const root = mkdtempSync(join(tmpdir(), 'collect-'));
  made.push(root);
  mkdirSync(join(root, 'docs', 'changes'), { recursive: true });
  mkdirSync(join(root, 'docs', 'status.d'), { recursive: true });
  for (const f of ['CHANGELOG.md', 'STATUS.md']) cpSync(join(repo, 'docs', f), join(root, 'docs', f));
  for (const d of ['changes', 'status.d']) cpSync(join(repo, 'docs', d, 'README.md'), join(root, 'docs', d, 'README.md'));
  return root;
}
const put = (root: string, file: string, text: string) => writeFileSync(join(root, file), text);
const get = (root: string, file: string) => readFileSync(join(root, file), 'utf8');
const fragments = (root: string) =>
  ['changes', 'status.d'].flatMap((d) => readdirSync(join(root, 'docs', d)).filter((f) => f !== 'README.md'));

// the parser
const p = parseFragment('---\nsection: must-know\ndate: 2026-12-22\n---\n\n- #1 (x): note\n\n');
ok('front matter is read and the body trimmed', p.front.section === 'must-know' && p.front.date === '2026-12-22' && p.body === '- #1 (x): note');
ok('a fragment without front matter is all body', parseFragment('## T (#2)\n\nBody.\n').body === '## T (#2)\n\nBody.');
ok('the two STATUS sections are known', Object.keys(SECTIONS).join() === 'must-know,session-log');

// folding into small files
const log = foldChangelog('# Changelog\nPublished: x\nNewest first.\n\n## Old (#1)\n\nOld body.\n', ['## B (#3)\n\nB.', '## A (#2)\n\nA.']);
ok('changelog entries go before the first entry, newest first, blank lines between', log === '# Changelog\nPublished: x\nNewest first.\n\n## B (#3)\n\nB.\n\n## A (#2)\n\nA.\n\n## Old (#1)\n\nOld body.\n', JSON.stringify(log));
const st = '# Status\n\n## Session log\n\nNewest first.\n\n- old\n\n## Next\n';
ok('a STATUS note goes before the first bullet of its section', foldStatusSection(st, '## Session log', ['- new']) === '# Status\n\n## Session log\n\nNewest first.\n\n- new\n- old\n\n## Next\n');
ok('a section with no list yet gets one at its end', foldStatusSection('## Session log\n\nIntro.\n\n## Next\n', '## Session log', ['- a']) === '## Session log\n\nIntro.\n\n- a\n\n## Next\n');

// the real files, on a copy
const root = copy();
const logBefore = get(root, 'docs/CHANGELOG.md');
const statusBefore = get(root, 'docs/STATUS.md');
put(root, 'docs/changes/900-older.md', '---\ndate: 2026-12-20\n---\n## Older slice (#900)\n\nOlder body.\n');
put(root, 'docs/changes/901-newer.md', '---\ndate: 2026-12-21\n---\n## Newer slice (#901)\n\nNewer body, `code`.\n');
put(root, 'docs/status.d/900-older.md', '---\nsection: must-know\ndate: 2026-12-20\n---\n- #900 (test): older contract note.\n');
put(root, 'docs/status.d/901-newer.md', '---\nsection: must-know\ndate: 2026-12-21\n---\n- #901 (test): newer contract note.\n');
put(root, 'docs/status.d/901-newer-log.md', '---\nsection: session-log\ndate: 2026-12-21\n---\n- **2026-12-21 · test** – #901 done.\n');

const dry = collectChanges({ root, dryRun: true });
ok('a dry run changes nothing', dry.removed.length === 5 && get(root, 'docs/CHANGELOG.md') === logBefore && fragments(root).length === 5);

const r = collectChanges({ root });
const logAfter = get(root, 'docs/CHANGELOG.md');
const statusAfter = get(root, 'docs/STATUS.md');
const firstHeading = logBefore.split('\n').find((l) => l.startsWith('## '))!;
ok('both changelog entries go above the old first entry, newest first',
  logAfter.indexOf('## Newer slice (#901)') < logAfter.indexOf('## Older slice (#900)') && logAfter.indexOf('## Older slice (#900)') < logAfter.indexOf(firstHeading));
ok('the changelog header is untouched', logAfter.startsWith(logBefore.slice(0, logBefore.indexOf(firstHeading))));
ok('nothing in the old changelog is lost or changed', logAfter.endsWith(logBefore.slice(logBefore.indexOf(firstHeading))));
ok('changelog entries keep their shape: heading, blank line, body, blank line', logAfter.includes('## Newer slice (#901)\n\nNewer body, `code`.\n\n## Older slice (#900)\n\nOlder body.\n\n## '));

const mustKnow = statusAfter.indexOf(SECTIONS['must-know']);
const sessionLog = statusAfter.indexOf(SECTIONS['session-log']);
const n901 = statusAfter.indexOf('- #901 (test)');
const n900 = statusAfter.indexOf('- #900 (test)');
ok('contract notes go at the top of "What the other session must know", newest first',
  mustKnow < n901 && n901 < n900 && statusAfter.slice(mustKnow, n901).split('\n').filter((l) => l.startsWith('- ')).length === 0);
const logNote = statusAfter.indexOf('- **2026-12-21 · test** – #901 done.');
ok('the session log note goes at the top of the session log', logNote > sessionLog && statusAfter.slice(sessionLog, logNote).split('\n').filter((l) => l.startsWith('- ')).length === 0);
const strip = (s: string) => s.split('\n').filter((l) => !l.includes('(test)') && !l.includes('· test**')).join('\n');
ok('nothing in the old STATUS is lost or changed', strip(statusAfter) === statusBefore);
ok('every fragment is folded in and deleted; READMEs stay', r.removed.length === 5 && fragments(root).length === 0 && existsSync(join(root, 'docs/changes/README.md')));

collectChanges({ root });
ok('running it again changes nothing', get(root, 'docs/CHANGELOG.md') === logAfter && get(root, 'docs/STATUS.md') === statusAfter);

// a run that stopped after writing: the fragment is already in its file, so it is not added twice
put(root, 'docs/changes/901-newer.md', '## Newer slice (#901)\n\nNewer body, `code`.\n');
const again = collectChanges({ root });
ok('a fragment already in its file is not added twice, and is deleted', again.skipped.length === 1 && get(root, 'docs/CHANGELOG.md') === logAfter && fragments(root).length === 0);

// refusals: nothing changes
put(root, 'docs/changes/902-good.md', '## Good (#902)\n\nFine.\n');
put(root, 'docs/status.d/902-bad.md', '---\nsection: order-of-work\n---\n- #902 note\n');
let refused = '';
try {
  collectChanges({ root });
} catch (e) {
  refused = (e as Error).message;
}
ok('an unknown section is refused, naming the file', refused.includes('902-bad.md') && refused.includes('unknown section'), refused);
ok('a refused run changes nothing and keeps every fragment', get(root, 'docs/CHANGELOG.md') === logAfter && fragments(root).length === 2);
put(root, 'docs/status.d/902-bad.md', '- #902 no front matter\n');
put(root, 'docs/changes/903-bad.md', 'No heading.\n');
let refused2 = '';
try {
  collectChanges({ root });
} catch (e) {
  refused2 = (e as Error).message;
}
ok('a note with no section and an entry with no heading are refused', refused2.includes('no "section:"') && refused2.includes('903-bad.md'), refused2);
rmSync(join(root, 'docs/status.d/902-bad.md'));
rmSync(join(root, 'docs/changes/903-bad.md'));

// without a date line the commit (or file) time orders them
const t = Date.now() / 1000;
put(root, 'docs/changes/910-first.md', '## First (#910)\n\nA.\n');
put(root, 'docs/changes/905-second.md', '## Second (#905)\n\nB.\n');
utimesSync(join(root, 'docs/changes/910-first.md'), t - 100, t - 100);
utimesSync(join(root, 'docs/changes/905-second.md'), t, t);
utimesSync(join(root, 'docs/changes/902-good.md'), t - 200, t - 200);
collectChanges({ root });
const l3 = get(root, 'docs/CHANGELOG.md');
ok('with no date, the later file comes first whatever its issue number', l3.indexOf('## Second (#905)') < l3.indexOf('## First (#910)') && l3.indexOf('## First (#910)') < l3.indexOf('## Good (#902)'));

// the command line, with --root
const root2 = copy();
put(root2, 'docs/changes/920-cli.md', '## From the command line (#920)\n\nC.\n');
const out = execFileSync('node', [join(repo, 'scripts/collect-changes.mjs'), '--root', root2], { encoding: 'utf8' });
ok('the command folds in, deletes and says so', out.includes('Folded in 1 changelog entry') && get(root2, 'docs/CHANGELOG.md').includes('## From the command line (#920)') && fragments(root2).length === 0, out);
const out2 = execFileSync('node', [join(repo, 'scripts/collect-changes.mjs'), '--root', root2], { encoding: 'utf8' });
ok('with no fragments it says so', out2.includes('No fragments to collect.'), out2);

// options that do not run it: help, and anything unknown (it deletes files, so a guess must be harmless)
const root3 = copy();
put(root3, 'docs/changes/921-kept.md', '## Kept (#921)\n\nD.\n');
const cli = (...a: string[]) => {
  try {
    return { code: 0, text: execFileSync('node', [join(repo, 'scripts/collect-changes.mjs'), ...a], { encoding: 'utf8', stdio: 'pipe' }) };
  } catch (e) {
    const x = e as { status: number; stderr: string };
    return { code: x.status, text: x.stderr };
  }
};
const help = cli('--root', root3, '--help');
ok('--help prints the usage and changes nothing', help.code === 0 && help.text.includes('Usage:') && fragments(root3).length === 1, help.text);
const odd = cli('--root', root3, '--dryrun');
ok('an unknown option is refused and changes nothing', odd.code === 1 && odd.text.includes('unknown option --dryrun') && fragments(root3).length === 1, odd.text);
const bare = cli('--root');
ok('--root without a folder is refused', bare.code === 1 && bare.text.includes('--root needs a folder'), bare.text);

// the notes in the repo as they stand: a badly formatted one fails its own pull request, not the next publish
let notesOk = '';
try {
  collectChanges({ root: repo, dryRun: true });
} catch (e) {
  notesOk = e instanceof Error ? e.message : String(e);
}
ok('every note file in docs/changes and docs/status.d can be collected', notesOk === '', notesOk);

for (const d of made) rmSync(d, { recursive: true, force: true });
done();
