// The sandbox's walls (#487, #1388): what module code can still reach once it runs. Run with a stand-in worker laid out
// as the browser's is (_worker.ts); tests/browser/yourapps.spec.ts tries the same in Chromium.
import { ok, done } from './_ok';
import { installWorker, reached } from './_worker';
import { runModule, usesDynamicImport } from '../../src/kernel/sandbox';

installWorker();
const run = (body: string, input: unknown = 1, ms = 3000, max?: number) => runModule<unknown>(`function f(x) { ${body} }`, 'f', [input], ms, max);
const value = async (body: string) => {
  const r = await run(body);
  return r.ok && r.out?.[0].ok ? r.out[0].v : `ERR ${r.error ?? JSON.stringify(r.out)}`;
};

ok('ordinary code runs', (await value('return [x + 1, new Date(0).toISOString(), [3, 1, 2].sort().join("")]') as unknown[]).join() === '2,1970-01-01T00:00:00.000Z,123');
ok('several inputs, and an error in one does not stop the rest', JSON.stringify((await runModule('function f(x) { if (x === 2) throw new Error("two"); return x; }', 'f', [1, 2, 3])).out) === '[{"ok":true,"v":1},{"ok":false,"e":"two"},{"ok":true,"v":3}]');
ok('nothing returned reads as null', (await value('')) === null);
ok('writing to the console is harmless', (await value('console.log(x); return 1')) === 1);

for (const n of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'indexedDB', 'caches', 'navigator', 'BroadcastChannel', 'Worker', 'importScripts', 'postMessage', 'setTimeout', 'eval', 'Function', 'FontFace', 'fonts', 'location', 'close', 'self', 'addEventListener', 'SomethingNew'])
  ok(`${n} is gone`, (await value(`return typeof ${n === 'eval' ? 'globalThis.eval' : n}`)) === 'undefined', String(await value(`return typeof globalThis.${n}`)));

// the ways round: the objects the global object inherits from, and code made from text
ok(
  'nothing is left on what the global object inherits from',
  (await value('var out = []; for (var o = Object.getPrototypeOf(globalThis); o && o !== Object.prototype; o = Object.getPrototypeOf(o)) Object.getOwnPropertyNames(o).forEach(function (n) { if (o[n] !== undefined) out.push(n); }); return out.join()')) === '',
);
ok('no function can be made from text', (await value('return [function () {}, async function () {}, function* () {}, async function* () {}, (class {}), Object, "".slice].map(function (g) { return typeof g.constructor; }).join()')) === Array(7).fill('undefined').join());
ok('nothing was reached in all of that', reached.length === 0, reached.join());

for (const c of ['import("x")', 'import ("x")', 'import/* a */("x")', 'import// a\n("x")', 'import.source("x")', 'import . defer("x")']) ok(`refused: ${JSON.stringify(c)}`, usesDynamicImport(c) && !(await run(`return ${c}`)).ok);
for (const c of ['var important = 1', '"Air import. Held at the port"', 'x.imports(1)']) ok(`allowed: ${c}`, !usesDynamicImport(c));

// time and size
const t0 = Date.now();
const hung = await run('while (true) {}', 1, 400);
ok('code that never ends is stopped', !hung.ok && /Timed out/.test(hung.error ?? '') && Date.now() - t0 < 3000, hung.error);
const top = await runModule('while (true) {}\nfunction f() { return 1; }', 'f', [1], 400);
ok('also outside the function', !top.ok && /Timed out/.test(top.error ?? ''));
const big = await run('return "x".repeat(5000)', 1, 3000, 1000);
ok('an answer that is too big is not sent', !big.ok && /more than the sandbox allows/.test(big.error ?? ''), big.error);

// a module cannot speak for the sandbox, whatever it changes in the language first
const forged = await runModule<unknown>('JSON.stringify = function () { return "9".repeat(1e6); }; String.prototype.slice = function () { return "forged"; }; Array.prototype.join = null; function f() { throw new Error("real"); }', 'f', [1], 3000, 1000);
ok('changing JSON or String changes nothing the sandbox sends', JSON.stringify(forged.out) === '[{"ok":false,"e":"real"}]', JSON.stringify(forged));
const twice = await runModule<unknown>('__run(function () { return "mine"; }); function f() { return "f"; }', 'f', [1]);
ok('code that calls the sandbox itself only names its own function', twice.ok && twice.out?.[0].ok === true, JSON.stringify(twice));
const broken = await runModule('function f( {', 'f', [1]);
ok('code that does not parse says so', !broken.ok && /Code error/.test(broken.error ?? ''), broken.error);
const missing = await runModule('var a = 1;', 'f', [1]);
ok('a missing function says so', !missing.ok && /does not define function f/.test(missing.error ?? ''), missing.error);
done();
