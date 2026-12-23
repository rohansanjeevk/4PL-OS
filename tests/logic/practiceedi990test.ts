import { ok, done } from './_ok';
import { sources } from '../../src/kernel/sources';
import type { LoadState, TenderState } from '../../src/kernel/orders';

const now = Date.UTC(2026, 11, 16, 6);
const tender = { id: 'T1', loadId: 'L1', partyId: 'USR', status: 'sent', expiresAt: now + 1000 } as TenderState;
const load = { id: 'L1', ref: 'SAMPLE-LOAD', simulated: true, status: 'Tendering', legs: [{ tenders: [tender] }] } as LoadState;
const sample = sources.practiceEdi.sample('sandbox', 'x12-990');
const read = (text = sample.text, loads = [load]) => sources.practiceEdi.read('sandbox', sample.name, text, new Map(), now, loads);
const accepted = read();
ok('990 acceptance returns a candidate only', accepted.status === 'ok' && accepted.tenderCandidate?.response === 'accepted' && accepted.tenderCandidate.tenderId === 'T1' && accepted.events.length === 0 && !accepted.staging);
ok('990 rejection is a candidate only', read(sample.text.replace('**A~', '**D~')).tenderCandidate?.response === 'rejected');
ok('unknown response is refused', read(sample.text.replace('**A~', '**X~')).status === 'rejected');
ok('unmatched reference is refused', read(sample.text.replace('SAMPLE-LOAD', 'UNKNOWN')).status === 'rejected');
ok('non-simulated load is refused', read(sample.text, [{ ...load, simulated: false }]).status === 'rejected');
ok('duplicate load reference is refused', read(sample.text, [load, { ...load, id: 'L2' }]).status === 'rejected');
ok('different carrier is refused', read(sample.text.replace('B1*LBD', 'B1*TCI')).status === 'rejected');
ok('expired tender is refused', read(sample.text, [{ ...load, legs: [{ ...load.legs[0], tenders: [{ ...tender, expiresAt: now }] }] }]).status === 'rejected');
ok('ambiguous tenders are refused', read(sample.text, [{ ...load, legs: [{ ...load.legs[0], tenders: [tender, { ...tender, id: 'T2' }] }] }]).status === 'rejected');
ok('extra terms are refused', read(sample.text.replace('SE*3*1001', 'L9*100~\nSE*4*1001')).status === 'rejected');
ok('damaged envelope is refused', read(sample.text.replace('SE*3*1001', 'SE*4*1001')).status === 'rejected');
let blocked = false;
try { sources.practiceEdi.read('live', sample.name, sample.text, new Map(), now, [load]); } catch { blocked = true; }
ok('live workspace is refused', blocked);
done();
