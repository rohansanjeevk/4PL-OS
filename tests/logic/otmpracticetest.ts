import { ok, done } from './_ok';
import { sources } from '../../src/kernel/sources';
const sample = sources.practiceOtm.sample('sandbox');
ok('sample is visibly simulated', sample.simulated && sample.text.includes('SAMPLE-REF'));
const dtd = sources.practiceOtm.read('sandbox', '<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><Transmission/>', new Map(), 0);
ok('DTD and entities are refused before XML parsing', !!dtd.error && !dtd.events.length);
ok('oversize XML is refused', !!sources.practiceOtm.read('sandbox', 'x'.repeat(1_000_001), new Map(), 0).error);
let denied = 0; try { sources.practiceOtm.sample('live'); } catch { denied++; } try { sources.practiceOtm.read('live', sample.text, new Map(), 0); } catch { denied++; } ok('live workspace is refused', denied === 2);
done();
