// The changed-path note-file check (#914): a pull request carries a matched pair of
// docs/changes/<issue>-<slug>.md and docs/status.d/<issue>-<slug>.md notes (#829) and does not
// edit docs/CHANGELOG.md or docs/STATUS.md directly. Script and unit test only; CI wiring is
// left for the code session / owner, because Muse cannot push workflow files.
import { ok, done } from './_ok';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { checkNoteFiles } from '../../scripts/check-note-files.mjs';

const pair = ['docs/changes/914-note-files-check.md', 'docs/status.d/914-note-files-check.md'];

ok('a matched pair passes, with other changed files around it',
  checkNoteFiles(['src/kernel/example.ts', ...pair], { issue: 914 }).length === 0);
ok('a matched pair passes without an issue number', checkNoteFiles(pair).length === 0);
ok('an extra STATUS log note beside the pair is fine',
  checkNoteFiles([...pair, 'docs/status.d/914-note-files-check-log.md'], { issue: 914 }).length === 0);
ok('windows separators and a leading ./ are read as the same paths',
  checkNoteFiles(['.\\docs\\changes\\914-note-files-check.md', './docs/status.d/914-note-files-check.md'], { issue: 914 }).length === 0);
ok('the folder READMEs are not note files and are not refused',
  checkNoteFiles([...pair, 'docs/changes/README.md', 'docs/status.d/README.md'], { issue: 914 }).length === 0);

const missingStatus = checkNoteFiles(['docs/changes/914-note-files-check.md'], { issue: 914 });
ok('a missing STATUS note is named', missingStatus.some((p) => p.includes('missing a STATUS note')), missingStatus.join(' | '));
const missingChanges = checkNoteFiles(['docs/status.d/914-note-files-check.md'], { issue: 914 });
ok('a missing changelog note is named', missingChanges.some((p) => p.includes('missing a changelog note')), missingChanges.join(' | '));
ok('no notes at all names both', checkNoteFiles(['src/a.ts']).length === 2);

const direct = checkNoteFiles([...pair, 'docs/CHANGELOG.md', 'docs/STATUS.md'], { issue: 914 });
ok('editing CHANGELOG or STATUS directly is refused, naming each file',
  direct.length === 2 && direct[0].startsWith('docs/CHANGELOG.md:') && direct[1].startsWith('docs/STATUS.md:'), direct.join(' | '));

const mismatched = checkNoteFiles(['docs/changes/914-note-files-check.md', 'docs/status.d/914-other-slug.md'], { issue: 914 });
ok('different slugs in the two folders do not count as a pair',
  mismatched.some((p) => p.includes('do not match')), mismatched.join(' | '));
const wrongIssue = checkNoteFiles(pair, { issue: 913 });
ok('a pair for another issue does not satisfy --issue',
  wrongIssue.some((p) => p.includes('no matched note pair for #913')), wrongIssue.join(' | '));
const badlyNamed = checkNoteFiles([...pair, 'docs/changes/notes.md'], { issue: 914 });
ok('a badly named note file is refused with the expected shape',
  badlyNamed.some((p) => p.includes('docs/changes/notes.md: note files are named')), badlyNamed.join(' | '));

// the command line: paths as arguments, and paths on stdin
const script = join(import.meta.dirname, '..', '..', 'scripts', 'check-note-files.mjs');
const byArgs = execFileSync('node', [script, '--issue', '914', ...pair], { encoding: 'utf8' });
ok('the command passes a matched pair given as arguments', byArgs.includes('Note files are in order for #914.'), byArgs);
const byStdin = execFileSync('node', [script, '--issue', '914'], { encoding: 'utf8', input: `${pair.join('\n')}\n` });
ok('the command passes a matched pair read from stdin', byStdin.includes('Note files are in order for #914.'), byStdin);
let refused = '';
try {
  execFileSync('node', [script, '--issue', '914', 'docs/CHANGELOG.md'], { encoding: 'utf8' });
} catch (e) {
  refused = String((e as { stderr?: unknown }).stderr ?? '');
}
ok('the command fails and says why when CHANGELOG is edited directly',
  refused.includes('docs/CHANGELOG.md: do not edit it'), refused);

// options that do not pass: help is safe, and a typo must fail rather than look like a pass
const cli = (...a: string[]) => {
  try {
    return { code: 0, text: execFileSync('node', [script, ...a], { encoding: 'utf8', stdio: 'pipe' }) };
  } catch (e) {
    const x = e as { status: number; stderr: string };
    return { code: x.status, text: x.stderr };
  }
};
const help = cli('--help');
ok('--help prints the usage and passes', help.code === 0 && help.text.includes('Usage: node scripts/check-note-files.mjs'), help.text);
const unknown = cli('--issue', '914', '--bogus');
ok('an unknown option fails naming it, so a workflow typo cannot pass silently',
  unknown.code === 2 && unknown.text.includes('unknown option --bogus'), unknown.text);
const badIssue = cli('--issue', 'nope', ...pair);
ok('--issue without a positive number fails naming that',
  badIssue.code === 2 && badIssue.text.includes('--issue needs a positive issue number'), badIssue.text);
const bareIssue = cli('--issue');
ok('--issue with nothing after it fails the same way',
  bareIssue.code === 2 && bareIssue.text.includes('--issue needs a positive issue number'), bareIssue.text);

done();
