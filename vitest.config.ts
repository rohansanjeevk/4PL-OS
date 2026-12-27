// Unit tests: every file in tests/logic that imports the shared ok() helper is an asserting check.
// The other files there are diagnostics that only print; they run with `pnpm check <name>`.
import path from 'node:path';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const dir = path.resolve(import.meta.dirname, 'tests/logic');
const asserting = readdirSync(dir)
  .filter((f) => f.endsWith('.ts') && !f.startsWith('_'))
  .filter((f) => /from\s+['"]\.\/_ok(?:\.ts)?['"]/.test(readFileSync(path.join(dir, f), 'utf8')))
  .map((f) => `tests/logic/${f}`);

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  test: {
    include: asserting,
    environment: 'node',
    globals: true,
    testTimeout: 30_000,
    // `CLOCK_AT=2027-03-01 pnpm test` runs every test with the one clock set to that day (#1378)
    setupFiles: process.env.CLOCK_AT ? ['tests/logic/_clockenv.ts'] : [],
  },
});
