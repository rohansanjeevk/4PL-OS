// The 3D loading plan's glide after a turn runs by the clock, not by the number of frames drawn (#1606).
import { ok, done } from './_ok';
import { glideShare } from '../../src/ui/load3d/glide';

/** What is left of a turn after `ms`, drawn in frames of `frame` milliseconds. */
const left = (ms: number, frame: number) => { let x = 1; for (let t = 0; t < ms - 1e-9; t += frame) x *= 1 - glideShare(frame); return x; };
const fast = left(1000, 1000 / 60);
for (const frame of [1000 / 120, 1000 / 30, 100, 250]) ok(`the same is left after a second in frames of ${Math.round(frame)} ms`, Math.abs(left(1000, frame) - fast) < 1e-9);
ok('after a second hardly anything is left', fast < 0.002, String(fast));
ok('a frame never takes more than what is left, or none', glideShare(1e6) <= 1 && glideShare(0) > 0 && glideShare(-5) > 0);
done();
