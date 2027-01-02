// Lets the artifact ask again for an on-demand file that failed to load (#2205). Parcel writes each `import()` as a module that runs
// once, `exports=import("id").then(…)`, so a file that did not arrive, as with the connection gone for a moment, stays failed until the
// page is reloaded. Here the load is made again at the next use. It starts when it does today, and one that succeeded is never repeated.
// Vite needs none of this. Loads inside background workers are written another way and are left as they are.
//   node scripts/retry-loads.mjs <folder>     (artifact, after parcel build)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ID = '"[^"]+"';
// a script, or a stylesheet that has to be there before it
const ONE = `(?:import\\(${ID}\\)|[\\w$]+\\(${ID}\\)\\(import\\.meta\\.resolve\\(${ID}\\)\\))`;
const LOAD = new RegExp(`(?<![\\w$.])([\\w$]+\\.exports)=((?:${ONE}|Promise\\.all\\(\\[${ONE}(?:,${ONE})*\\]\\))\\.then\\(\\(\\)=>[\\w$]+\\(${ID}\\)\\))`, 'g');
const AGAIN = '$again';
const HELPER = `var ${AGAIN}=f=>{let p;const g=()=>p||(p=f().catch(e=>{p=0;throw e}));g().catch(()=>{});return{then:(a,b)=>g().then(a,b),catch:b=>g().catch(b),finally:c=>g().finally(c)}};`;

/** The names Parcel gave the on-demand files, from the page's import map. */
export function loadIds(html) {
  const map = /<script type=["']?importmap["']?>([\s\S]*?)<\/script>/.exec(html);
  return new Set(map ? Object.keys(JSON.parse(map[1]).imports) : []);
}

const asked = (code, ids) => [...code.matchAll(/\bimport\("([^"]+)"\)/g)].filter((m) => ids.has(m[1])).length;

/** One built script with its loads made repeatable. `found` is how many; it stops at a load in a shape it doesn't know. */
export function retryable(code, ids, name = 'script') {
  const all = asked(code, ids);
  if (!all) return { code, found: 0 };
  if (code.includes(AGAIN)) throw new Error(`${name} already has ${AGAIN}: retry-loads has run on it, or the name is taken.`);
  let found = 0;
  let known = 0;
  const out = code.replace(LOAD, (whole, exports, load) => {
    const n = asked(load, ids);
    if (!n) return whole;
    known += n;
    found++;
    return `${exports}=${AGAIN}(()=>${load})`;
  });
  // one in another shape would quietly stay a load that can't be tried again
  if (known !== all) throw new Error(`${name}: ${all} files are asked for, ${known} of them in a way this knows. Parcel writes its loads another way now: see scripts/retry-loads.mjs.`);
  return { code: HELPER + out, found };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  const ids = loadIds(readFileSync(join(dir, 'index.html'), 'utf8'));
  let [found, files] = [0, 0];
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const r = retryable(readFileSync(join(dir, name), 'utf8'), ids, name);
    if (!r.found) continue;
    writeFileSync(join(dir, name), r.code);
    found += r.found;
    files++;
  }
  if (!found) throw new Error(`${dir}: no on-demand load was found. Parcel writes them another way now: see scripts/retry-loads.mjs.`);
  console.log(`retry-loads: ${found} on-demand loads in ${files} files can be tried again`);
}
