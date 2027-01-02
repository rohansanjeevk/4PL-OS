// The artifact's loads of the Excel library can be tried again after one that failed (#2205, scripts/retry-excel.mjs).
import { excelIds, retryable } from '../../scripts/retry-excel.mjs';
import { ok, done } from './_ok';

ok('the library is found in the import map, and its worker copy or another file is not', excelIds('<html><script type=importmap>{"imports":{"a1":"./xlsx.f3.js","b2":"./Orders.1.js"}}</script>').join() === 'a1' && !excelIds('<html>').length);
const built = 'r("m",function(e,r){e.exports=import("a1").then(()=>t("lib"))}),r("n",function(e,r){e.exports=import("b2").then(()=>t("other"))})';
const r = retryable(built, ['a1']);
ok('only its loads change', r.found === 1 && r.code.includes('e.exports=import("b2").then(()=>t("other"))') && !r.code.includes('e.exports=import("a1")'));

// run as the page would: the first try fails, the next works, and then it is not asked for again
let asked = 0;
const load = () => (++asked === 1 ? Promise.reject(new Error('gone')) : Promise.resolve());
const m = { exports: null as unknown as PromiseLike<string> };
const body = retryable('e.exports=import("a1").then(()=>t("lib"))', ['a1']).code.replace('import("a1")', 'load()');
new Function('e', 'load', 't', body)(m, load, (x: string) => x);
const use = async () => { try { return await m.exports; } catch (x) { return (x as Error).message; } };
ok('the first use says it failed', (await use()) === 'gone' && asked === 1, String(asked));
ok('the next use tries again', (await use()) === 'lib' && asked === 2, String(asked));
ok('and one that succeeded is kept', (await use()) === 'lib' && asked === 2, String(asked));
done();
