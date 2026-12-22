// The artifact test server (#932): serves only under /app/, refuses traversal, and records requests.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { BASE, startServer } from '../../scripts/serve-artifact.mjs';

const root = mkdtempSync(join(tmpdir(), 'serve-artifact-'));
const dir = join(root, 'artifact');
mkdirSync(dir);
mkdirSync(join(dir, 'nested'));
writeFileSync(join(dir, 'index.html'), '<h1>home</h1>');
writeFileSync(join(dir, 'nested', 'data.json'), '{"ok":true}');
writeFileSync(join(root, 'secret.txt'), 'secret');

const srv = await startServer(dir);
try {
  ok('base path is the artifact sub-path', BASE === '/app/' && srv.url.endsWith(BASE));
  const home = await fetch(srv.url);
  ok('index serves at the base path', home.status === 200 && (await home.text()).includes('home'));
  ok('html content type and no-store cache header', (home.headers.get('content-type') ?? '').startsWith('text/html') && home.headers.get('cache-control') === 'no-store');
  const data = await fetch(`${srv.url}nested/data.json`);
  ok('nested file serves as json', data.status === 200 && data.headers.get('content-type') === 'application/json');
  const outside = await fetch(new URL('/index.html', srv.url));
  ok('paths outside the base are refused', outside.status === 404);
  const traversal = await fetch(`${srv.url}..%2fsecret.txt`);
  ok('traversal outside the folder is refused', traversal.status === 404 && !(await traversal.text()).includes('secret'));
  const missing = await fetch(`${srv.url}missing.txt`);
  ok('missing files are 404', missing.status === 404);
  ok('every request path is recorded', srv.requests.length === 5 && srv.requests[0] === '/app/' && srv.requests.includes('/index.html'));
} finally {
  await srv.close();
  rmSync(root, { recursive: true, force: true });
}
done();
