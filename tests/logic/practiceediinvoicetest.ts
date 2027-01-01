import { ok, done } from './_ok';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { matchInvoices, projectAudit } from '../../src/kernel/audit';
import { sources } from '../../src/kernel/sources';
const edi = await sources.practiceEdi.load(); // on demand, so the first screen does not carry it (#2123)
import { projectPracticeEdiRejections } from '../../src/kernel/edi/practice';
import { inWorkspace } from '../../src/kernel/work';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 16, 6);
const p = makePlan(7, 77, now - 100000);
const plan = { ...p.plan, ref: 'SAMPLE-REF' };
const ship = project([creationEvent(p.id, plan, p.createdAt)], now).get(p.id)!;
const ships = new Map([[ship.id, ship]]);
const kinds = ['x12-210', 'invoic'] as const;
for (const kind of kinds) {
  const f = edi.practiceEdiSample('sandbox', kind);
  const r = edi.readPracticeEdi('sandbox', f.name, f.text, ships, now);
  const e = r.events[0];
  ok(`${kind}: an invoice matches the sandbox shipment`, r.status === 'ok' && r.events.length === 1 && e?.type === 'INVOICE_RECEIVED' && e.shipmentId === ship.id, r.reason);
  ok(`${kind}: no event crosses into live`, !!e && e.source === 'sim' && inWorkspace(e, 'sandbox') && !inWorkspace(e, 'live'));
  ok(`${kind}: invoice projects into freight audit for review`, !!e && [...projectAudit([e], ships, new Map(), undefined, true).invoices.values()].some(i => i.status === 'Review'));
  ok(`${kind}: audit matches the invoice lines to the shipment`, !!e && matchInvoices(projectAudit([e], ships, new Map(), undefined, true)).invoices[0]?.matches.every(m => m.shipmentId === ship.id));
  const unknown = edi.readPracticeEdi('sandbox', f.name, f.text.replace('SAMPLE-REF', 'UNKNOWN-REF'), ships, now);
  ok(`${kind}: unmatched reference is rejected`, unknown.status === 'rejected' && /sandbox shipment/.test(unknown.reason ?? '') && unknown.events.length === 0);
  const liveShip = { ...ship, events: ship.events.map(e => ({ ...e, ws: 'live' as const })) };
  const live = edi.readPracticeEdi('sandbox', f.name, f.text, new Map([[ship.id, liveShip]]), now);
  ok(`${kind}: a live shipment cannot receive a practice invoice`, live.status === 'rejected' && live.events.length === 0);
  const duplicate = { ...ship, id: `${ship.id}-other` };
  const ambiguous = edi.readPracticeEdi('sandbox', f.name, f.text, new Map([[ship.id, ship], [duplicate.id, duplicate]]), now);
  ok(`${kind}: ambiguous shipment references are rejected`, ambiguous.status === 'rejected' && ambiguous.events.length === 0);
  const alias = { ...duplicate, plan: { ...duplicate.plan, ref: 'SAMPLEREF' } };
  const normalizedCollision = edi.readPracticeEdi('sandbox', f.name, f.text, new Map([[ship.id, ship], [alias.id, alias]]), now);
  ok(`${kind}: references that audit normalizes to the same value are rejected`, normalizedCollision.status === 'rejected' && normalizedCollision.events.length === 0);
}
const denied: KernelEvent = { id: 'denied', aggregateId: ship.id, shipmentId: ship.id, type: 'PRACTICE_EDI_REJECTED', name: 'bad.edi', format: 'X12', reason: 'Envelope is incomplete', occurredAt: now, recordedAt: now, source: 'sim', actor: 'sim' };
ok('rejection projects its reason, and ignores live events', projectPracticeEdiRejections([denied, { ...denied, id: 'live', ws: 'live' }]).map(e => e.reason).join() === 'Envelope is incomplete');
let blocked = false;
try { edi.readPracticeEdi('live', 'bad.edi', '', ships, now); } catch { blocked = true; }
ok('practice reader refuses the live workspace', blocked);
done();
