// A renewed e-way bill (#1220), on made-up shipments: the newest record is the bill every rule reads, the exception clears
// and comes back when the renewed bill runs out, a wrong entry is refused, and a message's validity is read only when it
// says so, and recorded only by a person.
import { ok, done } from './_ok';
import { checkEway, ewayLeg, readEway, type EwayEvent } from '../../src/kernel/eway';
import { buildIndex } from '../../src/kernel/intake';
import { judge, stageText } from '../../src/kernel/intakedesk';
import { roadPapers } from '../../src/kernel/compliance';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import type { KernelEvent } from '../../src/kernel/types';
import type { StagingItem } from '../../src/kernel/intake';

const H = 3600_000;
const now = Date.UTC(2026, 11, 20, 6, 30);
const base = (id: string, at: number) => ({ id, aggregateId: 'S1', shipmentId: 'S1', occurredAt: at, recordedAt: at, source: 'manual' as const, actor: 'u1' });
const created = {
  ...base('c', now - 48 * H),
  type: 'SHIPMENT_CREATED',
  plan: {
    ref: 'SHP-1', clientId: 'c1', origin: 'INNSA', destination: 'DEL', incoterm: 'FOB', refs: { LR: 'LR900100', 'E-way bill': '111122223333' }, weightKg: 100, pieces: 1,
    legs: [{ seq: 1, mode: 'road', partyId: 'DLV', from: 'INNSA', to: 'DEL', details: { lr: 'LR900100', ewayBill: '111122223333', ewayExpiresAt: now + 10 * H }, milestones: [{ code: 'PICKED_UP', plannedAt: now - 24 * H, locationId: 'INNSA' }, { code: 'DELIVERED', plannedAt: now + 40 * H, locationId: 'DEL' }] }],
  },
} as unknown as KernelEvent;
const pickup = { ...base('p', now - 24 * H), type: 'MILESTONE', classifier: 'ACT', code: 'PICKED_UP', legSeq: 1, at: now - 24 * H, locationId: 'INNSA' } as KernelEvent;
const set = (id: string, at: number, x: Partial<EwayEvent>) => ({ ...base(id, at), type: 'EWAY_BILL_SET', legSeq: 1, number: '111122223333', validUntil: now + 72 * H, basis: 'Transporter’s message', ...x }) as KernelEvent;
const at = (evs: KernelEvent[], t = now, asOf = Infinity) => {
  const ships = project(evs, t, asOf);
  return { s: ships.get('S1')!, ships, x: deriveExceptions(ships, evs, t, asOf).find((e) => e.rule === 'EWAY_EXPIRY') };
};

// ---- the exception ----
const evs = [created, pickup];
ok('a bill that runs out before the truck arrives is an exception', at(evs).x?.state === 'open');
const renewed = [...evs, set('e1', now + H, {})];
const after = at(renewed, now + 2 * H);
ok('a renewed validity clears it', !after.x && after.s.legs[0].details.ewayExpiresAt === now + 72 * H, JSON.stringify(after.x));
ok('the road papers check reads the same bill', roadPapers(at(evs).s, [], now).length === 1 && !roadPapers(after.s, [], now + 2 * H).length);
ok('the past is as it was: before the record, the old bill stands', at(renewed, now + 2 * H, now).x?.state === 'open' && at(renewed, now + 2 * H, now).s.legs[0].details.ewayExpiresAt === now + 10 * H);
ok('the plan keeps the bill the shipment came with', after.s.plan.legs[0].details.ewayExpiresAt === now + 10 * H && created.type === 'SHIPMENT_CREATED' && created.plan.legs[0].details.ewayExpiresAt === now + 10 * H);

const resolved = [...evs, { ...base('r', now + H / 2), type: 'EXC_RESOLVE', exceptionId: at(evs).x!.id, reason: 'DOCS_SUBMITTED', text: 'Extended' } as KernelEvent];
ok('without a renewal, a resolved exception stays resolved', at(resolved, now + 20 * H).x?.state === 'resolved');
const short = [...resolved, set('e2', now + H, { validUntil: now + 30 * H })];
const again = at(short, now + 31 * H).x;
ok('a renewed bill that runs out in its turn is raised again, though the first was resolved', again?.state === 'open' && again.severity === 'high' && again.comments.some((c) => c.text === 'Extended'), JSON.stringify(again));
const acked = at([...short, { ...base('a', now + 31 * H), type: 'EXC_RESOLVE', exceptionId: again!.id, reason: 'NO_ACTION_NEEDED' } as KernelEvent], now + 32 * H).x;
ok('and can be resolved again', acked?.state === 'resolved');

// ---- the newest record, a new number, a correction ----
const fresh = at([...renewed, set('e3', now + 2 * H, { number: '444455556666', validUntil: now + 80 * H })], now + 3 * H);
const idx = buildIndex([fresh.s]);
ok('a bill under a new number replaces the old one, in the references too', fresh.s.legs[0].details.ewayBill === '444455556666' && fresh.s.plan.refs['E-way bill'] === '444455556666');
ok('a message that quotes either number finds the shipment', idx.get('eway:444455556666') === 'S1' && idx.get('eway:111122223333') === 'S1');
ok('events out of order: the one recorded last wins', at([...evs, set('late', now + 2 * H, { validUntil: now + 90 * H }), set('early', now + H, { validUntil: now + 60 * H })], now + 3 * H).s.legs[0].details.ewayExpiresAt === now + 90 * H);
ok('a leg that is not there changes nothing', at([...evs, set('x', now + H, { legSeq: 7 })], now + 2 * H).x?.state === 'open');

