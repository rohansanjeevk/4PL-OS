// Lets the artifact load the Excel library again after a failed try (#2205). Parcel writes each `import('xlsx')` as a module that runs
// once, `exports=import("id").then(…)`, so a load that failed with the connection gone stays failed until the page is reloaded, and
// "press it again" would be untrue. Here that promise is made again at the next use; one that succeeded is kept. Vite needs none of this.
//   node scripts/retry-excel.mjs <folder>     (artifact, after parcel build)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The names Parcel gave the Excel library's file in the page's import map. */
export function excelIds(html) {
  const map = /<script type=["']?importmap["']?>([\s\S]*?)<\/script>/.exec(html);
  return map ? Object.entries(JSON.parse(map[1]).imports).filter(([, file]) => /^\.\/xlsx\.[\w-]+\.js$/.test(file)).map(([id]) => id) : [];
}

/** One built script with its loads of `ids` made repeatable; `found` is how many there were. */
export function retryable(code, ids) {
  let found = 0;
  const out = code.replace(/([\w$]+\.exports)=(import\("([^"]+)"\)\.then\(\(\)=>[\w$]+\("[^"]+"\)\))/g, (all, exports, load, id) => {
    if (!ids.includes(id)) return all;
    found++;
    return `${exports}=(f=>{let p;const g=()=>p||(p=f().catch(e=>{p=0;throw e}));g().catch(()=>{});return{then:(a,b)=>g().then(a,b),catch:b=>g().catch(b),finally:c=>g().finally(c)}})(()=>${load})`;
  });
  return { code: out, found };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  const ids = excelIds(readFileSync(join(dir, 'index.html'), 'utf8'));
  let found = 0;
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const was = readFileSync(join(dir, name), 'utf8');
    if (!ids.some((id) => was.includes(`import("${id}")`))) continue;
    const r = retryable(was, ids);
    // a load in a shape this does not know would quietly stay a load that can't be tried again
    const all = ids.reduce((n, id) => n + was.split(`import("${id}")`).length - 1, 0);
    if (r.found !== all) throw new Error(`${name}: ${all} loads of the Excel library, ${r.found} understood. Parcel writes them another way now: see scripts/retry-excel.mjs.`);
    writeFileSync(join(dir, name), r.code);
    found += r.found;
  }
  if (!found) throw new Error(`${dir}: no load of the Excel library was found. Parcel writes them another way now: see scripts/retry-excel.mjs.`);
  console.log(`retry-excel: ${found} loads of the Excel library can be tried again`);
}
