// A carrier's recorded figures (#1428): the plain count with its range, and no figure without a record. The ranking keeps
// its own blended ones.
import { ok, done } from './_ok';
import { acceptRecord, onTimeRecord, recordRange, recordText } from '../../src/kernel/carrierrecord';
import { scorecards } from '../../src/kernel/orders';
import { PARTIES } from '../../src/kernel/ref';

const none = scorecards([], []).get(PARTIES[0].id)!;
ok('the ranking gives an unknown carrier an assumed record', Math.abs(none.acceptPct - 0.8) < 1e-9 && Math.abs(none.onTimePct - 0.82) < 1e-9);
ok('its own record shows no figure', recordText(acceptRecord(none)) === '—' && recordText(onTimeRecord(none)) === '—' && recordRange(acceptRecord(none)) === '');
ok('a missing card is no record either', acceptRecord(undefined).value === null && onTimeRecord(undefined).value === null);
const rhine = onTimeRecord({ legs: 45, onTime: 18 });
ok('18 of 45 legs on time is 40%, as the risk screen says, not the blended 45%', recordText(rhine) === '40%' && recordRange(rhine) === '27 to 55%', recordRange(rhine));
ok('every tender refused is 0%, which is not the same as no tender', recordText(acceptRecord({ tenders: 2, accepted: 0 })) === '0%');
done();
