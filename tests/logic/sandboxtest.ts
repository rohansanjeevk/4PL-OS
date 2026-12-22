// The code sandbox refusal (#1028): module code runs in a Worker with no network, and
// dynamic import() — the one way back to loading code the prelude cannot remove — is
// refused before any Worker is made. Running module code itself needs a browser Worker,
// so only the refusal is checked here.
import { ok, done } from './_ok';
import { runModule, usesDynamicImport } from '../../src/kernel/sandbox';

// usesDynamicImport: the call itself, however it is spaced
ok('a dynamic import is spotted', usesDynamicImport('async function f() { return import("x"); }'));
ok('a dynamic import with a space before the bracket is spotted',
  usesDynamicImport('const m = await import ("x");'));
ok('a dynamic import split over lines is spotted',
  usesDynamicImport('const m = await import\n  ("x");'));

// …and nothing that merely looks like it
ok('a static import is not a dynamic import',
  !usesDynamicImport("import { x } from './y';\nfunction f() { return x; }"));
ok('a longer name containing import is not flagged',
  !usesDynamicImport('function important(x) { return x; }\nimportant(1);'));
ok('a name ending in import is not flagged', !usesDynamicImport('reimport(x);'));
ok('plain module code is not flagged',
  !usesDynamicImport('function predictDelayH(f) { return f.etaDriftH > 4 ? 2 : 0; }'));
ok('empty code is not flagged', !usesDynamicImport(''));

// runModule refuses before making a Worker, so this runs without a browser
const refused = await runModule('async function f() { return import("x"); }', 'f', [1]);
ok('runModule refuses code that uses dynamic import',
  refused.ok === false && refused.out === undefined);
ok('the refusal names import() and spends no time on it',
  (refused.error ?? '').includes('import() is not allowed in the sandbox') && refused.ms === 0);
const refusedSpaced = await runModule('function f() { return import ("x"); }', 'f', [1], 50);
ok('the spaced form is refused the same way',
  refusedSpaced.ok === false && (refusedSpaced.error ?? '').includes('import() is not allowed'));

done();
