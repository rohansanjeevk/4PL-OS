// The Academy lesson on parcel carriers (#730): it is in the Road operations track and on the Orders tour's Parcels
// step, each step passes only on the learner's own action on sample data, and the sample invoice really gives the
// wrong-zone finding its last question asks about.
import { ok, done } from './_ok';
import { findLesson, stepPasses, type LessonCtx } from '../../src/kernel/academy';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { PARCELS_LESSON } from '../../src/kernel/lessons/parcels';
import { APP_TOURS } from '../../src/ui/apptours';
import { PARCEL_INVOICE_FIELDS, PARCEL_RATE_FIELDS, parcelFindings, planBooking, projectParcels, rateShop, readParcelInvoices, readParcelSheet, sampleInvoiceRows, sampleParcelRows, type ParcelRequest } from '../../src/kernel/parcel';
import { guessMapping, toRecords } from '../../src/kernel/sheets';
import type { KernelEvent } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 27, 8, 0);
ok('the tracks are sound with it', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('it is in the Road operations track', findLesson(TRACKS, 'rd-parcels')?.track.id === 'road');
const tour = APP_TOURS.find((t) => t.id === 'app-orders');
ok('the Orders tour offers it on the Parcels step, within 8 steps', tour?.steps.find((s) => s.click?.includes('Parcels'))?.lesson === 'rd-parcels' && tour.steps.length <= 8, `${tour?.steps.length} steps`);

// the flow the lesson walks, through the same functions the screen uses
let n = 0;
const ev = (o: Record<string, unknown>, actor = 'u1') => ({ id: `e${++n}`, aggregateId: 'parcel', occurredAt: NOW + n, recordedAt: NOW + n, source: 'manual', actor, ...o }) as unknown as KernelEvent;
const book = (es: KernelEvent[]) => projectParcels(es as never, { live: false });
const sheet = sampleParcelRows();
const read = readParcelSheet(sheet, guessMapping(toRecords(sheet).headers, PARCEL_RATE_FIELDS), new Map(), { source: 'sample', sample: true });
ok('the sample sheet publishes 3 services, as the hint says', read.services.length === 3 && !read.errors.length);
const published = read.services.map((service) => ev({ type: 'PARCEL_SERVICE_PUBLISHED', service }));
const req: ParcelRequest = { fromPin: '400001', toPin: '560034', pieces: [{ kg: 1.2, l: 30, w: 25, h: 20, cm3: 15_000, basis: 'typed' }] };
const shop = rateShop(req, book(published).services.values(), () => ({ k: 0, n: 0 }) as never);
ok('the box is charged above its 1.2 kg on every service', shop.length === 3 && shop.every((r) => r.priced.ok && r.priced.quote.chargeableKg > 1.2));

const step = (id: string) => PARCELS_LESSON.steps.find((s) => s.id === id)!;
const passes = (id: string, since: KernelEvent[]) => { const c: LessonCtx = { me: 'u1', facts: {}, startedAt: NOW, since, ui: { route: 'orders', selected: null } }; return stepPasses(step(id), c); };
const by2 = (es: KernelEvent[]) => es.map((e) => ({ ...e, actor: 'u2' }) as KernelEvent);
ok('publish: only the learner’s own sample sheet', !passes('publish', []) && passes('publish', published) && !passes('publish', by2(published)) && !passes('publish', [ev({ type: 'PARCEL_SERVICE_PUBLISHED', service: { ...read.services[0], sample: undefined } })]));

for (const s of shop) {
  const name = `${s.service.carrier} ${s.service.service}`;
  const r = planBooking(req, s.service, 'Cheapest', shop, { key: name, sample: true });
  if (!r.ok) throw new Error(r.why);
  const booked = ev({ type: 'PARCEL_BOOKED', parcel: r.parcel });
  ok(`${name}: booking passes, a colleague’s does not`, passes('book', [booked]) && !passes('book', by2([booked])));
  const tracked = ev({ type: 'PARCEL_TRACKING_SET', parcelId: r.parcel.id, tracking: 'SAMPLE-123456', via: 'typed' });
  ok(`${name}: tracking counts on the learner’s parcel only`, passes('track', [booked, tracked]) && !passes('track', [tracked]) && !passes('track', [booked]));
  const b = book([...published, booked, tracked]);
  const rows = sampleInvoiceRows(b, s.service.carrier, { canSimulate: true, now: NOW });
  const inv = readParcelInvoices(rows, guessMapping(toRecords(rows).headers, PARCEL_INVOICE_FIELDS), { via: 'sample', sample: true, now: NOW }).invoices[0];
  const imported = ev({ type: 'PARCEL_INVOICE_IMPORTED', invoice: inv });
  ok(`${name}: the invoice step wants the carrier booked with`, passes('invoice', [booked, imported]) && !passes('invoice', [imported]) && !passes('invoice', [booked, ev({ type: 'PARCEL_INVOICE_IMPORTED', invoice: { ...inv, carrier: 'Other' } })]));
  const f = parcelFindings(book([...published, booked, tracked, imported]), true);
  ok(`${name}: one wrong-zone finding, whose evidence gives both pincodes and both zones`, f.length === 1 && f[0].type === 'parcel-zone' && /400001 to 560034 is zone C/.test(f[0].evidence.join(' ')) && /Billed: zone D/.test(f[0].evidence.join(' ')), JSON.stringify(f.map((x) => x.evidence)));
}
done();
