import { ok, done } from './_ok';
import { PRACTICE_READERS, runPracticeReader } from '../../src/kernel/practicereaders';

const info = PRACTICE_READERS.find((r) => r.id === 'ulip');
ok('the ULIP-style panel labels the made-up format and does not claim a real specification', !!info?.simulated && info.reads.includes('Invented') && info.reads.includes('not a ULIP specification'));
const run = await runPracticeReader('ulip', 'sandbox');
ok('the invented sample shows the expected pickup for a practice shipment, not a posted event', run.candidates.length === 1 && run.candidates[0].includes('Milestone PICKED_UP at INNSA') && run.candidates[0].includes('simulated, not posted') && run.refused.length === 0);
ok('a deliberately unmatched consignment is explained rather than guessed', run.brokenRefused.length === 1 && run.brokenRefused[0].includes('uniquely match a simulated shipment'));
const live = await runPracticeReader('ulip', 'live');
ok('live workspace has no simulated candidate', live.candidates.length === 0 && live.refused.some((r) => r.includes('sandbox')));
done();
