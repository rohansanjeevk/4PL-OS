import { ok, done } from './_ok';
import { sources } from '../../src/kernel/sources';
const practiceOtm = await sources.practiceOtm.load(); // on demand, so the first screen does not carry it (#2123)
const sample = practiceOtm.otmPracticeSample('sandbox');
ok('sample is visibly simulated', sample.simulated && sample.text.includes('SAMPLE-REF'));
const dtd = practiceOtm.readOtmPractice('sandbox', '<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><Transmission/>', new Map(), 0);
ok('DTD and entities are refused before XML parsing', !!dtd.error && !dtd.events.length);
ok('oversize XML is refused', !!practiceOtm.readOtmPractice('sandbox', 'x'.repeat(1_000_001), new Map(), 0).error);
let denied = 0; try { practiceOtm.otmPracticeSample('live'); } catch { denied++; } try { practiceOtm.readOtmPractice('live', sample.text, new Map(), 0); } catch { denied++; } ok('live workspace is refused', denied === 2);
done();
