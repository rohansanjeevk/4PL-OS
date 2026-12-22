// The status page command line (#957, #488): scripts/status-page.mjs reads the monthly check files and
// the incident issues and writes the static page plus availability.json. status-lib itself is covered in
// statuslibtest; this runs the script as the Monitor workflow does, against temporary folders.
import { ok, done } from './_ok';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = join(import.meta.dirname, '..', '..', 'scripts', 'status-page.mjs');
const dir = mkdtempSync(join(tmpdir(), 'status-page-'));
const checks = join(dir, 'checks');
mkdirSync(checks);
const now = new Date().toISOString();
writeFileSync(join(checks, '2026-12.jsonl'), `${JSON.stringify({ t: now, page: 'up', proxy: 'up', act: 'up', worker: 'up' })}\n`);
writeFileSync(join(checks, 'notes.txt'), `${JSON.stringify({ t: now, page: 'down' })}\n`);
const incidents = join(dir, 'incidents.json');
writeFileSync(incidents, JSON.stringify([{ number: 1, createdAt: now, closedAt: null, author: { login: 'github-actions[bot]' }, body: 'Check failed', comments: [] }]));
const out = join(dir, 'out');
const stdout = execFileSync('node', [script, checks, incidents, out], { encoding: 'utf8' });
ok('only monthly check files are read', stdout.includes('1 checks, 1 incident issues'), stdout);
const html = readFileSync(join(out, 'index.html'), 'utf8');
ok('the page is written with current status and incidents', html.includes('Everything checked is up') && html.includes('Check failed'));
const availability = JSON.parse(readFileSync(join(out, 'availability.json'), 'utf8')) as { months: { page: { pct: number } }[] };
ok('availability.json carries the monthly figures', availability.months.length === 1 && availability.months[0].page.pct === 100, JSON.stringify(availability));

const empty = join(dir, 'empty');
execFileSync('node', [script, join(dir, 'missing'), join(dir, 'no-incidents.json'), empty], { encoding: 'utf8' });
ok('missing checks and incidents still write an honest empty page', readFileSync(join(empty, 'index.html'), 'utf8').includes('No checks recorded yet'));

const bad = spawnSync('node', [script], { encoding: 'utf8' });
ok('no arguments is a usage failure', bad.status === 2 && bad.stderr.includes('Usage:'), bad.stderr);

const helpOut = join(dir, 'help-out');
const help = spawnSync('node', [script, '--help', incidents, helpOut], { encoding: 'utf8' });
ok('--help prints usage, exits 0 and writes nothing', help.status === 0 && help.stdout.includes('Usage:') && !existsSync(helpOut), help.stderr);
const shortHelp = spawnSync('node', [script, '-h'], { encoding: 'utf8' });
ok('-h prints usage and exits 0', shortHelp.status === 0 && shortHelp.stdout.includes('Usage:'), shortHelp.stderr);

const typoOut = join(dir, 'typo-out');
const typo = spawnSync('node', [script, '--chekcs', incidents, typoOut], { encoding: 'utf8' });
ok('a misspelt option fails and writes nothing', typo.status === 2 && typo.stderr.includes('Unknown option: --chekcs') && !existsSync(typoOut), typo.stderr);

const extraOut = join(dir, 'extra-out');
const extra = spawnSync('node', [script, checks, incidents, extraOut, 'extra'], { encoding: 'utf8' });
ok('an extra argument fails and writes nothing', extra.status === 2 && extra.stderr.includes('Expected 3 arguments, got 4') && !existsSync(extraOut), extra.stderr);

done();

