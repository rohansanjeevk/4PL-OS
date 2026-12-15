// The one assertion helper for the asserting checks in tests/logic.
// A file that imports it runs two ways, unchanged:
//   pnpm test               -> under Vitest, each ok() is a test (vitest.config.ts picks up every file that imports this)
//   pnpm check <name>       -> as a plain script that prints ok/FAIL lines; call done() at the end for the exit code
type TestFn = (name: string, fn: () => void) => void;
const vitestTest = (globalThis as { test?: TestFn }).test;
let fails = 0;

export const ok = (name: string, cond: boolean, extra = '') => {
  if (vitestTest) {
    vitestTest(name, () => {
      if (!cond) throw new Error(`Failed: ${name}${extra ? ` | ${extra}` : ''}`);
    });
    return;
  }
  if (!cond) fails++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` | ${extra}` : ''}`);
};

/** Ends a check run as a script. Does nothing under Vitest. */
export const done = () => {
  if (vitestTest) return;
  console.log(fails ? `\n${fails} FAILED` : '\nall passed');
  process.exit(fails ? 1 : 0);
};
