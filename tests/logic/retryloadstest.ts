// The artifact's on-demand loads can be tried again after one that failed (#2205, scripts/retry-loads.mjs).
import { loadIds, retryable } from '../../scripts/retry-loads.mjs';
import { ok, done } from './_ok';

const ids = loadIds('<html><script type=importmap>{"imports":{"a1":"./xlsx.f3.js","b2":"./Orders.1.js","c3":"./Radar.2.js"}}</script>');
ok('the files are read from the import map', [...ids].join() === 'a1,b2,c3' && !loadIds('<html>').size);
const one = 'e.exports=import("a1").then(()=>t("lib"))';
const more = 'e.exports=Promise.all([t("css")(import.meta.resolve("zz")),import("b2"),import("c3")]).then(()=>t("lib"))';
ok('a file alone, and several with their stylesheet, are both understood', retryable(one, ids).found === 1 && retryable(more, ids).found === 1 && retryable(`r("m",function(e,r){${one}}),r("n",function(e,r){${more}})`, ids).found === 2);
ok('a script with no such load is left as it is', retryable('import("https://elsewhere/x.js");f()', ids).code === 'import("https://elsewhere/x.js");f()');
const stops = (code: string) => { try { retryable(code, ids); return ''; } catch (e) { return (e as Error).message; } };
ok('a load in another shape stops the build', /2 files are asked for, 1 of them/.test(stops(`${one};var x=import("b2")`)) && /1 files are asked for, 0/.test(stops('e.exports=import("a1").then(m=>m)')), stops(`${one};var x=import("b2")`));
ok('so does running it twice', /already has/.test(stops(retryable(one, ids).code)));

/** Runs a load as the page would, failing the first `bad` times. */
function page(bad: number) {
  let asked = 0;
  const load = () => (++asked <= bad ? Promise.reject(new Error('gone')) : Promise.resolve());
  const m = { exports: null as unknown as Promise<string> };
  new Function('e', 'load', 't', retryable(one, ids).code.replace('import("a1")', 'load()'))(m, load, (x: string) => x);
  const atStart = asked;
  const use = async () => { try { return await m.exports; } catch (x) { return (x as Error).message; } };
  return { m, use, atStart, asked: () => asked };
}
const bad = page(1);
ok('it starts when it did before: once, as the module runs', bad.atStart === 1);
ok('the first use says it failed', (await bad.use()) === 'gone' && bad.asked() === 1, String(bad.asked()));
ok('the next use tries again', (await bad.use()) === 'lib' && bad.asked() === 2, String(bad.asked()));
ok('and one that succeeded is kept', (await bad.use()) === 'lib' && bad.asked() === 2, String(bad.asked()));
const good = page(0);
await Promise.all([good.use(), good.use(), good.m.exports.then((x) => x), good.m.exports.finally(() => undefined)]);
ok('one that works the first time runs once, however many wait for it', good.asked() === 1, String(good.asked()));
const gone = page(1);
ok('catch works on it as on a promise', (await gone.m.exports.catch((e: Error) => e.message)) === 'gone');
done();
