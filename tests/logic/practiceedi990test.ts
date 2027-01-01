import { ok, done } from './_ok';
import { sources } from '../../src/kernel/sources';
const edi = await sources.practiceEdi.load(); // on demand, so the first screen does not carry it (#2123)
import { practiceEdiTenders } from '../../src/kernel/practiceeditenders';
import * as clock from '../../src/kernel/clock';
import * as tm from '../../src/kernel/timemachine';
import type { LoadState, TenderState } from '../../src/kernel/orders';

const now = Date.UTC(2026, 11, 16, 6);
const tender = { id: 'T1', loadId: 'L1', partyId: 'USR', status: 'sent', expiresAt: now + 1000 } as TenderState;
const load = { id: 'L1', ref: 'SAMPLE-LOAD', simulated: true, status: 'Tendering', legs: [{ tenders: [tender] }] } as LoadState;
const sample = edi.practiceEdiSample('sandbox', 'x12-990');
const read = (text = sample.text, loads = [load]) => edi.readPracticeEdi('sandbox', sample.name, text, new Map(), now, loads);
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
const bound = edi.practiceEdi990Sample('sandbox', load.ref, 'LBD', 'rejected');
const preview = edi.readPracticeEdi('sandbox', bound.name, bound.text, new Map(), now, [load]);
ok('bound decline sample matches the chosen open practice tender without a write', preview.tenderCandidate?.tenderId === tender.id && preview.tenderCandidate.response === 'rejected' && preview.events.length === 0);
ok('the practice list uses the supplied replay time and the same expiry boundary as the reader', practiceEdiTenders([load], now, true).length === 1 && practiceEdiTenders([load], tender.expiresAt, true).length === 0 && edi.readPracticeEdi('sandbox', sample.name, sample.text, new Map(), tender.expiresAt, [load]).status === 'rejected');
ok('the practice list excludes live mode, real loads, other statuses and invalid clocks', practiceEdiTenders([load], now, false).length === 0 && practiceEdiTenders([{ ...load, simulated: false }], now, true).length === 0 && practiceEdiTenders([{ ...load, status: 'Booked' }], now, true).length === 0 && practiceEdiTenders([load], NaN, true).length === 0);
try {
  clock.setClock(now + 2000, { running: false });
  tm.openPast(now);
  const at = tm.viewNow();
  const past = edi.readPracticeEdi('sandbox', bound.name, bound.text, new Map(), at, [load]);
  ok('a past view can review the simulated tender while it was still open', practiceEdiTenders([load], at, true).length === 1 && past.tenderCandidate?.tenderId === tender.id && past.events.length === 0);
  tm.backToNow();
  ok('the same tender is expired back at the sandbox clock', practiceEdiTenders([load], tm.viewNow(), true).length === 0 && edi.readPracticeEdi('sandbox', bound.name, bound.text, new Map(), tm.viewNow(), [load]).status === 'rejected');
} finally {
  tm.backToNow();
  clock.resetClock();
}
const refuses = (f: () => unknown) => { try { f(); return false; } catch { return true; } };
ok('sample refuses delimiters and live workspace', refuses(() => edi.practiceEdi990Sample('sandbox', 'LOAD*B1', 'LBD', 'accepted')) && refuses(() => edi.practiceEdi990Sample('live', load.ref, 'LBD', 'accepted')));
let blocked = false;
try { edi.readPracticeEdi('live', sample.name, sample.text, new Map(), now, [load]); } catch { blocked = true; }
ok('live workspace is refused', blocked);
done();
