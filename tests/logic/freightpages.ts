// Offline, made-up document benchmark. Run: pnpm check freightpages
// Requires local pdftoppm, ImageMagick (convert and identify), Tesseract and English trained data.
import { execFileSync } from 'node:child_process';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readDocument } from '../../src/kernel/docread';
import { readInvoicePdf, type PlacedPage, type PlacedText } from '../../src/kernel/prospectpdf';
import { placedPages } from './_pdf';
import { freightPages, scorePage, type FreightPage, type ReadRow, type Result } from '../synth/freightpages';

const limit = Number(process.env.FREIGHT_PAGES_LIMIT ?? '100');
if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('FREIGHT_PAGES_LIMIT must be 1 to 100.');
const out = join(process.cwd(), 'tests/synth/out/freightpages-1370', `pages-${limit}`);
const args = { encoding: 'utf8' as const, maxBuffer: 8 * 1024 * 1024 };
for (const tool of ['pdftoppm', 'convert', 'identify', 'tesseract']) {
  try { execFileSync(tool, ['-v'], { ...args, stdio: 'ignore' }); }
  catch (e) {
    // ImageMagick and Tesseract use different version flags; the command's existence is enough here.
    try { execFileSync('which', [tool], args); } catch { throw new Error(`Install ${tool} locally to render and score scans; no network model is used.`); }
  }
}
mkdirSync(out, { recursive: true });
const numeric = (s?: string) => { if (!s || !/\d/.test(s)) return undefined; const n = Number(s.replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : undefined; };
const empty = (): Result => ({ amountsRight: 0, expectedRows: 0, missed: 0, invented: 0, totalsRight: 0, pages: 0 });
const totals = new Map<string, Result>();
function add(reader: string, variant: string, kind: FreightPage['kind'], result: Result) {
  for (const key of [`${reader} | ${variant} | all types`, `${reader} | ${variant} | ${kind}`]) {
    const a = totals.get(key) ?? empty();
    for (const k of Object.keys(a) as (keyof Result)[]) a[k] += result[k];
    totals.set(key, a);
  }
}
function plain(items: PlacedText[]): string {
  const lines = new Map<number, PlacedText[]>();
  for (const item of items) { const y = Math.round(item.y / 3) * 3; lines.set(y, [...(lines.get(y) ?? []), item]); }
  return [...lines.entries()].sort(([a], [b]) => a - b).map(([, words]) => words.sort((a, b) => a.x - b.x).map(w => w.s).join(' ')).join('\n');
}
function ocr(path: string): PlacedPage {
  const [width] = execFileSync('identify', ['-format','%w %h',path], args).trim().split(' ').map(Number);
  const tsv = execFileSync('tesseract', [path,'stdout','-l','eng','--psm','6','tsv'], { ...args, env: { ...process.env, OMP_THREAD_LIMIT: '1' }, stdio: ['ignore','pipe','ignore'] });
  const items: PlacedText[] = [];
  const grouped = new Map<string, PlacedText[]>();
  for (const line of tsv.split('\n').slice(1)) {
    const c = line.split('\t');
    if (c.length < 12 || !c[11]?.trim()) continue;
    const [x,y,w,h] = c.slice(6,10).map(Number), conf = Number(c[10]);
    if (![x,y,w,h,conf,width].every(Number.isFinite) || width <= 0 || conf < 0) continue;
    const scale = 595 / width;
    const item = { s: c[11], x: x * scale, y: (y + h) * scale, w: w * scale, h: h * scale, conf: conf / 100 };
    items.push(item);
    const key = c.slice(1, 5).join(':');
    grouped.set(key, [...(grouped.get(key) ?? []), item]);
  }
  // OCR words on one line can have different bounding-box bottoms; keep the line together.
  for (const words of grouped.values()) { const baseline = Math.max(...words.map(w => w.y)); for (const word of words) word.y = baseline; }
  return { page: 1, via: 'ocr', items };
}
function score(page: FreightPage, variant: string, placed: PlacedPage) {
  const words = plain(placed.items), reading = readDocument(words, { via: placed.via });
  add('Document rule reader', variant, page.kind, scorePage(page, reading.lines, numeric(reading.fields.find(f => f.key === 'total')?.value)));
  const file = readInvoicePdf(`${page.id}.pdf`, [placed]);
  const inv = file.invoices[0];
  // Keep even an unreadable amount as an unmatched returned row; do not hide extra rows.
  const lines: ReadRow[] = (inv?.lines ?? []).map(l => ({ description: l.cells.charge ?? '', amount: numeric(l.cells.amount) ?? NaN }));
  add('Prospect invoice reader', variant, page.kind, scorePage(page, lines, numeric(inv?.head.total)));
}
const pages = freightPages(1370).slice(0, limit);
writeFileSync(join(out, 'answer-key.json'), JSON.stringify({ simulated: true, note: 'MADE UP - no real documents', seed: 1370, pages: pages.map(({ pdf: _pdf, ...key }) => key) }, null, 2));
for (const [i, page] of pages.entries()) {
  const pdf = join(out, `${page.id}-clean.pdf`), raw = join(out, `${page.id}-raw`), scan = join(out, `${page.id}-poor-scan.png`), photo = join(out, `${page.id}-phone.jpg`);
  writeFileSync(pdf, page.pdf);
  const placed = (await placedPages(page.pdf))[0];
  score(page, 'clean PDF', placed);
  execFileSync('pdftoppm', ['-f','1','-l','1','-singlefile','-png','-r','110',pdf,raw], { stdio: 'ignore' });
  execFileSync('convert', [`${raw}.png`,'-colorspace','Gray','-resize','70%','-blur','0x0.6','-rotate','0.5',scan], { stdio: 'ignore' });
  execFileSync('convert', [`${raw}.png`,'-background','#c7b6a2','-rotate','-2','-bordercolor','#c7b6a2','-border','30','-quality','65',photo], { stdio: 'ignore' });
  unlinkSync(`${raw}.png`);
  score(page, 'poor scan', ocr(scan));
  score(page, 'phone photo', ocr(photo));
  if ((i + 1) % 10 === 0) console.log(`Scored ${i + 1}/${pages.length} made-up pages in all three forms.`);
}
console.log(`\nMADE UP / SIMULATED. ${pages.length} pages, each in three forms. No live model was called.`);
for (const [name, n] of totals) console.log(`${name}: amounts right ${n.amountsRight}/${n.expectedRows}; rows missed ${n.missed}; rows invented ${n.invented}; invoice totals right ${n.totalsRight}/${n.pages}. Made-up pages flatter every reader.`);
console.log(`Files and answer-key.json: ${out}`);
