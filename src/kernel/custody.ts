// #422. Only the explicit fields below go into the client copy. No raw events,
// document paths, actors, free-text notes, device identifiers or order descriptions.
import { canon, logExport, sha256, verify } from './chain';
import { isSourced, legCo2 } from './carbon';
import { legEstimate, legSplit } from './carbonreport';
import { LOC } from './ref';
import { journeyOf, legAt, limitsOf, readingsOf } from './sensors';
import type { PlanLine } from './stock';
import type { ShipmentState } from './types';

export const METHOD = 'ISO 14083 / GLEC structure. Whole shipment on each leg, not allocated to this item. Estimated from tonne-km, the transport method on each leg and hub handling. The range varies the transport factor only. Warehouse handling uses planned dwell.';
// Mapping boundary for future product-specific profiles. Never infer a product class from a live SKU.
function mapping(sku: string, sandbox: boolean) {
  const scope = sandbox && ['NWA-DNM-32', 'NWA-TEE-M', 'NWA-JKT-L'].includes(sku)
    ? 'Sample apparel. EU textile passport fields await the product-specific delegated act.'
    : 'No product-specific passport schema confirmed for this line.';
  return '4PL OS item custody v1. ' + scope + ' This is supporting evidence only.';
}

// An identifier may have been pasted from a spreadsheet with internal annotations.
const identifier = (s?: string) => s && /^[\p{L}\p{N}._:/-]{1,100}$/u.test(s) &&
  !/(?:margin|revenue|price|cost|(?:USD|EUR|INR|GBP)[-.:]?\d)/i.test(s) ? s : undefined;

const band = (x?: number, low?: number, high?: number) =>
  x == null ? 'missing' : low == null && high == null ? 'no limit' :
    (low != null && x < low) || (high != null && x > high) ? 'outside' : 'within';

