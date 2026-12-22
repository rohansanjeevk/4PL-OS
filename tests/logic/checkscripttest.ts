// The check runner script (#970): scripts/check.mjs lists the headless checks in tests/logic and runs one by
// name. This covers the paths that run nothing: the listing, and refusing a name that is not a check. Running a
// real check from here would bundle and re-run part of the suite, so that stays with `pnpm check`.
import { ok, done } from './_ok';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../scripts/check.mjs', import.meta.url));
const run = (args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

const list = run([]);
const names = new Set(list.stdout.replace(/^Checks: /, '').trim().split(', '));
ok('with no argument it lists the checks and exits 0', list.status === 0 && list.stdout.startsWith('Checks: '));
ok('the listing names known checks, without the .ts ending', names.has('co2test') && names.has('checkscripttest') && !names.has('co2test.ts'));
ok('listing runs no check', !list.stdout.includes('==='));

const unknown = run(['no-such-check-xyz']);
ok('an unknown check name fails and names it', unknown.status === 1 && unknown.stderr.includes('No check called no-such-check-xyz'));

const withEnding = run(['co2test.ts']);
ok('a name with its .ts ending is not a check name', withEnding.status === 1 && withEnding.stderr.includes('No check called co2test.ts'));

done();
