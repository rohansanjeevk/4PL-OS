// A stand-in for the browser's Worker, so the sandbox (kernel/sandbox.ts) runs in a unit test with its real code: the
// script gets a fresh global object laid out as a dedicated worker's is, with what the browser adds on the objects it
// inherits from as well as on itself. Every call that would leave the worker is counted in `reached`.
// The same walls are tried in a real browser in tests/browser/yourapps.spec.ts.
import { resolveObjectURL } from 'node:buffer';
import { Worker as NodeWorker } from 'node:worker_threads';

const BOOT = `
const { parentPort, workerData } = require('node:worker_threads');
const vm = require('node:vm');
const ctx = vm.createContext(Object.create(null));
const make = vm.runInContext(\`(function (send, reach) {
  'use strict';
  const listeners = [];
  const target = { addEventListener(t, f) { listeners.push([t, f]); }, removeEventListener() {}, dispatchEvent() {} };
  const own = (n) => function () { reach(n); };
  const scope = Object.create(target);
  Object.defineProperties(scope, {
    fetch: { value: own('fetch'), configurable: true, writable: true, enumerable: true },
    importScripts: { value: own('importScripts'), configurable: true, writable: true },
    setTimeout: { value: own('setTimeout'), configurable: true, writable: true },
    indexedDB: { get() { reach('indexedDB'); return {}; }, configurable: true },
    caches: { get() { reach('caches'); return {}; }, configurable: true },
    navigator: { get() { return { sendBeacon: own('sendBeacon') }; }, configurable: true },
    fonts: { get() { return { add: own('fonts') }; }, configurable: true },
    location: { get() { return { href: 'blob:x' }; }, configurable: true },
    constructor: { value: function WorkerGlobalScope() {}, configurable: true, writable: true },
  });
  const inner = Object.create(scope);
  Object.setPrototypeOf(globalThis, inner);
  for (const n of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'BroadcastChannel', 'Worker', 'FontFace', 'SomethingNew'])
    Object.defineProperty(globalThis, n, { value: class { constructor() { reach(n); } }, configurable: true, writable: true });
  globalThis.self = globalThis;
  globalThis.postMessage = (m) => send(m);
  globalThis.close = () => undefined;
  globalThis.console = { log() {} };
  return (json) => { const data = JSON.parse(json); for (const [t, f] of listeners) if (t === 'message') f({ data }); };
})\`, ctx);
const deliver = make((m) => parentPort.postMessage({ kind: 'message', data: JSON.stringify(m) }), (n) => parentPort.postMessage({ kind: 'reach', n }));
try { vm.runInContext(workerData, ctx); parentPort.postMessage({ kind: 'ready' }); }
catch (e) { parentPort.postMessage({ kind: 'error', message: 'Uncaught ' + String(e && e.message) }); }
parentPort.on('message', (json) => {
  try { deliver(json); } catch (e) { parentPort.postMessage({ kind: 'error', message: 'Uncaught ' + String(e && e.message) }); }
});
`;

export const reached: string[] = [];

class PageWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string; preventDefault: () => void }) => void) | null = null;
  private w: Promise<NodeWorker>;
  private ended = false;
  constructor(url: string) {
    this.w = (async () => {
      const w = new NodeWorker(BOOT, { eval: true, workerData: await resolveObjectURL(url)!.text() });
      w.on('message', (m: { kind: string; data?: string; n?: string; message?: string }) => {
        if (m.kind === 'reach') reached.push(m.n!);
        else if (this.ended) return;
        else if (m.kind === 'message') this.onmessage?.({ data: JSON.parse(m.data!) });
        else if (m.kind === 'error') this.onerror?.({ message: m.message!, preventDefault: () => undefined });
      });
      return w;
    })();
  }
  postMessage(x: unknown) {
    const json = JSON.stringify(x);
    void this.w.then((w) => !this.ended && w.postMessage(json));
  }
  terminate() {
    this.ended = true;
    void this.w.then((w) => w.terminate());
  }
}
/** Puts the stand-in where the page has its Worker. */
export const installWorker = () => void ((globalThis as { Worker?: unknown }).Worker = PageWorker);
