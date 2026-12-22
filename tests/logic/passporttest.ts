// The battery passport preparation file (#1037): a gap is flagged, a step not yet due is not, nothing the maker supplies is
// ever filled in, no money or private detail gets in, and our QR reference reads back.
import { ok, done } from './_ok';
import { planLessonStart } from '../../src/kernel/academy';
import { applyFactors } from '../../src/kernel/carbonfactors';
import { custodyOf } from '../../src/kernel/custody';
import { H } from '../../src/kernel/ids';
import { batteryExport, PASSPORT_TRACK } from '../../src/kernel/lessons/passport';
import { askedFor, chainGaps, DATA_POINTS, HANDOVER_WAIT_H, PASSPORT_LABEL, PASSPORT_SOURCES, passportOf } from '../../src/kernel/passport';
import { passportCode, passportUrl, readPassportRef } from '../../src/kernel/passportlink';
import { project } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 22, 8, 0);
const input = { learner: 'u1', lessonId: 'battery-passport', attempt: 1, now: NOW };
const sit = batteryExport(input);
const id = String(sit.facts.shipmentId);
const build = async (events: KernelEvent[], now = NOW) => {
  const s = project(events, now).get(id)!;
  const custody = (await custodyOf(s, s.plan.lines!, 0, now, true)).client;
  return { s, custody, ...(await passportOf(s, custody, true)) };
};
const { s, custody, file, digest } = await build(sit.events);

// ---------- the practice case ----------
ok('the case is deterministic', JSON.stringify(sit) === JSON.stringify(batteryExport(input)));
ok('the case is older than its start, with unique ids', sit.events.every((e) => e.recordedAt < NOW && e.source === 'sim') && new Set(sit.events.map((e) => e.id)).size === sit.events.length);
ok('the lesson is refused outside the sandbox', !planLessonStart(PASSPORT_TRACK.lessons[0], PASSPORT_TRACK.id, { ...input, canSimulate: false }).ok);
ok('the case is delivered', s.actualDelivery != null);

// ---------- the file ----------
ok('labelled a preparation file and simulated', file.label === PASSPORT_LABEL && file.simulated);
ok('every leg has its holder', file.holders.length === 3 && file.holders.every((h) => !!h.holder));
ok('the missing end of the ocean leg is flagged, and only there', file.gaps.filter((g) => g.kind === 'no-end').map((g) => g.leg).join() === String(sit.facts.gapLeg));
ok('its missing hand-over proof is flagged, the others are not', file.gaps.filter((g) => g.kind === 'no-proof').map((g) => g.leg).join() === String(sit.facts.gapLeg));
ok('each leg carries its estimate with a range', file.holders.every((h) => h.co2eKg && h.co2eKg.lo < h.co2eKg.kg && h.co2eKg.kg < h.co2eKg.hi));
ok('the warm reading and the knock are listed', file.conditions.outside.some((x) => x.tempC === 38) && file.conditions.outside.some((x) => x.shockG === 7));
ok('no money or private detail', !/margin|cost|price|revenue|"actor"|SIM-/i.test(JSON.stringify({ ...file, missing: [] })));
ok('the same record gives the same digest', digest === (await build(sit.events)).digest);

