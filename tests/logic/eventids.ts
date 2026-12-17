import { evtId } from '../../src/kernel/ids';
import { ok, done } from './_ok';

// These IDs represent previously stored events. Recomputing the expected values
// with hash() would hide changes that turn a replay into a second event.
const scan = evtId('scan', 'SH-007', 0, 1700000000000);
ok('a scan retains its stored ID', scan === 'evt_scan_sq0z69oqep', scan);
const port = evtId('scan', '港🚢', '', 42);
ok('Unicode and an empty field retain their stored ID', port === 'evt_scan_1qhzg5x0bsz', port);
ok('replaying numeric fields as text finds the same scan',
  evtId('scan', 'SH-007', '0', '1700000000000') === scan);
ok('manual entry has a separate source', evtId('manual', 'SH-007', 0, 1700000000000) !== scan);
ok('a later scan is a different event', evtId('scan', 'SH-007', 0, 1700000000001) !== scan);
ok('omitting a field differs from leaving it empty', evtId('scan', '港🚢', 42) !== port);
ok('field order matters', evtId('scan', 0, 'SH-007', 1700000000000) !== scan);

done();
