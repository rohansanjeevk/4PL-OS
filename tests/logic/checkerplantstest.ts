// The kinds of fault that began as held-out ones (#1189, kernel/checkerplants.ts): most are caught now, and the ones the rules
// still miss are named here, so that a change in either direction is seen.
import { ok, done } from './_ok';
import { runTrial } from '../../src/kernel/checkertrial';
import { MORE_PLANTS } from '../../src/kernel/checkerplants';

const r = runTrial([31, 32], Date.UTC(2026, 11, 3, 9), MORE_PLANTS, 4);
const never = r.byPlant.filter((p) => p.caught.n && !p.caught.k).map((p) => p.id);
ok('every kind finds a case', r.byPlant.every((p) => p.caught.n > 0), r.byPlant.filter((p) => !p.caught.n).map((p) => p.id).join());
ok('a made-up reason, and a second message that brings the proof for a step already posted, get past the rules', never.join() === 'reason-made-up,posted-by-other-message', never.join());
done();
