// Getting the text out of a file in the browser (#314): the text layer of a PDF through PDF.js, and OCR of scans
// and photos through Tesseract. Both load only when a document is read, from files in the page's own folder
// (scripts/vendor.mjs copies them there at build time); neither is fetched from a CDN. Their default paths
// point at CDNs, so every path is set here explicitly.
//
// No bundler touches these files: PDF.js is loaded as a module script and Tesseract as a classic script, as
// the files they publish expect, and each sets its global. The types come from the packages.
import type * as PdfJs from 'pdfjs-dist';
import type TesseractNs from 'tesseract.js';
import type { OcrWord, ReadVia } from './docread';

type PdfLib = typeof PdfJs;
type TesseractLib = typeof TesseractNs;

/** Where each file is served, relative to the page; scripts/vendor.mjs writes the same paths. */
export const VENDOR_PATHS = {
  pdf: 'vendor/pdfjs/pdf.min.mjs',
  pdfWorker: 'vendor/pdfjs/pdf.worker.min.mjs',
  tesseract: 'vendor/tesseract/tesseract.min.js',
  // a small starter for worker.min.js: the model is published as eng.traineddata.gz.wasm (the artifact service refuses
  // .gz files, #326) and the starter sends Tesseract's request for the .gz name there
  tesseractWorker: 'vendor/tesseract/worker-start.js',
  // the loader fetches its .wasm (same name) from beside it; the worker runs from its own file, so the path resolves there.
  // Only the SIMD core ships (#355): the non-SIMD one would put the folder over the 64 MiB publish limit, so a browser
  // without WebAssembly SIMD cannot OCR (a PDF's text layer still reads) and is told to enter the details by hand
  coreSimd: 'vendor/tesseract/tesseract-core-simd-lstm.js',
  lang: 'vendor/tesseract', // eng.traineddata.gz.wasm inside (requested as eng.traineddata.gz)
} as const;

/** Absolute, because the Tesseract worker resolves paths against its own address. */
const at = (path: string) => new URL(path, document.baseURI).href;

function script(src: string, module: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    if (module) s.type = 'module';
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => {
      s.remove();
      reject(new Error(`Couldn’t load ${src.split('/').pop()} from the page’s folder.`));
    };
    document.head.appendChild(s);
  });
}

// ---------- PDF.js ----------
let pdfPromise: Promise<PdfLib> | null = null;
export function loadPdfJs(): Promise<PdfLib> {
  if (pdfPromise) return pdfPromise;
  pdfPromise = (async () => {
    const w = window as unknown as { pdfjsLib?: PdfLib };
    if (!w.pdfjsLib) await script(at(VENDOR_PATHS.pdf), true); // the module sets globalThis.pdfjsLib
    const lib = w.pdfjsLib;
    if (!lib) throw new Error('PDF.js failed to load.');
    lib.GlobalWorkerOptions.workerSrc = at(VENDOR_PATHS.pdfWorker);
    return lib;
  })();
  pdfPromise.catch(() => (pdfPromise = null));
  return pdfPromise;
}

/** A PDF's text layer (up to 8 pages), or its pages rendered as images when it is a scan. */
export async function readPdf(file: Blob, onStep?: (s: string) => void): Promise<{ text: string; images: Blob[] }> {
  onStep?.('Opening PDF…');
  const lib = await loadPdfJs();
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: true });
  const doc = await task.promise;
  try {
    const pages = Math.min(doc.numPages, 8);
    let text = '';
    for (let i = 1; i <= pages; i++) {
      onStep?.(`Reading page ${i} of ${pages}…`);
      const p = await doc.getPage(i);
      const tc = await p.getTextContent();
      // keep the page's lines: an item that ends a line carries hasEOL
      text += tc.items.map((x) => ('str' in x ? x.str + (x.hasEOL ? '\n' : ' ') : '')).join('') + '\n\n';
    }
    if (text.replace(/\s/g, '').length > 80) return { text, images: [] };
    const images: Blob[] = [];
    for (let i = 1; i <= Math.min(pages, 4); i++) {
      onStep?.(`Rendering scanned page ${i}…`);
      const p = await doc.getPage(i);
      const vp = p.getViewport({ scale: 2 });
      const c = document.createElement('canvas');
      c.width = vp.width;
      c.height = vp.height;
      await p.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp }).promise;
      const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
      if (b) images.push(b);
    }
    return { text: '', images };
  } finally {
    void task.destroy();
  }
}

// ---------- Tesseract ----------
// The tiny module wasm-feature-detect uses to test for WebAssembly SIMD.
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
/** Whether this browser runs WebAssembly SIMD, which the only OCR core shipped needs (#355). */
export function hasSimd(): boolean {
  try {
    return typeof WebAssembly === 'object' && WebAssembly.validate(SIMD_PROBE);
  } catch {
    return false;
  }
}
/** The check OCR uses; a test replaces `simd` to act as a browser without SIMD. */
export const ocrSupport = { simd: hasSimd };

