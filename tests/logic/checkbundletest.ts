// The bundle checker (#966): scripts/check-bundle.mjs decides whether a built folder can be published as the
// artifact. Its pieces (bundle limit, bundle hosts, vendor list, publish plan) are tested; this runs the checker
// itself on temporary folders, one publishable and the rest broken one way each.
import { ok, done } from './_ok';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIRST_SCREEN_BUDGET } from '../../scripts/bundle-limit.mjs';
import { VENDOR } from '../../scripts/vendor.mjs';

const script = fileURLToPath(new URL('../../scripts/check-bundle.mjs', import.meta.url));

// A minimal publishable folder: index loading a relative script, that script naming a hashed chunk that is
// present, and every vendored reader file in place (empty — the checker only asks that they exist).
const bundle = (change: (dir: string) => void = () => {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'check-bundle-'));
  const put = (name: string, text = '') => {
    mkdirSync(join(dir, dirname(name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  };
  put('index.html', '<!doctype html><html><head><script src="./app.js"></script></head><body>hi</body></html>');
  put('app.js', 'const chunk = "chunk.12345678.js";\n');
  put('chunk.12345678.js', 'export {};\n');
  for (const [to] of VENDOR) put(to);
  change(dir);
  const run = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
  return { code: run.status, out: `${run.stdout}${run.stderr}` };
};
const putIn = (dir: string, name: string, text = '') => {
  mkdirSync(join(dir, dirname(name)), { recursive: true });
  writeFileSync(join(dir, name), text);
};

const good = bundle();
ok('a publishable folder passes and says so', good.code === 0 && good.out.includes('is ready to publish'), good.out);

const noIndex = bundle((dir) => putIn(dir, 'index.html', '<!doctype html><html></html>'));
// (index replaced, not removed: the missing-index path is the empty folder below)
ok('an index with no references still passes', noIndex.code === 0, noIndex.out);

const empty = spawnSync(process.execPath, [script, mkdtempSync(join(tmpdir(), 'check-bundle-empty-'))], { encoding: 'utf8' });
ok('a folder without index.html fails naming it', empty.status === 1 && empty.stderr.includes('index.html not found'));

const unserved = bundle((dir) => putIn(dir, 'model.onnx'));
ok('an unserved extension fails naming the file', unserved.code === 1 && unserved.out.includes('model.onnx') && unserved.out.includes('not served'));

const hidden = bundle((dir) => putIn(dir, '_draft.txt'));
ok('a name starting with _ fails', hidden.code === 1 && hidden.out.includes('_draft.txt') && hidden.out.includes('cannot be published'));

const dotted = bundle((dir) => putIn(dir, 'assets/.keep.txt'));
ok('a path part starting with . fails', dotted.code === 1 && dotted.out.includes('cannot be published'));

const absolute = bundle((dir) =>
  putIn(dir, 'index.html', '<!doctype html><html><head><script src="/app.js"></script></head></html>'),
);
ok('an absolute reference fails as not relative', absolute.code === 1 && absolute.out.includes('/app.js') && absolute.out.includes('not relative'));

const missingRef = bundle((dir) =>
  putIn(dir, 'index.html', '<!doctype html><html><head><script src="./gone.js"></script></head></html>'),
);
ok('a reference to a missing file fails naming it', missingRef.code === 1 && missingRef.out.includes('gone.js') && missingRef.out.includes('not in the folder'));

const missingChunk = bundle((dir) => putIn(dir, 'app.js', 'const chunk = "chunk.87654321.js";\n'));
ok('a hashed chunk named in a script but absent fails', missingChunk.code === 1 && missingChunk.out.includes('chunk.87654321.js'));

const outside = bundle((dir) =>
  putIn(dir, 'index.html', '<!doctype html><html><head><script src="https://evil.example/x.js"></script></head></html>'),
);
ok('a script from an outside host fails naming the host', outside.code === 1 && outside.out.includes('loads from evil.example'));

const outsideInCode = bundle((dir) => putIn(dir, 'app.js', 'el.src = "https://evil.example/x.js";\n'));
ok('a script source set in code to an outside host fails', outsideInCode.code === 1 && outsideInCode.out.includes('loads from evil.example'));

// the first screen's budget (#1044): only what index.html loads counts, not a file that loads later
const heavy = bundle((dir) => putIn(dir, 'app.js', ' '.repeat(FIRST_SCREEN_BUDGET)));
ok('a first screen over its budget fails and says what to do', heavy.code === 1 && heavy.out.includes('before the first screen, over the') && heavy.out.includes('on demand'), heavy.out);
const heavyLater = bundle((dir) => putIn(dir, 'chunk.12345678.js', ' '.repeat(FIRST_SCREEN_BUDGET)));
ok('the same size in a file that loads later passes', heavyLater.code === 0, heavyLater.out);
const nearly = bundle((dir) => putIn(dir, 'app.js', ' '.repeat(FIRST_SCREEN_BUDGET - 1024)));
ok('a first screen just under its budget passes', nearly.code === 0, nearly.out);

const firstVendor = VENDOR[0][0];
const noVendor = bundle((dir) => rmSync(join(dir, firstVendor)));
ok('a missing vendored file fails naming it', noVendor.code === 1 && noVendor.out.includes(firstVendor) && noVendor.out.includes('is missing'));

done();
