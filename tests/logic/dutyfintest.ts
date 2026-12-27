// Duty financing with a simulated lender (#1283, sandbox slice): the practice offer, a person’s request as an
// event, the admin limit starting at zero, and the client view carrying no margin.
import { ok, done } from './_ok';
import { dutyFinBlock, dutyFinClientView, dutyFinRequest, dutyOffer, practiceDutyAssessments, projectDutyFin, DUTYFIN_TERMS, type DutyFinEvent } from '../../src/kernel/dutyfin';
import { projectLimits, DEFAULT_LIMITS } from '../../src/kernel/ops';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 23, 16);
const rows = practiceDutyAssessments(now);
const a = rows[0];
let n = 0;
const ev = (e: DutyFinEvent, extra: Record<string, unknown> = {}) => ({ ...e, id: `e${n++}`, aggregateId: '_dutyfin', shipmentId: '_dutyfin', occurredAt: now, recordedAt: now, source: 'manual', actor: 'u1', ...extra }) as unknown as KernelEvent;

// the practice offer
const offer = dutyOffer(a);
ok('the simulated lender offers the duty for 30 days at an illustrative annual rate plus a flat fee', !('refused' in offer) && offer.amountInr === a.dutyInr && offer.termDays === 30 && offer.annualRatePct === DUTYFIN_TERMS.annualRatePct && offer.feeInr === Math.round((a.dutyInr * DUTYFIN_TERMS.annualRatePct * 30) / 365 / 100 + DUTYFIN_TERMS.flatFeeInr) && offer.simulated && offer.illustrative, JSON.stringify(offer));
ok('a duty under the practice minimum gets no offer, with the reason', 'refused' in dutyOffer(rows[2]));
ok('practice assessments are simulated and move with now', rows.every((r) => r.simulated) && practiceDutyAssessments(now + 864e5)[0].assessedAt === a.assessedAt + 864e5);

// who may request: a person, in the sandbox; the admin limit starts at zero
const empty = projectDutyFin([]);
ok('the admin limit starts at zero', DEFAULT_LIMITS.perActionInr === 0 && projectLimits([]).perActionInr === 0);
ok('a person may request in the sandbox', dutyFinBlock(a, empty, 'sandbox', { byPerson: true, perActionLimitInr: 0 }) === null);
ok('nothing is requested without a person, whatever the limit', !!dutyFinBlock(a, empty, 'sandbox', { byPerson: false, perActionLimitInr: 0 }) && !!dutyFinBlock(a, empty, 'sandbox', { byPerson: false, perActionLimitInr: 1_000_000 }));
ok('not in the live workspace', /sandbox/.test(dutyFinBlock(a, empty, 'live', { byPerson: true, perActionLimitInr: 0 }) ?? ''));
let threw = false;
try { dutyFinRequest(a, empty, 'live', { byPerson: true, perActionLimitInr: 0 }); } catch { threw = true; }
ok('requesting in the live workspace throws', threw);

// the request event and its projection
const req = dutyFinRequest(a, empty, 'sandbox', { byPerson: true, perActionLimitInr: 0 });
ok('the request is one simulated event with a deterministic id', req.type === 'DUTYFIN_REQUESTED' && req.requestId === `dutyfin-${a.id}` && req.simulated && req.amountInr === a.dutyInr);
const st = projectDutyFin([ev(req)]);
ok('the projection shows the request and its terms', st.get(a.id)?.status === 'requested' && st.get(a.id)?.offer.feeInr === req.feeInr && st.get(a.id)?.offer.annualRatePct === req.annualRatePct);
ok('a second request for the same duty is refused and ignored', /already/.test(dutyFinBlock(a, st, 'sandbox', { byPerson: true, perActionLimitInr: 0 }) ?? '') && projectDutyFin([ev(req), ev(req)]).size === 1);
ok('events written in the live workspace are ignored', projectDutyFin([ev(req, { ws: 'live' })]).size === 0);
ok('a malformed request is ignored', projectDutyFin([ev({ ...req, feeInr: -1 })]).size === 0);

// the client view and the registries
const view = dutyFinClientView(a, st.get(a.id)) as Record<string, unknown>;
ok('the client sees its duty and the practice terms, never margin, cost or revenue', view.dutyInr === a.dutyInr && view.amountInr === a.dutyInr && !('margin' in view) && !('costInr' in view) && !('revenueInr' in view) && !JSON.stringify(view).toLowerCase().includes('margin'));
ok('the event has a security-pack family', (EVENT_FAMILY as Record<string, string>).DUTYFIN_REQUESTED === 'billing');
ok('the figure is defined in metrics, labelled simulated and illustrative', /simulated/i.test(OTHER_DEFINITIONS.dutyFinancing.definition) && /illustrative/i.test(OTHER_DEFINITIONS.dutyFinancing.definition) && /nothing/i.test(OTHER_DEFINITIONS.dutyFinancing.definition));
done();