export const NO_OCR_MESSAGE = 'Reading scanned documents needs a newer browser; enter the details by hand.';
/** OCR cannot run in this browser (no WebAssembly SIMD). The screen offers manual entry instead. */
export class OcrUnavailable extends Error {
  constructor() {
    super(NO_OCR_MESSAGE);
    this.name = 'OcrUnavailable';
  }
}

let tessPromise: Promise<TesseractLib> | null = null;
function loadTesseract(): Promise<TesseractLib> {
  if (tessPromise) return tessPromise;
  tessPromise = (async () => {
    const w = window as unknown as { Tesseract?: TesseractLib };
    if (!w.Tesseract) await script(at(VENDOR_PATHS.tesseract), false);
    if (!w.Tesseract) throw new Error('Tesseract failed to load.');
    return w.Tesseract;
  })();
  tessPromise.catch(() => (tessPromise = null));
  return tessPromise;
}

export interface OcrResult {
  text: string;
  words: OcrWord[];
  /** mean word confidence, 0 to 1 */
  confidence: number;
}

/** OCR of one or more images (English, the LSTM engine). Each image is a page, in order. */
export async function ocr(images: (Blob | HTMLCanvasElement)[], onStep?: (s: string) => void): Promise<OcrResult> {
  // checked before anything loads, so no core is requested (and none is fetched from a CDN) when it cannot run
  if (!ocrSupport.simd()) throw new OcrUnavailable();
  onStep?.('Loading the text reader…');
  const T = await loadTesseract();
  const worker = await T.createWorker('eng', T.OEM.LSTM_ONLY, {
    workerPath: at(VENDOR_PATHS.tesseractWorker),
    corePath: at(VENDOR_PATHS.coreSimd), // a .js file, so Tesseract loads it as given and never picks a core of its own
    langPath: at(VENDOR_PATHS.lang),
    gzip: true,
    workerBlobURL: false,
    cacheMethod: 'none',
    logger: (m) => {
      if (m.status === 'recognizing text') onStep?.(`Reading the text… ${Math.round(m.progress * 100)}%`);
    },
  });
  try {
    let text = '';
    const words: OcrWord[] = [];
    for (let i = 0; i < images.length; i++) {
      onStep?.(images.length > 1 ? `Reading page ${i + 1} of ${images.length}…` : 'Reading the text…');
      const { data } = await worker.recognize(images[i], {}, { text: true, blocks: true });
      text += data.text + '\n\n';
      for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) for (const w of l.words) words.push({ text: w.text, confidence: w.confidence });
    }
    const confidence = words.length ? words.reduce((a, w) => a + w.confidence, 0) / words.length / 100 : 0;
    return { text, words, confidence: Math.round(confidence * 100) / 100 };
  } finally {
    await worker.terminate();
  }
}

export interface ScanResult {
  text: string;
  via: ReadVia;
  words?: OcrWord[];
  ocrConfidence?: number;
}

/** The text of a PDF, a photo or scan, or a text file, by the cheapest way that works. */
export async function scanFile(file: Blob, name: string, onStep?: (s: string) => void): Promise<ScanResult> {
  if (/pdf$/i.test(file.type) || /\.pdf$/i.test(name)) {
    const { text, images } = await readPdf(file, onStep);
    if (text) return { text, via: 'pdf-text' };
    if (!images.length) throw new Error('The PDF has no readable pages.');
    const r = await ocr(images, onStep);
    return { text: r.text, via: 'ocr', words: r.words, ocrConfidence: r.confidence };
  }
  if (/^image\//.test(file.type) || /\.(png|jpe?g|webp|bmp|gif)$/i.test(name)) {
    const r = await ocr([file], onStep);
    return { text: r.text, via: 'ocr', words: r.words, ocrConfidence: r.confidence };
  }
  return { text: await file.text(), via: 'text' };
}

/** Draws sample lines as a scanned page or a phone photo (slightly turned, uneven light, a little noise), for
 *  reading by OCR. Sandbox samples only: the screen checks k.canSimulate before calling. */
export async function sampleImage(lines: string[], look: 'scan' | 'photo'): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = 1240;
  c.height = 160 + lines.length * 54;
  const g = c.getContext('2d')!;
  g.fillStyle = look === 'photo' ? '#efeadf' : '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  if (look === 'photo') {
    const grad = g.createLinearGradient(0, 0, c.width, c.height);
    grad.addColorStop(0, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(0,0,0,0.08)');
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2);
    g.rotate(-0.012);
    g.translate(-c.width / 2, -c.height / 2);
  }
  g.fillStyle = '#1b1b1b';
  g.textBaseline = 'top';
  lines.forEach((l, i) => {
    g.font = i === 0 ? 'bold 36px Arial, Helvetica, sans-serif' : '30px Arial, Helvetica, sans-serif';
    g.fillText(l, 70, 70 + i * 54 + (i ? 20 : 0));
  });
  if (look === 'photo') {
    // a little speckle, from a fixed pattern so the sample reads the same each time
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let i = 0; i < 1400; i++) g.fillRect((i * 7919) % c.width, (i * 104729) % c.height, 2, 2);
  }
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, look === 'photo' ? 'image/jpeg' : 'image/png', 0.9));
  if (!b) throw new Error('The sample could not be drawn.');
  return b;
}
