// The sentence model for search by meaning (#315), loaded only when a person asks for it: ONNX Runtime Web (its
// WebAssembly build, single-threaded) and the int8 all-MiniLM-L6-v2 model with its vocabulary, all from files in
// the page's own folder (scripts/vendor.mjs copies them there at build time). Nothing is fetched from a model hub or
// a CDN: every path is set here explicitly, and the runtime is never given a model name it could look up.
//
// No bundler touches the runtime: it is loaded as a classic script, which sets window.ort, as the file published
// for that use expects. The types come from the package.
import type * as Ort from 'onnxruntime-web';
import { batchInputs, meanPool, parseVocab, type Vocab } from './meaning';

type OrtLib = typeof Ort;

/** Where each file is served, relative to the page; scripts/vendor.mjs writes the same paths. */
export const MODEL_PATHS = {
  ort: 'vendor/onnx/ort.wasm.min.js',
  ortGlue: 'vendor/onnx/ort-wasm-simd-threaded.mjs',
  ortWasm: 'vendor/onnx/ort-wasm-simd-threaded.wasm',
  model: 'vendor/minilm/all-MiniLM-L6-v2-int8.onnx.wasm', // the ONNX file under a name the artifact service serves (#326)
  vocab: 'vendor/minilm/vocab.txt',
} as const;
export const MODEL_NAME = 'all-MiniLM-L6-v2 (int8)';
export const MODEL_MB = 38; // the model (22 MB) and the runtime (15 MB), downloaded once
export const DIM = 384;

const at = (path: string) => new URL(path, document.baseURI).href;

function script(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => {
      s.remove();
      reject(new Error(`Couldn’t load ${src.split('/').pop()} from the page’s folder.`));
    };
    document.head.appendChild(s);
  });
}

export interface Embedder {
  embed(texts: string[]): Promise<Float32Array[]>;
  ms: number; // time to load
}

let loading: Promise<Embedder> | null = null;
/** Loads the runtime, the vocabulary and the model once; later calls share the same instance. */
export function loadEmbedder(onStep?: (s: string) => void): Promise<Embedder> {
  if (loading) return loading;
  loading = (async () => {
    const t0 = performance.now();
    const w = window as unknown as { ort?: OrtLib };
    onStep?.('Loading the runtime…');
    if (!w.ort) await script(at(MODEL_PATHS.ort));
    const ort = w.ort;
    if (!ort) throw new Error('ONNX Runtime failed to load.');
    // the page's own folder for the WebAssembly files, never the runtime's default location
    ort.env.wasm.wasmPaths = { mjs: at(MODEL_PATHS.ortGlue), wasm: at(MODEL_PATHS.ortWasm) };
    ort.env.wasm.numThreads = 1; // the artifact is not cross-origin isolated, so no shared memory for threads
    ort.env.wasm.proxy = false;
    onStep?.('Loading the vocabulary…');
    const vr = await fetch(at(MODEL_PATHS.vocab));
    if (!vr.ok) throw new Error('Couldn’t load the vocabulary from the page’s folder.');
    const vocab: Vocab = parseVocab(await vr.text());
    onStep?.('Loading the model (22 MB)…');
    const mr = await fetch(at(MODEL_PATHS.model));
    if (!mr.ok) throw new Error('Couldn’t load the model from the page’s folder.');
    const bytes = new Uint8Array(await mr.arrayBuffer());
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    const out = session.outputNames[0];
    const run = async (texts: string[]) => {
      const b = batchInputs(texts, vocab);
      const n = texts.length;
      const feeds: Record<string, Ort.Tensor> = {
        input_ids: new ort.Tensor('int64', b.ids, [n, b.len]),
        attention_mask: new ort.Tensor('int64', b.mask, [n, b.len]),
      };
      if (session.inputNames.includes('token_type_ids')) feeds.token_type_ids = new ort.Tensor('int64', b.types, [n, b.len]);
      const r = await session.run(feeds);
      return meanPool(r[out].data as Float32Array, n, b.len, DIM, b.lengths);
    };
    // one run at a time on the session: a second search waits for the first instead of running beside it
    let queue: Promise<unknown> = Promise.resolve();
    const serial = <T,>(f: () => Promise<T>): Promise<T> => {
      const p = queue.then(f, f);
      queue = p.catch(() => undefined);
      return p;
    };
    return {
      ms: Math.round(performance.now() - t0),
      // texts of about the same length go together, so little padding enters a batch
      embed: (texts: string[]) => serial(async () => {
        const order = texts.map((t, i) => [t.length, i] as const).sort((a, b) => a[0] - b[0]);
        const res: Float32Array[] = new Array(texts.length);
        for (let i = 0; i < order.length; i += 16) {
          const part = order.slice(i, i + 16);
          const vs = await run(part.map(([, j]) => texts[j]));
          part.forEach(([, j], k) => (res[j] = vs[k]));
          await new Promise((r) => setTimeout(r, 0)); // let the page breathe between batches
        }
        return res;
      }),
    };
  })();
  loading.catch(() => (loading = null));
  return loading;
}
