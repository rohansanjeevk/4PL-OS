#!/usr/bin/env node
// Verify a 4PL OS log export on your own (issue #108). Needs only Node 18 or later; it uses none of the app's
// code, so what it checks is written out here in full:
//
//   1. canonical JSON: object keys sorted, undefined values left out, otherwise JSON.stringify;
//   2. each shipment's events are in chain order (time recorded, then id) and seals (CHAIN_SEALED) are not
//      part of the chain;
//   3. each link is SHA-256 (hex) of the previous link followed by the event's canonical JSON; the first
//      "previous link" is SHA-256 of the text "genesis". In chain version 2 (a proof's "chain" is 2; absent means
//      1) each personal field below stands in that JSON as {"$purged": H}, where H is SHA-256 of the event's
//      "nonce" (its "id" when it has no nonce), a colon, and the field's canonical JSON. A purged field already
//      holds {"$purged": H} and is used as it is, so a purge leaves every link unchanged. Personal fields:
//      TENDER_RESPONSE driverPhone; POD_CAPTURED signedBy, signature, photo, geo; SENSOR_READINGS readings;
//   4. every link in the file must match its recomputed value, and the latest seal's links (first 16 hex
//      characters each) must match the recomputed links for the events it covers; seals must chain, each
//      naming the head of the one before;
//   5. the digest is SHA-256 of the canonical JSON of the "shipments" array. It proves nothing on its own,
//      because whoever changes the file can recompute it: compare it with the digest you were sent separately.
//
// The seals show that the log was not changed in the store after it was sealed. They are in this same file, so
// a file changed after export, seals rewritten to match, passes these checks: only the digest sent separately
// shows that.
//
// Usage: node tools/verify-log.mjs export.json [client-custody.json]     exit 0 when every check passes, 1 otherwise
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
function canon(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
}
const PERSONAL = { TENDER_RESPONSE: ['driverPhone'], POD_CAPTURED: ['signedBy', 'signature', 'photo', 'geo'], SENSOR_READINGS: ['readings'] };
const isPurged = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && typeof v.$purged === 'string';
function linkText(e, chain) {
  const fields = chain >= 2 ? PERSONAL[e.type] : undefined;
  if (!fields) return canon(e);
  const o = { ...e };
  for (const f of fields)
    if (o[f] !== undefined) o[f] = { $purged: isPurged(o[f]) ? o[f].$purged : sha(`${typeof e.nonce === 'string' && e.nonce ? e.nonce : e.id}:${canon(o[f])}`) };
  return canon(o);
}
const order = (events) => events.filter((e) => e.type !== 'CHAIN_SEALED').sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

function checkShipment(p) {
  const events = order(p.events ?? []);
  let prev = sha('genesis');
  const chain = p.chain ?? 1;
  const links = events.map((e) => (prev = sha(prev + linkText(e, chain))));
  for (let i = 0; i < Math.max(links.length, (p.links ?? []).length); i++)
    if (links[i] !== p.links[i]) return `link ${i + 1} (${events[i]?.id ?? 'missing event'}) does not match its event`;
  const seals = [...(p.seals ?? [])].sort((a, b) => a.at - b.at || a.count - b.count);
  for (let i = 1; i < seals.length; i++) if (seals[i].prevSeal !== seals[i - 1].head) return `seal ${i + 1} does not follow from seal ${i}`;
  const last = seals[seals.length - 1];
  if (last) {
    if (last.count > links.length) return `the latest seal covers ${last.count} events; the file has ${links.length}`;
    for (let i = 0; i < last.count; i++) if (links[i].slice(0, 16) !== last.links[i]) return `event ${i + 1} (${events[i].id}) does not match the seal of ${new Date(last.at).toISOString()}`;
    if (links[last.count - 1] !== last.head) return 'the latest seal\'s head does not match';
    if ((last.v ?? 1) !== chain) return `the latest seal is chain version ${last.v ?? 1}; the file's links are version ${chain}`;
  }
  const purged = events.filter((e) => (PERSONAL[e.type] ?? []).some((f) => isPurged(e[f]))).length;
  return { events: links.length, sealed: last?.count ?? 0, purged };
}

const file = process.argv[2];
if (!file) {
  console.error('Usage: node tools/verify-log.mjs export.json');
  process.exit(2);
}
const x = JSON.parse(readFileSync(file, 'utf8'));
if (x.kind !== '4pl-os/log-export' || !Array.isArray(x.shipments)) {
  console.error('Not a 4PL OS log export.');
  process.exit(1);
}
let bad = 0, events = 0, sealed = 0, unsealed = 0, purged = 0;
for (const p of x.shipments) {
  const r = checkShipment(p);
  if (typeof r === 'string') {
    bad++;
    console.log(`BROKEN  ${p.shipment?.ref || p.shipment?.id}: ${r}`);
  } else {
    events += r.events;
    sealed += r.sealed;
    purged += r.purged;
    if (r.sealed < r.events) unsealed++;
  }
}
// A custody export includes the exact client copy in the digest-covered proof.
// The optional second file lets an auditor compare a separately supplied client JSON.
const clientFile = process.argv[3];
if (clientFile || x.shipments.some(p => p.custody)) {
  const p = x.shipments[0];
  const copy = p?.custody;
  if (x.shipments.length !== 1 || copy?.record?.kind !== '4pl-os/item-custody' ||
      sha(canon(copy.record)) !== copy.digest ||
      (clientFile && canon(JSON.parse(readFileSync(clientFile, 'utf8'))) !== canon(copy))) {
    console.log('BROKEN  Missing or changed custody record.');
    bad++;
  } else {
    const record = copy.record;
    const refs = [...record.history.sources, ...record.legs.flatMap(l => [...l.milestones, ...l.handovers, ...l.samples])];
    const sealed = Math.max(0, ...p.seals.map(s => s.count));
    if (record.shipmentReference !== p.shipment.ref || record.history.covered !== sealed ||
        record.history.unsealed !== p.links.length - sealed ||
        refs.some(({ link }) => !link || !Number.isInteger(link.number) || link.number < 1 || link.number > p.links.length ||
          p.links[link.number - 1] !== link.hash || link.sealed !== (link.number <= sealed))) {
      console.log('BROKEN  Custody references do not match the shipment proof.');
      bad++;
    } else {
      console.log(`Custody digest ${copy.digest}. Compare with the printed record. ${clientFile ? 'The client copy matches.' : ''}`);
    }
  }
}
const digest = sha(canon(x.shipments));
const fileDigest = x.digest === digest ? 'matches the file' : 'DOES NOT match the file';
console.log(`${x.shipments.length} shipments, ${events} events checked; ${sealed} covered by seals; ${unsealed} shipments have events recorded after their latest seal.`);
if (purged) console.log(`${purged} events had personal data purged on schedule; their links still cover what was there, and the purged values cannot be read back.`);
console.log(`Digest ${digest} (${fileDigest}). Compare it with the digest you were sent separately.`);
if (bad || x.digest !== digest) {
  console.log(`FAILED: ${bad} shipment${bad === 1 ? '' : 's'} broken${x.digest !== digest ? ', digest mismatch' : ''}.`);
  process.exit(1);
}
console.log('PASSED: every link and seal matches. This proves the file you have only if its digest is the one you were sent.');
