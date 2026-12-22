#!/usr/bin/env node
// Security check summary for the pack (#487): runs the checks that can run here and writes a short Markdown summary
// that can be attached to the security pack. In GitHub Actions it is also written to the job summary.
//
//   node scripts/security-summary.mjs [--backend]
//
//   dependencies   pnpm audit: advisories by severity (high or critical fail)
//   build          scripts/check-build-secrets.mjs over dist/ and artifact/, whichever exist (skipped when neither does)
//   pack           the data map covers every event type, table and bucket, and claims no certification; AI off per
//                  client holds back every call (tests/logic/securitypacktest.ts, aiofftest.ts)
//   access rules   row-level security tests (pnpm test:backend) need a running local Supabase: run only with --backend,
//                  otherwise reported as run by the Backend job in CI
//
// Exits 1 when a check that ran failed. Prints no secret, only file names and counts.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';

// Arguments are checked before any check runs (#997): --help must not start an audit, and a typo such as
// --backnd must fail rather than silently skip the access-rule tests and look like a pass.
let backend = false;
for (const arg of process.argv.slice(2)) {
  if (arg === '--help' || arg === '-h') {
    console.log('Usage: node scripts/security-summary.mjs [--backend]\nWith --backend, the row-level security tests run against a local Supabase; without it they are reported as run by the Backend job in CI.');
    process.exit(0);
  } else if (arg === '--backend') {
    backend = true;
  } else {
    console.error(`unknown option ${arg}`);
    process.exit(2);
  }
}

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};
const rows = [];
let failed = false;
const add = (check, result, ok, detail = '') => {
  if (ok === false) failed = true;
  rows.push(`| ${check} | ${ok === false ? 'Fail' : ok === true ? 'Pass' : 'Not run'}: ${result} | ${detail.replace(/\\/g, '\\\\').replace(/\|/g, '\\|')} |`);
};

// dependencies
{
  const r = run('pnpm', ['audit', '--json']);
  let v = null;
  try {
    v = JSON.parse(r.out.slice(r.out.indexOf('{'))).metadata?.vulnerabilities ?? null;
  } catch {
    /* the registry may be unreachable */
  }
  if (!v) add('Dependency audit', 'could not reach the advisory database', undefined);
  else add('Dependency audit', `${v.critical} critical, ${v.high} high, ${v.moderate} moderate, ${v.low} low`, v.critical + v.high === 0, 'pnpm audit; the vendored SheetJS tarball is checked by hand');
}

// build
{
  const dirs = ['dist', 'artifact'].filter((d) => existsSync(d));
  if (!dirs.length) add('No secret in the build', 'no build folder here (run pnpm build or pnpm build:artifact first)', undefined);
  else {
    const r = run('node', ['scripts/check-build-secrets.mjs', ...dirs]);
    add('No secret in the build', r.code === 0 ? `none found in ${dirs.join(' and ')}` : 'a secret-like value was found (file named in the log)', r.code === 0, 'scripts/check-build-secrets.mjs');
  }
}

// pack
{
  const r = run('pnpm', ['exec', 'vitest', 'run', 'tests/logic/securitypacktest.ts', 'tests/logic/aiofftest.ts']);
  const m = r.out.match(/Tests\s+(?:(\d+) failed \| )?(\d+) passed/);
  add('Security pack and AI off per client', m ? `${m[2]} passed${m[1] ? `, ${m[1]} failed` : ''}` : 'the tests did not run', r.code === 0, 'tests/logic/securitypacktest.ts, tests/logic/aiofftest.ts');
}

// access rules
if (backend) {
  const r = run('pnpm', ['test:backend']);
  add('Row-level security tests', r.code === 0 ? 'passed against the local Supabase' : 'failed, or no local Supabase is running', r.code === 0, 'pnpm test:backend');
} else add('Row-level security tests', 'needs a running local Supabase; run by the Backend job in CI, or here with --backend', undefined, 'pnpm test:backend');

const md = [
  '## Security checks',
  '',
  `Run ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC${process.env.GITHUB_SHA ? ` on commit ${process.env.GITHUB_SHA.slice(0, 7)}` : ''}. Secret scanning of the history (gitleaks) and CodeQL run in the Security workflow and report there.`,
  '',
  '| Check | Result | How |',
  '|---|---|---|',
  ...rows,
  '',
].join('\n');
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
process.exit(failed ? 1 : 0);
