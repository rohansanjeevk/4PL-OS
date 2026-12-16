// Booking messages out (issue #105, part 2): once a person books a load in the live workspace, the scheduled
// worker writes an EDIFACT IFTMIN booking request for each ocean leg into the team's outbox folder of the
// Storage bucket "edi". Nothing is sent: a person (or, later, a transport the owner turns on) takes it from
// there. Each file is recorded once as a BOOKING_MESSAGE_WRITTEN event, so a later run never writes it again.
//
// Only what the shipment plan holds goes in (rule 7): our booking reference, the carrier's SCAC, the ports
// as UN/LOCODEs, the planned departure and arrival, equipment, weight, pieces, a goods description from the
// order lines and the purchase order numbers. No vessel, voyage, container or bill number is ever filled in.
// A leg that lacks a fact the message needs is not written, and the reason is reported.
//
// The segment layout follows the UN/EDIFACT D.99B IFTMIN definitions; verify it against each carrier's
// booking guide before real use.
import type { KernelEvent, LegPlan, ShipmentState } from '../../src/kernel/types';
import { LOC, PARTY } from '../../src/kernel/ref';
import { evtId, hash } from '../../src/kernel/ids';
import { projectOrders, type LoadState } from '../../src/kernel/orders';

/** Our container sizes to ISO 6346 size-type codes. */
export const ISO_EQUIPMENT: Record<string, string> = { '20GP': '22G1', '40GP': '42G1', '40HC': '45G1' };

const DAY = 86_400_000;
/** bookings older than this are left alone: a booking request for a load already under way helps nobody */
export const BOOKING_WINDOW_MS = 14 * DAY;

/** Escape the EDIFACT service characters with the release character. */
export const esc = (s: string) => s.replace(/[?'+:]/g, (c) => `?${c}`).replace(/[\r\n]+/g, ' ');

/** CCYYMMDDHHMM (format 203) in a place's own time zone */
export function localStamp(ms: number, tz: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}${p.month}${p.day}${p.hour}${p.minute}`;
}

export interface BookingInput {
  sender: string; // our interchange id, agreed with the carriers
  shipment: ShipmentState;
  leg: LegPlan;
  load?: LoadState;
  now: number;
}

export type Built = { ok: true; text: string; controlRef: string; receiver: string } | { ok: false; reason: string };

/** A numeric interchange reference that is the same for the same shipment and leg. */
export const controlRef = (shipmentId: string, legSeq: number) => String(Number.parseInt(hash(`iftmin|${shipmentId}|${legSeq}`).slice(0, 8), 36)).slice(0, 12);

export function buildIftmin({ sender, shipment, leg, load, now }: BookingInput): Built {
  const plan = shipment.plan;
  const party = PARTY[leg.partyId];
  if (!party) return { ok: false, reason: `carrier ${leg.partyId} is not in the reference data` };
  if (party.kind !== 'ocean' || !/^[A-Z]{4}$/.test(party.code)) return { ok: false, reason: `${party.name} has no SCAC on file` };
  const pol = LOC[leg.from];
  const pod = LOC[leg.to];
  for (const [p, id] of [[pol, leg.from], [pod, leg.to]] as const) if (!p || !/^[A-Z]{5}$/.test(p.code)) return { ok: false, reason: `${p?.name ?? id} has no UN/LOCODE` };
  const eqType = String(leg.details.equipment ?? load?.equipment.type ?? '');
  const iso = ISO_EQUIPMENT[eqType];
  if (!iso) return { ok: false, reason: eqType ? `equipment ${eqType} has no ISO size-type code` : 'no equipment on the leg' };
  const count = load?.equipment.mode === 'ocean' && load.equipment.type === eqType ? load.equipment.count : 1;
  if (!plan.ref.trim()) return { ok: false, reason: 'no shipment reference' };
  if (!(plan.weightKg > 0)) return { ok: false, reason: 'no gross weight' };
  const dep = leg.milestones.find((m) => m.code === 'DEPARTED') ?? leg.milestones[0];
  const arr = leg.milestones.find((m) => m.code === 'ARRIVED') ?? leg.milestones[leg.milestones.length - 1];

  const ref = controlRef(shipment.id, leg.seq);
  const d = new Date(now);
  const yy = String(d.getUTCFullYear()).slice(2);
  const two = (n: number) => String(n).padStart(2, '0');
  const pos = (s: string[]) => s.join('+');

  const body: string[] = [];
  body.push(`UNH+1+IFTMIN:D:99B:UN`);
  body.push(pos(['BGM', '335', esc(plan.ref), '9'])); // 335 booking request, 9 original
  body.push(`DTM+137:${localStamp(now, 'UTC')}:203`);
  for (const po of (plan.refs.PO ?? '').split(',').map((s) => s.trim()).filter(Boolean)) body.push(`RFF+ON:${esc(po)}`);
  if (plan.refs.Load) body.push(`RFF+AAO:${esc(plan.refs.Load)}`); // AAO consignee's reference: our load
  body.push(`TDT+20++1++${party.code}:172:166`); // main carriage, maritime, carrier by SCAC
  body.push(`LOC+9+${pol.code}:139:6`); // place of loading
  if (dep) body.push(`DTM+133:${localStamp(dep.plannedAt, pol.tz)}:203`); // estimated departure
  body.push(`LOC+11+${pod.code}:139:6`); // place of discharge
  if (arr) body.push(`DTM+132:${localStamp(arr.plannedAt, pod.tz)}:203`); // estimated arrival
  body.push(`NAD+CA+${party.code}:172:166`);
  const goods = [...new Set((plan.lines ?? []).map((l) => l.description.trim()).filter(Boolean))].join('; ').slice(0, 350);
  body.push(plan.pieces > 0 ? `GID+1+${plan.pieces}:PK` : 'GID+1');
  if (goods) body.push(`FTX+AAA+++${esc(goods)}`);
  body.push(`MEA+AAE+G+KGM:${Math.round(plan.weightKg)}`);
  body.push(`EQD+CN++${iso}:102:5`);
  body.push(`EQN+${count}`);
  body.push(`UNT+${body.length + 1}+1`);

  // UNOC (Latin-1) is what carriers expect; a text outside Latin-1 needs UNOW, UTF-8 in syntax version 4
  const latin1 = body.every((x) => /^[\x00-\xff]*$/.test(x));
  const segs = [
    `UNB+${latin1 ? 'UNOC:3' : 'UNOW:4'}+${esc(sender)}+${party.code}+${yy}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}:${two(d.getUTCHours())}${two(d.getUTCMinutes())}+${ref}`,
    ...body,
    `UNZ+1+${ref}`,
  ];
  return { ok: true, text: `UNA:+.? '${segs.map((s) => `${s}'`).join('\n')}\n`, controlRef: ref, receiver: party.code };
}

