// Freight audit tolerance (#483): the fixed rupee part is capped at a share of the line, so a small
// line billed 10% or more over the contract no longer passes on the fixed amount alone.
import { ok, done } from './_ok';
import { DEFAULT_TOLERANCES, TOL_CODES, matchInvoices, projectAudit, projectTolerances, toleranceErrors, toleranceEvent, toleranceFor, type RateCard } from '../../src/kernel/audit';
import { roleFor } from '../../src/kernel/roles';
import type { KernelEvent } from '../../src/kernel/types';

// the issue's examples now flag: the variance is beyond the tolerance
ok('base freight ₹2,268 billed ₹2,522 (11% over) is beyond tolerance', 2522 - 2268 > toleranceFor('BASE', 2268), String(toleranceFor('BASE', 2268)));
ok('fuel ₹43 billed ₹170 is beyond tolerance', 170 - 43 > toleranceFor('FUEL', 43), String(toleranceFor('FUEL', 43)));
// small variances inside the capped tolerance still pass
ok('base freight 4% over on a small line still passes', 2268 * 0.04 <= toleranceFor('BASE', 2268));
ok('base freight 1% over passes on the percentage alone', 100000 * 0.01 <= toleranceFor('BASE', 100000));
// large lines are unchanged: the full fixed amount, or the percentage when that is larger
ok('a large line keeps the full ₹500 fixed tolerance', toleranceFor('BASE', 20000) === 500, String(toleranceFor('BASE', 20000)));
ok('a very large line is governed by the percentage', toleranceFor('BASE', 100000) === 2000, String(toleranceFor('BASE', 100000)));
ok('fuel, whose percentage equals the cap, is 5% at every size', toleranceFor('FUEL', 4000) === 200 && toleranceFor('FUEL', 10000) === 500);
// the cap itself: never more than 5% of the line from the fixed part
ok('the fixed part is capped at 5% of the line', toleranceFor('BASE', 2268) === 2268 * 0.05 && toleranceFor('DO', 1000) === 50);
// codes with no tolerance stay at zero; tax pass-through is untouched
ok('OTHER has no tolerance and TAX passes through', toleranceFor('OTHER', 5000) === 0 && toleranceFor('TAX', 5000) === 5000);
// ---- the admin's setting (#1219) ----
const D = 864e5;
const now = Date.UTC(2026, 11, 20);
let n = 0;
const E = (x: object, at: number, actor = 'boss') => ({ id: `t${++n}`, aggregateId: '_t', shipmentId: '_t', occurredAt: at, recordedAt: at, source: 'manual', actor, ...x }) as KernelEvent;
const s1: any = { id: 's1', plan: { ref: 'S1', refs: {}, clientId: 'KES', weightKg: 1 }, legs: [{ seq: 1, mode: 'road', from: 'GGN', to: 'BHW', partyId: 'TCI', details: {}, milestones: [{ code: 'PICKED_UP', plannedAt: now - 9 * D, act: now - 9 * D }, { code: 'DELIVERED', plannedAt: now - 7 * D, act: now - 7 * D }] }], actualDelivery: now - 7 * D, podUploaded: true, events: [] };
const card: RateCard = { id: 'rc:TCI:GGN:BHW', version: 1, partyId: 'TCI', from: 'GGN', to: 'BHW', mode: 'road', ccy: 'INR', basis: 'trip', base: { '*': 100000 }, charges: [], validFrom: now - 90 * D, validTo: now + 90 * D };
const log = [E({ type: 'RATECARD_PUBLISHED', card }, now - 60 * D), E({ type: 'INVOICE_RECEIVED', invoice: { id: 'i', partyId: 'TCI', number: 'T1', date: now, ccy: 'INR', total: 103000, lines: [{ n: 1, code: 'BASE', description: 'Freight', ref: 'S1', amount: 103000 }] } }, now - 5 * D)];
const audit = (evs: KernelEvent[]) => matchInvoices(projectAudit(evs, new Map([['s1', s1]]), new Map())).invoices[0];
const base4 = { BASE: { pct: 0.04, absInr: 500 } };
const set = (t: object, at: number, who?: string) => E({ type: 'AUDIT_TOLERANCE_SET', tolerances: t }, at, who);
ok('with nothing set, today’s tolerances hold', audit(log).matches[0].status === 'over' && TOL_CODES().every((c) => toleranceFor(c, 20000) === toleranceFor(c, 20000, {})) && DEFAULT_TOLERANCES.BASE.pct === 0.02);
const wide = [...log, set(base4, now - D)];
ok('an open invoice is judged on the setting in force', audit(wide).matches[0].status === 'ok');
ok('whoever widened it is on the invoice, so they cannot approve it', audit(wide).usesCardsBy.some((u) => u.by === 'boss' && u.at === now - D));
ok('also when they save it again', audit([...wide, set(base4, now - 36e5)]).usesCardsBy.some((u) => u.by === 'boss'));
ok('a decided invoice keeps the one it was decided on', audit([...log, E({ type: 'INVOICE_DISPUTED', invoiceId: 'i', lines: [1], amount: 3000, note: 'x' }, now - 2 * D), set(base4, now - D)]).matches[0].status === 'over');
ok('only an admin sets it', roleFor('AUDIT_TOLERANCE_SET') === 'admin' && (() => { try { toleranceEvent(base4, false); return false; } catch (e) { return /Only an admin/.test((e as Error).message); } })());
ok('out of range, tax and unlisted charges are refused', toleranceErrors({ BASE: { pct: 0.5, absInr: 0 } }).length === 1 && toleranceErrors({ BASE: { pct: 0.02, absInr: NaN } }).length === 1 && toleranceErrors({ OTHER: { pct: 0.01, absInr: 0 } }).length === 1 && toleranceErrors({ TAX: { pct: 0.01, absInr: 0 } }).length === 1);
ok('a setting out of range or written as the system is ignored', projectTolerances([set({ BASE: { pct: 1, absInr: 0 } }, now), set(base4, now, 'system')]).length === 0);
done();
