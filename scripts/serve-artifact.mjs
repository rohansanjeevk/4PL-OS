// Serves the artifact folder (pnpm build:artifact) over HTTP under a sub-path, as Claude serves an artifact
// (its files sit under /_f/v<n>/), so a reference that is not relative fails here as it would there.
//   node scripts/serve-artifact.mjs [folder] [port]   → http://localhost:4173/app/
// The browser tests start one per worker with startServer().
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BASE = '/app/';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
};

/** Starts a server for `dir`; resolves to { url, requests, close }. `requests` lists every path asked for. */
export function startServer(dir, port = 0) {
  const root = resolve(dir);
  const requests = [];
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    requests.push(path);
    if (!path.startsWith(BASE)) {
      res.writeHead(404).end('outside the artifact folder');
      return;
    }
    const rel = path.slice(BASE.length) || 'index.html';
    const file = normalize(join(root, rel));
    if (!(file + sep).startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok) =>
    server.listen(port, '127.0.0.1', () => {
      const p = server.address().port;
      // close() also ends open connections: server.close() alone waits for every keep-alive socket, and a test
      // that closes its server while its page is still open (preview.spec) then hung until the test timeout.
      const close = () =>
        new Promise((d) => {
          server.close(() => d());
          server.closeAllConnections();
        });
      ok({ url: `http://127.0.0.1:${p}${BASE}`, requests, close });
    }),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dir = process.argv[2] ?? 'artifact';
  if (!existsSync(join(dir, 'index.html'))) {
    console.error(`${dir}/index.html not found: run pnpm build:artifact first`);
    process.exit(1);
  }
  const { url } = await startServer(dir, Number(process.argv[3] ?? 4173));
  console.log(`serving ${dir} at ${url}`);
}
