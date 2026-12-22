// The synthetic 4PL test as a unit test (#477): two small generated businesses, scored, with the bars each
// workflow met when it was built. The full run over many businesses is the diagnostic `pnpm check synth4pl`.
// Known gaps (party names on documents, unknown ports, coordinates outside the country, unplaceable addresses)
// are their own issues and are not asserted here.
import { ok, done } from './_ok';
import { buildSynth4pl } from '../synth/synth4pl';
import { evaluate, type Score } from '../synth/evaluate';
import { hash } from '../../src/kernel/ids';

const now = Date.UTC(2026, 11, 19, 6, 30);
const a = buildSynth4pl({ seed: 7, now, scale: 0.5 });
const b = buildSynth4pl({ seed: 7, now, scale: 0.5 });
const c = buildSynth4pl({ seed: 8, now, scale: 0.5 });
const sig = (s: typeof a) => hash(JSON.stringify(s.events.map((e) => e.id)) + JSON.stringify(s.truth.planted));
ok('the same seed gives the same business', sig(a) === sig(b));
ok('another seed gives another business', sig(a) !== sig(c));
ok('a business has clients, carriers, lanes, shipments and invoices', a.truth.shipments.length > 1000 && a.invoices.length > 900, `${a.truth.shipments.length} shipments, ${a.invoices.length} invoices`);
ok('every planted problem is logged with what it is', a.truth.planted.every((p) => p.kind && p.detail));

const runs: Score[] = [evaluate(a, 7), evaluate(c, 8)];
const area = (name: string) => runs.map((r) => r.areas.find((x) => x.area.startsWith(name))!);
const sum = (xs: { caught?: number; missed?: number; falseAlarms?: number; cleanChecked?: number }[]) => xs.reduce((t, x) => ({ c: t.c + (x.caught ?? 0), m: t.m + (x.missed ?? 0), f: t.f + (x.falseAlarms ?? 0), n: t.n + (x.cleanChecked ?? 0) }), { c: 0, m: 0, f: 0, n: 0 });
const kind = (k: string) => runs.reduce((t, r) => ({ c: t.c + (r.byKind[k]?.caught ?? 0), m: t.m + (r.byKind[k]?.missed ?? 0) }), { c: 0, m: 0 });

const tr = sum(area('Shipment tracking'));
ok('tracking: 95% or more of planted problems raise the right exception', tr.c / (tr.c + tr.m) >= 0.95, `${tr.c} of ${tr.c + tr.m}`);
ok('tracking: wrong alarms on 1% of clean shipments or fewer', tr.f / tr.n <= 0.01, `${tr.f} of ${tr.n}`);
const au = sum(area('Freight audit'));
ok('audit: 90% or more of planted invoice problems caught', au.c / (au.c + au.m) >= 0.9, `${au.c} of ${au.c + au.m}`);
ok('audit: 1% of clean invoices or fewer sent to review', au.f / au.n <= 0.01, `${au.f} of ${au.n}`);
for (const k of ['duplicate_invoice', 'rebilled_line', 'unexpected_charge', 'billed_without_pod', 'billed_before_delivery', 'old_rate_after_revision', 'gst_on_reverse_charge', 'gst_wrong_amount']) {
  const x = kind(k);
  ok(`audit: every ${k.replace(/_/g, ' ')} caught`, x.m === 0, `${x.c} of ${x.c + x.m}`);
}
const dc = sum(area('Documents'));
ok('documents: 2% of clean document sets or fewer flagged', dc.f / dc.n <= 0.02, `${dc.f} of ${dc.n}`);
for (const k of ['doc_weight', 'doc_pieces', 'doc_container', 'doc_hs', 'doc_value']) {
  const x = kind(k);
  ok(`documents: every ${k.slice(4)} difference found`, x.m === 0, `${x.c} of ${x.c + x.m}`);
}
const ew = sum(area('E-way bill'));
ok('e-way bills: every planted problem found, no wrong flags', ew.m === 0 && ew.f === 0, `${ew.c} of ${ew.c + ew.m}, ${ew.f} wrong`);
for (const name of ['Client order sheet', 'Carrier rate sheet', 'TDS', 'Carrier data quality', 'Reports', 'Ask the OS', 'Client portal', 'Team roles', 'Sea distances', 'Lanes map']) {
  const xs = area(name);
  ok(`${name}: works on both businesses`, xs.every((x) => x.status === 'works'), xs.map((x) => `${x.status}: ${x.note.slice(0, 200)}`).join(' / '));
}
done();
