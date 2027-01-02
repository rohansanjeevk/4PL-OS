import { ok, done } from './_ok';
import { sampleUlipDuplicate } from '../../src/kernel/ulipduplicatepractice';
const result = await sampleUlipDuplicate('sandbox');
ok('both conflicting sample rows are refused and no milestone is proposed', result.simulated && result.events.length === 0 && result.refused.length === 2 && result.refused.every((r) => r.reason.includes('missing or duplicated')));
ok('refusals retain the original row fields', result.refused[0].field === 'consignments[0]' && result.refused[1].field === 'consignments[1]');
let denied = false;
try { await sampleUlipDuplicate('live'); } catch { denied = true; }
ok('the demonstration refuses the live workspace', denied);
done();
