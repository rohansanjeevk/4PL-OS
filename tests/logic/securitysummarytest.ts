// The security summary command line (#997): scripts/security-summary.mjs runs the dependency audit, the
// build-secret scan and the security-pack tests, so its arguments are checked before any check starts.
// --help must not start an audit, and a typo such as --backnd must fail rather than silently skip the
// row-level security tests and look like a pass. This test only exercises those refusals; it never runs
// the real checks.
import { ok, done } from './_ok';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const script = join(import.meta.dirname, '..', '..', 'scripts', 'security-summary.mjs');
const cli = (...a: string[]) => {
  const run = spawnSync(process.execPath, [script, ...a], { encoding: 'utf8' });
  return { code: run.status, text: `${run.stdout}${run.stderr}` };
};

const help = cli('--help');
ok('--help prints the usage and passes without running a check',
  help.code === 0 && help.text.includes('Usage: node scripts/security-summary.mjs [--backend]') && !help.text.includes('## Security checks'),
  help.text);
const shortHelp = cli('-h');
ok('-h prints the usage and passes without running a check',
  shortHelp.code === 0 && shortHelp.text.includes('Usage: node scripts/security-summary.mjs') && !shortHelp.text.includes('## Security checks'),
  shortHelp.text);
const typo = cli('--backnd');
ok('a typo of --backend fails naming it, so the access-rule tests are not skipped silently',
  typo.code === 2 && typo.text.includes('unknown option --backnd') && !typo.text.includes('## Security checks'),
  typo.text);
const unknown = cli('--backend', '--bogus');
ok('an unknown option after --backend fails naming it before any check runs',
  unknown.code === 2 && unknown.text.includes('unknown option --bogus') && !unknown.text.includes('## Security checks'),
  unknown.text);
const positional = cli('extra');
ok('an unexpected positional argument fails naming it',
  positional.code === 2 && positional.text.includes('unknown option extra') && !positional.text.includes('## Security checks'),
  positional.text);

done();