export async function custodyOf(s: ShipmentState, lines: PlanLine[], index: number, now: number, sandbox: boolean) {
  const line = lines[index];
  if (!line) throw new Error('Choose an order line recorded on this shipment.');
  const simulated = sandbox || !!s.plan.sim || s.events.some(e => e.source === 'sim' || (e.type === 'SENSOR_READINGS' && e.provider === 'sample'));
  const verdict = await verify(s.id, s.events);
  if (verdict.status === 'broken') throw new Error('Shipment history does not match its seals. Check the history before exporting.');
  const shipmentReference = identifier(s.plan.ref) ?? 'Reference withheld';
  const log = await logExport(simulated ? 'Simulated data' : 'Live workspace', [{ id: s.id, ref: shipmentReference, events: s.events }], now);
  const proof = log.shipments[0];
  const link = (i: number) => ({ number: i + 1, hash: proof.links[i], sealed: i < verdict.covered });
  const window = journeyOf(s, now);
  const limits = limitsOf(s);
  const { tempMinC, tempMaxC, shockMaxG } = limits?.limits ?? {};
  // Keep the last upload at a given device and time, just like readingsOf.
  const uploads = new Map<string, number>();
  const positions = new Map(proof.events.map((e, i) => [e.id, i]));
  for (const e of s.events) {
    if (e.type === 'SENSOR_READINGS') for (const t of e.readings?.t ?? []) uploads.set(e.deviceId + '|' + t, positions.get(e.id)!);
  }
  const readings = window ? readingsOf(s, now).filter(r =>
    r.t >= window.from && r.t <= window.to && (r.tempC != null || r.shockG != null),
  ) : [];
  const legs = s.legs.map(l => {
    const gaps: string[] = [];
    const steps = l.milestones.filter(m => m.code !== 'BOOKED');
    const first = steps[0];
    const last = steps[steps.length - 1];
    const from = first?.act;
    const until = last !== first ? last?.act : undefined;
    if (!identifier(l.partyId)) gaps.push('No carrier recorded');
    if (!identifier(l.from) || !identifier(l.to)) gaps.push('Route identifiers incomplete');
    if (from == null) gaps.push('No actual start');
    if (until == null) gaps.push('No actual end');
    const handovers = proof.events.flatMap((e, i) => {
      if (!('legSeq' in e) || e.legSeq !== l.seq) return [];
      if (e.type === 'POD_CAPTURED') return [{ kind: e.stage === 'pickup' ? 'Pickup capture' : 'Delivery capture', at: e.capturedAt, link: link(i) }];
      if (e.type === 'POD_UPLOADED') return [{ kind: 'Delivery proof uploaded', at: e.occurredAt, link: link(i) }];
      if (e.type === 'MILESTONE' && e.classifier === 'ACT' && e.pod) return [{ kind: 'Proof marked on milestone', at: e.at, link: link(i) }];
      return [];
    });
    if (!handovers.length) gaps.push('No handover proof');
    const milestones = steps.flatMap(m => {
      if (m.act == null) return [];
      const i = proof.events.findIndex(e => e.type === 'MILESTONE' && e.classifier === 'ACT' && e.legSeq === l.seq &&
        e.code === m.code && e.at === m.act && e.recordedAt === m.actRecordedAt);
      return [{ code: m.code, at: m.act, link: i < 0 ? null : link(i) }];
    });
    const samples = readings.filter(r => legAt(s, r.t) === l.seq).map(r => ({
      at: r.t, tempC: r.tempC, shockG: r.shockG, temperature: band(r.tempC, tempMinC, tempMaxC), shock: band(r.shockG, undefined, shockMaxG),
      link: link(uploads.get(r.deviceId + '|' + r.t)!),
    }));
    if (!samples.some(r => r.tempC != null)) gaps.push('No temperature readings');
    if (!samples.some(r => r.shockG != null)) gaps.push('No shock readings');
    const canEstimate = s.plan.weightKg > 0 && !!l.partyId && (l.mode === 'warehouse' ? l.milestones.length >= 2 : LOC[l.from] && LOC[l.to]);
    const estimate = canEstimate ? legEstimate(s, l) : null;
    const known = !!estimate && Object.values(estimate).every(Number.isFinite);
    // a leg on a carrier figure or an entered GLEC default keeps that part apart; other legs' records are unchanged
    const split = known && isSourced(legCo2(s, l)) ? legSplit(s, l) : null;
    const co2eKg = split ? (split.estimated.kg > 0 ? split.estimated : null) : known ? estimate : null;
    if (!known) gaps.push('Missing inputs for emissions');
    return {
      sequence: l.seq, mode: l.mode, origin: identifier(l.from), destination: identifier(l.to), assignedCarrier: identifier(l.partyId),
      from, until, milestones, handovers, samples, co2eKg, ...(split ? { co2eMeasuredKg: split.measured } : {}), gaps,
      factorMethod: known ? legCo2(s, l).factor?.publicMethod ?? 'Warehouse dwell' : null,
    };
  });
  const sources = proof.events.flatMap((e, i) =>
    e.type === 'SHIPMENT_CREATED' || e.type === 'SENSOR_LIMITS_SET' || e.type === 'MITIGATION' ? [{ type: e.type, link: link(i) }] : []);
  const record = {
    kind: '4pl-os/item-custody', version: 1, mapping: mapping(line.sku, sandbox), shipmentReference, simulated, asOf: now,
    item: { line: index + 1, sku: identifier(line.sku), quantity: line.qty, purchaseOrder: identifier(line.po), source: s.plan.lines?.length ? 'Shipment booking' : 'Linked order outside shipment chain' },
    history: { status: verdict.status, sealedAt: verdict.sealedAt, covered: verdict.covered, unsealed: verdict.since, sources },
    limits: { source: limits?.from ?? 'none', tempMinC, tempMaxC, shockMaxG },
    method: METHOD, legs,
  };
  const client = { record, digest: await sha256(canon(record)) };
  // The standard audit digest covers the complete client copy alongside the original evidence.
  const shipments = [{ ...proof, custody: client }];
  const audit = { ...log, shipments, digest: await sha256(canon(shipments)) };
  return { client, audit };
}

export type CustodyBundle = Awaited<ReturnType<typeof custodyOf>>;
