// Runs the whole unit suite with the clock set (#1378): `CLOCK_AT=2027-03-01 pnpm test`. vitest.config.ts loads
// this before each test file only when CLOCK_AT is given. A file that imports `./_clock` pins its own date after.
import { pinClock } from './_pin';

const at = Date.parse(process.env.CLOCK_AT ?? '');
if (!Number.isFinite(at)) throw new Error(`CLOCK_AT is not a date: ${process.env.CLOCK_AT}`);
pinClock(at);
