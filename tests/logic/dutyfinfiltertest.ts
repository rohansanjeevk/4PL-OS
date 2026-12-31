// Duty financing queue filter (#1848): waiting/requested/no-offer mean what the summary counts.
import { ok, done } from './_ok';
import { dutyFinRequest, filterDutyFin, practiceDutyAssessments, projectDutyFin } from '../../src/kernel/dutyfin';
import { dutyFinSummary } from '../../src/kernel/metrics';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.now();
const rows = practiceDutyAssessments(now);
const req = dutyFinRequest(rows[0], projectDutyFin([]), 'sandbox', { byPerson: true, perActionLimitInr: 0 });
const st = projectDutyFin([{ ...req, id: 'e1', aggregateId: '_dutyfin', shipmentId: '_dutyfin', occurredAt: now, recordedAt: now, source: 'manual', actor: 'u1' } as unknown as KernelEvent]);
const ids = (q: Parameters<typeof filterDutyFin>[2]) => filterDutyFin(rows, st, q).map((a) => a.id).join(',');
ok('all keeps every assessment in order', ids('all') === rows.map((a) => a.id).join(','));
ok('waiting is an offer nobody has requested', ids('waiting') === rows[1].id);
ok('requested is an offer a person requested', ids('requested') === rows[0].id);
ok('no-offer is the refused assessment', ids('no-offer') === rows[2].id);
const sum = dutyFinSummary(rows, st);
ok('queue counts agree with the summary', filterDutyFin(rows, st, 'waiting').length === sum.waiting && filterDutyFin(rows, st, 'requested').length === sum.requested && filterDutyFin(rows, st, 'no-offer').length === sum.noOffer);
ok('no assessments, no queue entries', filterDutyFin([], st, 'waiting').length === 0);
done();
