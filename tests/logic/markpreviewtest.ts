// The preview marker script (#943): scripts/mark-preview.mjs writes deploy-marker.js beside a built page and
// loads it from the head, so the page keeps no inline script. The browser spec checks the banner; this checks
// the script itself on temporary pages.
import { ok, done } from './_ok';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../scripts/mark-preview.mjs', import.meta.url));
const mark = (html: string, args: string[]) => {
  const dir = mkdtempSync(join(tmpdir(), 'mark-preview-'));
  const file = join(dir, 'index.html');
  writeFileSync(file, html);
  const run = spawnSync(process.execPath, [script, file, ...args], { encoding: 'utf8' });
  const markerPath = join(dir, 'deploy-marker.js');
  return {
    code: run.status,
    stderr: run.stderr,
    page: readFileSync(file, 'utf8'),
    marker: existsSync(markerPath) ? readFileSync(markerPath, 'utf8') : '',
  };
};
const deploy = (marker: string) => JSON.parse(marker.replace(/^window\.__DEPLOY=/, '').replace(/;\n$/, ''));

const page = '<!doctype html><html><head><title>x</title></head><body>hi</body></html>';
const marked = mark(page, ['pull request #12', 'abc1234567']);
ok('the marker tag lands at the end of the head', marked.code === 0 && marked.page.includes('<script src="deploy-marker.js"></script></head>'));
ok('the marker carries the label and a seven-character commit', deploy(marked.marker).label === 'pull request #12' && deploy(marked.marker).commit === 'abc1234');
ok('no inline script is added to the page', !marked.page.includes('window.__DEPLOY'));

const escaped = mark(page, ['a <b> label']);
ok('a label with markup is escaped in the marker', escaped.marker.includes('\\u003cb>') && !escaped.marker.includes('<b>'));
ok('the escaped label still reads back whole', deploy(escaped.marker).label === 'a <b> label' && deploy(escaped.marker).commit === '');

const again = mark(marked.page, ['second']);
ok('an already-marked page is refused and left alone', again.code === 1 && again.stderr.includes('already marked') && again.page === marked.page);

const noHead = mark('<!doctype html><html><body>hi</body></html>', ['lbl']);
ok('without a head the tag follows the html tag', noHead.code === 0 && noHead.page.includes('<html><script src="deploy-marker.js"></script><body>'));

const usage = spawnSync(process.execPath, [script], { encoding: 'utf8' });
ok('missing arguments print usage and fail', usage.status === 1 && usage.stderr.includes('usage:'));

done();