// ---------- what others supply ----------
ok('the data points are numbered without a break', DATA_POINTS.every((p, i) => p.n === i + 1) && DATA_POINTS.length === 71);
ok('every need is a known one', DATA_POINTS.every((p) => Object.values(p.need).every((x) => 'ROCUNX'.includes(x) && x.length === 1)));
ok('every data point is missing, none is filled in', file.missing.length === DATA_POINTS.length && file.missing.every((p) => p.value === null));
ok('our records are evidence for three points only', file.missing.filter((p) => p.evidence).map((p) => p.n).join() === '7,69,70');
ok('a category lists only what it is asked for', askedFor(file.missing, 'ev').some((p) => p.n === 33) && !askedFor(file.missing, 'lmt').some((p) => p.n === 33) && !askedFor(file.missing, 'ev').some((p) => p.n === 17));
ok('sources are the EU’s own pages, each with the date read', PASSPORT_SOURCES.every((x) => /^https:\/\/[a-z-]+(\.ec)?\.europa\.eu\//.test(x.url) && /^\d{4}-\d\d-\d\d$/.test(x.readOn)));

// ---------- refusals ----------
ok('refused outside the sandbox', await passportOf(s, custody, false).then(() => false, () => true));
const jeans = { ...custody, record: { ...custody.record, item: { ...custody.record.item, sku: 'NWA-DNM-32' } } };
ok('refused for an item not recorded as a battery', await passportOf(s, jeans, true).then(() => false, () => true));

// ---------- the chain rule ----------
const legs = custody.record.legs;
const plan = (seq: number) => s.legs.find((l) => l.seq === seq)!.milestones;
const whole = legs.map((l) => (l.until == null ? { ...l, until: legs[2].from! - H, handovers: legs[2].handovers } : l));
const near = whole.map((l, i) => (i === 1 ? { ...l, from: whole[0].until! + H } : l));
ok('a complete chain has no gaps', chainGaps(near, s, NOW).length === 0, JSON.stringify(chainGaps(near, s, NOW)));
const waited = near.map((l, i) => (i === 1 ? { ...l, from: whole[0].until! + (HANDOVER_WAIT_H + 2) * H } : l));
ok('a long wait between holders is a gap, with its hours', chainGaps(waited, s, NOW).map((g) => g.kind + g.hours).join() === `wait${HANDOVER_WAIT_H + 2}`);
ok('two holders at once is a gap', chainGaps(near.map((l, i) => (i === 1 ? { ...l, from: whole[0].until! - H } : l)), s, NOW).some((g) => g.kind === 'overlap'));
ok('a missing holder and a place that does not match are gaps', (() => { const k = chainGaps(near.map((l, i) => (i === 1 ? { ...l, assignedCarrier: undefined, origin: 'AEJEA' } : l)), s, NOW).map((g) => g.kind); return k.includes('no-holder') && k.includes('place'); })());
{
  // the ocean leg under way: its end and the last leg are not due, so neither is a gap
  const at = plan(2)[1].plannedAt + H;
  const early = await build(sit.events.filter((e) => e.recordedAt <= at), at);
  ok('steps that are not due yet are not gaps', early.file.gaps.every((g) => g.leg === 1), JSON.stringify(early.file.gaps));
}

// ---------- the reference ----------
const r = { shipmentId: id, line: 1 };
ok('our reference reads back from the code and from a link', JSON.stringify(readPassportRef(passportCode(r))) === JSON.stringify(r) && JSON.stringify(readPassportRef(passportUrl('https://example.test/app/#tower', r))) === JSON.stringify(r));
ok('anything else is not ours', [`4PL1/${id}/-/1/2`, 'shipments', '#shipments', '4PLDPP/x/0', '4PLDPP//1', ''].every((x) => readPassportRef(x) === null));
// ---------- a carrier figure on one leg (#1150) ----------
const sourced = s.legs.find((l) => l.mode === 'ocean')!;
const factor = { type: 'EMISSION_FACTOR_SET', row: { mode: 'ocean', partyId: sourced.partyId, source: 'carrier sheet', version: '1', month: '2026-11', grams: 11 } } as unknown as KernelEvent;
applyFactors([factor]);
const split = await build(sit.events);
applyFactors([]);
const own = split.file.holders.find((h) => h.leg === sourced.seq)!;
ok('a leg on a carrier figure keeps its measured part apart from the handling estimate', !!own.co2eMeasuredKg && own.co2eMeasuredKg.kg > 0 && !!own.co2eKg && own.co2eKg.kg < own.co2eMeasuredKg.kg);
ok('the other legs read as before, and the record needs no sourced factor to be the same', split.file.holders.filter((h) => h.leg !== sourced.seq && h.mode !== 'ocean').every((h) => !('co2eMeasuredKg' in h)) && file.holders.every((h) => !('co2eMeasuredKg' in h)));

done();
