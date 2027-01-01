// A public page as it ships, the invoice check (#1621) or the delivery check (#2160): built once for a file of tests and served with the headers it ships with.
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import type { AddressInfo } from 'node:net';
import { build } from 'vite';
import { contentSecurityPolicy } from '../../scripts/security-headers.mjs';
import { ARTIFACT_DIR } from './fixtures';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };

export async function checkSite(name: 'check' | 'late' = 'check'): Promise<{ url: string; stop: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), `${name}-`));
  await build({ logLevel: 'error', publicDir: false, build: { outDir: dir, emptyOutDir: true, rollupOptions: { input: { [name]: join(process.cwd(), `${name}.html`) } } } });
  const csp = contentSecurityPolicy(undefined, undefined).replace(/;\s*upgrade-insecure-requests/, '');
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname));
    // the PDF and scan readers are copied beside the pages by scripts/vendor.mjs; the bundle under test has the same copy
    const file = path === `/${name}` ? join(dir, `${name}.html`) : path.startsWith('/vendor/') ? join(ARTIFACT_DIR, path) : path === '/favicon.svg' ? 'public/favicon.svg' : join(dir, path);
    let body: Buffer;
    try {
      if (path.includes('..')) throw new Error('outside the site');
      body = readFileSync(file);
    } catch {
      return void res.writeHead(404).end();
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-security-policy': csp, 'referrer-policy': 'no-referrer' }).end(body);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/${name}`, stop: () => (server.closeAllConnections(), server.close(), rmSync(dir, { recursive: true, force: true })) };
}

export const csv = (name: string, text: string) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
export const csvRows = (name: string, rows: string[][]) => csv(name, rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(',')).join('\n'));
/** A small real workbook. */
export async function book(name: string, rows: string[][]) {
  const { utils, write } = await import('xlsx');
  const wb = utils.book_new();
  utils.book_append_sheet(wb, utils.aoa_to_sheet(rows), 'Sheet1');
  return { name, mimeType: 'application/octet-stream', buffer: write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer };
}
export const NO_READER = 'The page could not load its Excel reader. Check your connection and choose the file again.';
