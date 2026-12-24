// Reads a PDF's text with its place in Node, as docscan.ts does in the browser: the same PDF.js, its build for Node.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { placedText } from '../../src/kernel/docscan';
import type { PlacedPage } from '../../src/kernel/prospectpdf';

export async function placedPages(bytes: Uint8Array): Promise<PlacedPage[]> {
  const at = (f: string) => pathToFileURL(join(process.cwd(), 'node_modules/pdfjs-dist/legacy/build', f)).href;
  const lib = (await import(/* @vite-ignore */ at('pdf.mjs'))) as typeof import('pdfjs-dist');
  lib.GlobalWorkerOptions.workerSrc = at('pdf.worker.mjs');
  const task = lib.getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  const pages: PlacedPage[] = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push({ page: i, via: 'pdf-text', items: await placedText(lib, await doc.getPage(i)) });
  await task.destroy();
  return pages;
}
