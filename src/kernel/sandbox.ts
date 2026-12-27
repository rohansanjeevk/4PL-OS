// Sandbox for self-written code and small apps (#1388). Each module runs in its own Web Worker built from a blob, which
// keeps the language and nothing the browser adds: no DOM, network, storage, timers or code made from text (page CSP
// still applies), no access to the database or Claude, a hard time limit and a limit on what it sends back. No eval in
// the page itself.

export interface RunResult<T> {
  ok: boolean;
  out?: ({ ok: true; v: T } | { ok: false; e: string })[];
  error?: string;
  ms: number;
}

/** What module code keeps: the language itself and nothing the browser adds. Everything else on the worker's global object
 *  and on every object it inherits from is taken away, by exclusion, so a browser feature added later is closed too (#1388). */
const KEEP = [
  'Object', 'Array', 'String', 'Number', 'Boolean', 'Symbol', 'BigInt', 'Math', 'JSON', 'Date', 'RegExp', 'Intl', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise', 'Proxy', 'Reflect',
  'Error', 'AggregateError', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError',
  'ArrayBuffer', 'DataView', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'encodeURI', 'encodeURIComponent', 'decodeURI', 'decodeURIComponent', 'escape', 'unescape',
  'globalThis', 'undefined', 'NaN', 'Infinity',
];
/** Never left in reach. If one still answers after the clearing, the module is not run at all. */
const MUST_GO = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'RTCPeerConnection', 'indexedDB', 'caches', 'cookieStore', 'BroadcastChannel', 'Worker', 'SharedWorker', 'navigator', 'Notification', 'FontFace', 'fonts', 'importScripts', 'postMessage', 'eval', 'Function', 'WebAssembly', 'setTimeout'];

// `run` is all a module can reach of this: it takes the module's function, once. What it returns goes out as text the
// prelude made itself, after a check of its length, through functions taken before any module code ran.
const PRELUDE = `
"use strict";
(function () {
  var g = self, post = g.postMessage.bind(g), listen = g.addEventListener.bind(g);
  var text = JSON.stringify, str = String, cut = Function.prototype.call.bind(String.prototype.slice);
  var keep = Object.create(null), names = ${JSON.stringify(KEEP)}, gone = ${JSON.stringify(MUST_GO)}, i, j, o, own;
  for (i = 0; i < names.length; i++) keep[names[i]] = true;
  for (o = g; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    own = Object.getOwnPropertyNames(o);
    for (j = 0; j < own.length; j++) {
      if (o === g && (keep[own[j]] || own[j] === 'console')) continue;
      try { Object.defineProperty(o, own[j], { value: undefined, configurable: false, writable: false }); }
      catch (e) { try { delete o[own[j]]; } catch (e2) {} }
    }
  }
  // a module may write to the console; nobody reads it
  Object.defineProperty(g, 'console', { value: Object.freeze({ log: function () {}, info: function () {}, warn: function () {}, error: function () {}, debug: function () {} }), configurable: false, writable: false });
  // code made from text: the constructor behind every kind of function
  var kinds = [function () {}, async function () {}, function* () {}, async function* () {}];
  for (i = 0; i < kinds.length; i++) Object.defineProperty(Object.getPrototypeOf(kinds[i]), 'constructor', { value: undefined, configurable: false, writable: false });
  var open = '';
  for (i = 0; i < gone.length; i++) for (o = g; o; o = Object.getPrototypeOf(o)) if (Object.prototype.hasOwnProperty.call(o, gone[i]) && o[gone[i]] !== undefined) open = gone[i];
  if (kinds[0].constructor !== undefined) open = 'Function';
  var f = null, set = false, ran = false;
  Object.defineProperty(g, '__run', { value: function (x) { if (!set) { set = true; f = open ? null : x; } }, configurable: false, writable: false });
  listen('message', function (e) {
    if (ran) return;
    ran = true;
    if (open) { post({ ok: false, error: 'The sandbox could not be closed (' + open + '), so nothing was run' }); return; }
    if (typeof f !== 'function') { post({ ok: false, error: 'Module does not define function ' + e.data.fn }); return; }
    var inputs = e.data.inputs, n = inputs.length, max = e.data.max, out = '', k, v, s, why;
    for (k = 0; k < n; k++) {
      try { v = f(inputs[k]); s = v === undefined ? 'null' : text(v); if (s === undefined) s = 'null'; s = '{"ok":true,"v":' + s + '}'; }
      catch (err) {
        why = 'It stopped with an error';
        try { why = cut(str(err && err.message || err), 0, 200); } catch (e3) {}
        s = '{"ok":false,"e":' + text(why) + '}';
      }
      out += (k ? ',' : '') + s;
      if (out.length > max) { post({ ok: false, error: 'Returned more than the sandbox allows' }); return; }
    }
    post({ ok: true, json: '[' + out + ']' });
  });
})();
`;

// what may stand between `import` and what follows it: spaces and comments
const GAP = String.raw`(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n\r\u2028\u2029]*[\n\r\u2028\u2029])*`;
const IMPORTS = new RegExp(String.raw`\bimport${GAP}(?:\(|\.${GAP}(?:source|defer)\b)`);
/** Dynamic import() is syntax, so the prelude cannot remove it; module code that uses it is refused (#487), also with a
 *  comment in between and in its newer forms, import.source() and import.defer(). */
export const usesDynamicImport = (code: string) => IMPORTS.test(code);

/** The most a run may send back, in characters: a module cannot freeze the page with the size of its answer. */
const MAX_OUT = 20_000_000;

export function runModule<T>(code: string, fn: string, inputs: unknown[], budgetMs = 4000, maxOut = MAX_OUT): Promise<RunResult<T>> {
  if (usesDynamicImport(code)) return Promise.resolve({ ok: false, error: 'Code error: import() is not allowed in the sandbox', ms: 0 });
  const name = /^[A-Za-z_$][\w$]*$/.test(fn) ? fn : 'undefined';
  const src = `${PRELUDE}
__run((function () {
${code}
;return typeof ${name} === 'function' ? ${name} : null;
})());`;
  const t0 = performance.now();
  return new Promise((resolve) => {
    let w: Worker;
    let url = '';
    try {
      url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      w = new Worker(url);
    } catch (e) {
      resolve({ ok: false, error: `Sandbox unavailable: ${(e as Error)?.message ?? e}`, ms: 0 });
      return;
    }
    const done = (r: Omit<RunResult<T>, 'ms'>, ms = performance.now() - t0) => {
      clearTimeout(timer);
      w.terminate();
      URL.revokeObjectURL(url);
      resolve({ ...r, ms });
    };
    const timer = setTimeout(() => done({ ok: false, error: `Timed out after ${budgetMs} ms` }, budgetMs), budgetMs);
    w.onmessage = (e: MessageEvent<{ ok: boolean; json?: string; error?: string }>) => {
      if (!e.data.ok) return done({ ok: false, error: String(e.data.error) });
      try {
        done({ ok: true, out: JSON.parse(e.data.json ?? '[]') as RunResult<T>['out'] });
      } catch {
        done({ ok: false, error: 'The sandbox sent back something unreadable' });
      }
    };
    w.onerror = (e) => {
      e.preventDefault();
      done({ ok: false, error: `Code error: ${String(e.message).slice(0, 300)}` });
    };
    w.postMessage({ inputs, fn: name, max: maxOut });
  });
}