// ---- what is refused ----
const leg = at(evs).s.legs[0];
const good = { number: '1111 2222 3333', validUntil: now + 72 * H, basis: 'The bill' };
ok('a full entry passes', !checkEway(leg, good, now).errors.length && !checkEway(leg, good, now).warnings.length);
ok('a short number, no date, a date years away and no source are refused', checkEway(leg, { ...good, number: '12345' }, now).errors.length === 1 && checkEway(leg, { ...good, validUntil: undefined }, now).errors.length === 1 && checkEway(leg, { ...good, validUntil: now + 800 * 24 * H }, now).errors.length === 1 && checkEway(leg, { ...good, basis: ' ' }, now).errors.length === 1);
ok('an earlier date than the one on record is pointed out', checkEway(leg, { ...good, validUntil: now + 5 * H }, now).warnings.length === 1);
ok('a leg outside India or at sea carries none', checkEway({ ...leg, to: 'CNSHA' }, good, now).errors.length === 1 && checkEway({ ...leg, mode: 'ocean' }, good, now).errors.length === 1);

// ---- reading a message ----
const ist = (y: number, mo: number, d: number, h: number, mi: number) => Date.UTC(y, mo - 1, d, h, mi) - 5.5 * H;
const cases: [string, string, { number?: string; validUntil?: number } | undefined][] = [
  ['the bill as printed', 'E-Way Bill No: 1111 2222 3333\nGenerated Date: 18/12/2026 10:15 AM\nValid Upto: 23/12/2026 11:59 PM', { number: '111122223333', validUntil: ist(2026, 12, 23, 23, 59) }],
  ['a transporter’s line', 'EWB 111122223333 for LR900100 extended till 23-Dec-2026 18:30 hrs.', { number: '111122223333', validUntil: ist(2026, 12, 23, 18, 30) }],
  ['a day with no time runs to its end', 'The e-way bill is now valid until 23 Dec 2026.', { validUntil: ist(2026, 12, 23, 23, 59) }],
  ['a time in UTC', 'e-way bill 111122223333 has been extended to 2026-12-23 12:00 UTC.', { number: '111122223333', validUntil: Date.UTC(2026, 11, 23, 12) }],
  ['old and new in one message', 'The e-way bill was valid until 20/12/2026 23:59. New validity: 23/12/2026 23:59.', { validUntil: ist(2026, 12, 23, 23, 59) }],
  ['a request is not a validity', 'Please get the e-way bill extended till 23/12/2026.', undefined],
  ['nor is a plan', 'The e-way bill is being extended to 23/12/2026.', undefined],
  ['nor a refusal', 'The e-way bill could not be extended to 23/12/2026.', undefined],
  ['another paper’s validity is not the bill’s', 'The rate card is valid until 23/12/2026.', undefined],
  ['a date that does not exist', 'E-way bill valid until 31/02/2027', undefined],
];
for (const [name, text, want] of cases) {
  const r = readEway(text);
  ok(`read: ${name}`, want ? r?.validUntil === want.validUntil && r?.number === want.number && !!r?.evidence : r === undefined, JSON.stringify(r));
}
const both = readEway('EWB 111122223333 valid until 23/12/2026 23:59.\nEWB 444455556666 valid until 25/12/2026 23:59.');
ok('two bills in one message: neither is chosen, and it says so', !!both?.doubt && both.number === undefined && both.validUntil === undefined, JSON.stringify(both));

// ---- the Intake desk ----
const staged = (text: string) => ({ id: 'stg_1', createdAt: now, createdBy: 'u1', status: 'pending', ...stageText('email', text, 'E-way bill extended', now) }) as StagingItem;
const mail = staged('From: ops@delhivery.com\nLR No: LR900100\nE-way bill 111122223333 has been extended to 23/12/2026 23:59.');
const here = at(evs);
const j = judge(mail, here.ships, buildIndex([here.s]), now);
ok('a message with a new validity waits for a person, with both validities', j.verdict === 'person' && j.doubts.some((d) => d.field === 'E-way bill' && d.value === '2026-12-23 18:29 UTC' && !!d.record), JSON.stringify(j));
ok('a message about nothing but the bill holds no event to post', !stageText('email', 'Subject: E-way bill extended\n\nE-way bill 111122223333 has been extended to 2026-12-23 23:59.', 'x', now).candidates.length);
ok('it is the shipment’s only running road leg', ewayLeg(here.s, '111122223333')?.seq === 1 && ewayLeg(here.s, '999999999999')?.seq === 1);
const rec = at([...evs, set('e9', now + H, { validUntil: ist(2026, 12, 23, 23, 59), itemId: 'stg_1' })], now + H);
ok('once recorded from it, the desk asks no more about the bill', !judge(mail, rec.ships, buildIndex([rec.s]), now + H).doubts.some((d) => d.field === 'E-way bill'));
done();
