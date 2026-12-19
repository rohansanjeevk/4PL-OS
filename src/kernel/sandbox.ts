// Sandbox for self-written code. Each module runs in its own Web Worker built from a blob:
// no DOM, no network (fetch/XHR/WebSocket/importScripts removed, page CSP still applies),
// no access to the database or Claude, and a hard time limit. No eval in the page itself.

export interface RunResult<T> {
  ok: boolean;
  out?: ({ ok: true; v: T } | { ok: false; e: string })[];
  error?: string;
  ms: number;
}

const PRELUDE = `
"use strict";
(function () {
  var block = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker', 'navigator', 'WebTransport', 'RTCPeerConnection', 'Notification'];
  for (var i = 0; i < block.length; i++) {
    try { Object.defineProperty(self, block[i], { value: undefined, configurable: false, writable: false }); }
    catch (e) { try { self[block[i]] = undefined; } catch (e2) {} }
  }
  try { Object.defineProperty(self, 'importScripts', { value: function () { throw new Error('importScripts is disabled in the sandbox'); }, configurable: false, writable: false }); } catch (e) {}
})();
`;

/** Dynamic import() is syntax, so the prelude cannot remove it; module code that uses it is refused (#487). */
export const usesDynamicImport = (code: string) => /\bimport\s*\(/.test(code);

export function runModule<T>(code: string, fn: string, inputs: unknown[], budgetMs = 4000): Promise<RunResult<T>> {
  if (usesDynamicImport(code)) return Promise.resolve({ ok: false, error: 'Code error: import() is not allowed in the sandbox', ms: 0 });
  const src = `${PRELUDE}
${code}
;self.onmessage = function (e) {
  var f = (typeof ${/^[A-Za-z_$][\w$]*$/.test(fn) ? fn : 'undefined'} === 'function') ? ${/^[A-Za-z_$][\w$]*$/.test(fn) ? fn : 'undefined'} : null;
  if (!f) { self.postMessage({ ok: false, error: 'Module does not define function ${fn.replace(/[^\w$]/g, '')}' }); return; }
  var inputs = e.data, out = [];
  for (var i = 0; i < inputs.length; i++) {
    try { var v = f(inputs[i]); out.push({ ok: true, v: v === undefined ? null : JSON.parse(JSON.stringify(v)) }); }
    catch (err) { out.push({ ok: false, e: String(err && err.message || err).slice(0, 200) }); }
  }
  self.postMessage({ ok: true, out: out });
};`;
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
    const done = (r: RunResult<T>) => {
      clearTimeout(timer);
      w.terminate();
      URL.revokeObjectURL(url);
      resolve(r);
    };
    const timer = setTimeout(() => done({ ok: false, error: `Timed out after ${budgetMs} ms`, ms: budgetMs }), budgetMs);
    w.onmessage = (e) => done({ ...(e.data as Omit<RunResult<T>, 'ms'>), ms: performance.now() - t0 });
    w.onerror = (e) => {
      e.preventDefault();
      done({ ok: false, error: `Code error: ${e.message}`, ms: performance.now() - t0 });
    };
    w.postMessage(inputs);
  });
}