/** People book; the system, the simulator and agents do not. */
export const byPerson = (e: KernelEvent) => e.source !== 'system' && e.source !== 'sim' && !/^(system|sim|agent|edi|carrier|radar|worker)\b/.test(e.actor);

export interface OutboxStore {
  put(path: string, text: string): Promise<void>;
  insertEvents(teamId: string, events: KernelEvent[]): Promise<void>;
}

export interface OutboxResult {
  written: KernelEvent[];
  skipped: string[];
}

export const messageEventId = (shipmentId: string, legSeq: number) => evtId('edi', 'IFTMIN', shipmentId, legSeq);

/** Write the booking messages still owed for a team's live bookings. `events` are the team's live events. */
export async function writeBookings(store: OutboxStore, teamId: string, sender: string, events: KernelEvent[], shipments: Map<string, ShipmentState>, now: number): Promise<OutboxResult> {
  const out: OutboxResult = { written: [], skipped: [] };
  const have = new Set(events.filter((e) => e.type === 'BOOKING_MESSAGE_WRITTEN').map((e) => e.id));
  const bookings = events.filter((e): e is Extract<KernelEvent, { type: 'LOAD_BOOKED' }> => e.type === 'LOAD_BOOKED' && e.ws === 'live' && byPerson(e) && now - e.recordedAt <= BOOKING_WINDOW_MS);
  if (!bookings.length) return out;
  const loads = projectOrders(events, shipments, now).loads;
  for (const b of bookings) {
    const s = shipments.get(b.bookedShipmentId);
    if (!s) continue;
    for (const leg of s.plan.legs.filter((l) => l.mode === 'ocean')) {
      const id = messageEventId(s.id, leg.seq);
      if (have.has(id)) continue;
      // a leg already under way needs no booking request
      if (s.legs.find((l) => l.seq === leg.seq)?.milestones.some((m) => m.act != null)) continue;
      const built = buildIftmin({ sender, shipment: s, leg, load: loads.get(b.loadId), now });
      if (!built.ok) {
        out.skipped.push(`${s.plan.ref} leg ${leg.seq}: ${built.reason}`);
        continue;
      }
      // the shipment id keeps two shipments that share a reference from overwriting each other's file
      const path = `${teamId}/outbox/${s.plan.ref.replace(/[^A-Za-z0-9-]/g, '_')}-${s.id.replace(/[^A-Za-z0-9-]/g, '_')}-leg${leg.seq}.iftmin.edi`;
      await store.put(path, built.text);
      const ev = { id, aggregateId: b.loadId, shipmentId: s.id, type: 'BOOKING_MESSAGE_WRITTEN', loadId: b.loadId, legSeq: leg.seq, partyId: leg.partyId, format: 'IFTMIN', path, controlRef: built.controlRef, occurredAt: now, recordedAt: now, source: 'edi', actor: 'system', ws: 'live' } as KernelEvent;
      await store.insertEvents(teamId, [ev]);
      out.written.push(ev);
    }
  }
  return out;
}
