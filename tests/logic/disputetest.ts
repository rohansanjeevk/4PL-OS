// Freight audit dispute packs (#415): a flagged detention charge gets a pack with the contract passage, the dock gate
// times and the driver's proof of delivery; what the OS does not hold is listed as missing; the rule-based letter
// quotes each passage exactly; a reworded letter that changes a passage or adds a figure is refused; the letter and
// what was attached are recorded on the invoice's dispute; and the contract reader keeps its passages on the card.
import { ok, done } from './_ok';
import { chargeFromText, matchInvoices, projectAudit, type Invoice, type RateCard } from '../../src/kernel/audit';
import { gatesFrom } from '../../src/kernel/surcharges';
import { projectDocks, dayStart } from '../../src/kernel/docks';
import { SAMPLE_CONTRACT, draftCards, readByRules, verify } from '../../src/kernel/contract';
import { exactMoney } from '../../src/kernel/intl';
import { SIM_NOTE, buildPack, disputeRecord, keptPassages, letterProblem, missingQuotes, packManifest, ruleLetter } from '../../src/kernel/dispute';

const H = 36e5;
const D = 864e5;
const IST = 5.5 * H;
const now = Date.UTC(2026, 11, 17, 6, 30);
const mon = Date.UTC(2026, 11, 14) - IST;
let n = 1;
const E = (x: any) => ({ id: 'e' + n, aggregateId: '_t', shipmentId: '_t', occurredAt: n, recordedAt: n++, source: 'manual', actor: 'admin', ...x }) as any;

// ---- the contract reader keeps the exact passages on the card ----
const read = verify(SAMPLE_CONTRACT, readByRules(SAMPLE_CONTRACT));
const drafted = draftCards(read.terms, {}, new Map()).cards[0];
const pd = drafted?.passages?.find((p) => p.code === 'DETENTION');
ok('a card read from a contract carries the passage for each charge', !!pd && /Detention: 7 free days from gate-out/.test(pd.text) && SAMPLE_CONTRACT.includes(pd.text), JSON.stringify(drafted?.passages));
ok('the base rate and demurrage passages are kept too, one per charge', !!drafted?.passages?.some((p) => p.code === 'BASE') && !!drafted?.passages?.some((p) => p.code === 'DEMURRAGE') && new Set(drafted!.passages!.map((p) => p.code)).size === drafted!.passages!.length);
ok('a passage the reader could not find in the document is not kept', !draftCards(read.terms.map((t) => (t.kind === 'detention' ? { ...t, at: -1 } : t)), {}, new Map()).cards[0].passages?.some((p) => p.code === 'DETENTION'));
const roadCard = draftCards(read.terms.map((t) => (t.kind === 'base' ? { ...t, mode: 'road' as const } : t)), {}, new Map()).cards[0];
ok('a road card read from the same contract carries no ocean passages', !!roadCard && !roadCard.passages?.some((p) => p.code === 'DETENTION' || p.code === 'DEMURRAGE' || p.code === 'THC' || p.code === 'FUEL') && !!roadCard.passages?.some((p) => p.code === 'BASE'), JSON.stringify(roadCard?.passages));
ok('the injected line is never a passage', !drafted?.passages?.some((p) => /automated reader/i.test(p.text)));

// ---- one road shipment into a dock (as in surchargetest) ----
const day0 = dayStart('BHW', now);
const slot = day0 + 14 * H;
const pick = mon + 30 * H;
const PASSAGE = 'Detention: 4 free hours at the consignee from gate arrival, thereafter INR 500 per hour or part of an hour.';
const capture = { id: 'pod1', type: 'POD_CAPTURED', shipmentId: 's2', aggregateId: 's2', legSeq: 1, captureId: 'cap-1', signedBy: 'R. Patil', capturedAt: slot + 3 * H, receivedAt: slot + 3.1 * H, photo: { path: 'team/s2/cap-1/photo.jpg', sha256: 'a'.repeat(64) }, signature: { path: 'team/s2/cap-1/sign.png', sha256: 'b'.repeat(64) }, milestone: 'recorded', occurredAt: slot + 3 * H, recordedAt: slot + 3.1 * H, source: 'driver', actor: 'driver:L-1' };
const ship = (id: string, events: any[] = [], podUploaded = true): any => ({
  id,
  plan: { ref: id.toUpperCase(), refs: {}, clientId: 'KES', weightKg: 8000, origin: 'GGN', destination: 'BHW' },
  legs: [{ seq: 1, mode: 'road', from: 'GGN', to: 'BHW', partyId: 'TCI', details: {}, milestones: [{ code: 'PICKED_UP', plannedAt: pick, act: pick }, { code: 'DELIVERED', plannedAt: slot, act: slot + 9 * H }] }],
  actualDelivery: slot + 9 * H,
  podUploaded,
  plannedEta: slot,
  predictedEta: slot,
  events,
});
const ships = new Map([
  ['s2', ship('s2', [capture])],
  ['s4', ship('s4', [], true)],
]);
const card: RateCard = {
  id: 'rc:TCI:GGN:BHW',
  version: 3,
  partyId: 'TCI',
  from: 'GGN',
  to: 'BHW',
  mode: 'road',
  ccy: 'INR',
  basis: 'trip',
  base: { '*': 100000 },
  charges: [],
  fuel: { baseInrPerL: 90, stepInr: 1, pctPerStep: 0.5 },
  extras: [{ code: 'DETENTION', unit: 'hour', rate: 500, ccy: 'INR', freeH: 4, note: 'typed by a person' }],
  validFrom: now - 100 * D,
  validTo: now + 100 * D,
  source: 'TCI contract 2026.pdf',
  passages: [{ code: 'DETENTION', text: PASSAGE }],
};
const inv = (id: string, sid: string, lines: [string, number][]): Invoice => ({ id, partyId: 'TCI', number: `TCI-${id}`, date: now, ccy: 'INR', lines: lines.map(([d, a], i) => ({ n: i + 1, code: chargeFromText(d), description: d, ref: sid.toUpperCase(), amount: a })), total: lines.reduce((a, [, x]) => a + x, 0) });
const evs = [
  E({ type: 'RATECARD_PUBLISHED', card }),
  E({ type: 'DIESEL_PRICE_SET', prices: [{ weekStart: mon, inrPerL: 92.5 }], source: 'hand' }),
  E({ type: 'DOCK_SETUP_SET', sites: [{ site: 'BHW', docks: 2, slotMin: 60, openFrom: 6, openTo: 22, freeH: 2 }] }),
  E({ type: 'DOCK_BOOKED', appts: [{ id: 'a2', site: 'BHW', dock: 2, start: slot, sid: 's2' }, { id: 'a4', site: 'BHW', dock: 1, start: slot, sid: 's4' }] }),
  // s2: 3 h on site, inside the 4 free hours; s4: 7 h on site
  E({ type: 'DOCK_GATE', rows: [{ apptId: 'a2', arrivedAt: slot, releasedAt: slot + 3 * H }, { apptId: 'a4', arrivedAt: slot, releasedAt: slot + 7 * H }] }),
  // detention billed inside free time (over), and a fuel surcharge above the clause (over)
  E({ type: 'INVOICE_RECEIVED', invoice: inv('i2', 's2', [['Line haul', 100000], ['Fuel surcharge', 1600], ['Detention at consignee', 400]]) }),
  // s4: detention over the 3 h due, and no proof of delivery from the driver link
  E({ type: 'INVOICE_RECEIVED', invoice: inv('i4', 's4', [['Line haul', 100000], ['Detention', 4000]]) }),
];
const gates = gatesFrom(projectDocks(evs, ships, now));
const p = projectAudit(evs, ships, new Map(), gates);
const r = matchInvoices(p);
const i2 = r.invoices.find((i) => i.id === 'i2')!;
ok('the detention billed inside free time is flagged', i2.matches.find((m) => m.code === 'DETENTION')?.status === 'over');
const ctx = { shipments: ships, cards: p.cards, contractFor: r.contractFor, gates, simulated: false };
const pack = buildPack(i2, ctx);
const det = pack.lines.find((l) => l.code === 'DETENTION')!;

ok('the pack holds the flagged lines only', pack.lines.length === 2 && pack.lines.every((l) => l.code === 'DETENTION' || l.code === 'FUEL') && pack.amount === 1000, JSON.stringify(pack.lines.map((l) => [l.code, l.disputed])));
ok('the detention line carries the contract passage exactly, and the document it came from', det.passage?.text === PASSAGE && det.passage.doc === 'TCI contract 2026.pdf');
ok('it names the rate card version that applied and who published it', det.basis?.kind === 'ratecard' && det.basis.version === 3 && det.basis.publishedBy === 'admin');
ok('it carries the gate arrival and release from the dock’s gate times', det.times.length === 2 && det.times[0].at === slot && det.times[1].at === slot + 3 * H && det.times.every((t) => /gate times/.test(t.source)), JSON.stringify(det.times));
ok('it carries the driver’s proof of delivery with the file paths and fingerprints', det.pod?.signedBy === 'R. Patil' && det.pod.photo.path === 'team/s2/cap-1/photo.jpg' && det.pod.photo.sha256 === 'a'.repeat(64) && det.pod.driver === 'L-1');
ok('nothing is missing for the detention line', det.missing.length === 0, JSON.stringify(det.missing));
ok('a person’s note on the card is not quoted as the contract', !JSON.stringify(pack).includes('typed by a person'));
const fuel = pack.lines.find((l) => l.code === 'FUEL')!;
ok('a line with no passage lists the passage as missing, never a stand-in', !fuel.passage && fuel.missing.some((m) => /contract passage for fuel/.test(m) && /found none on rate card v3/.test(m)), JSON.stringify(fuel.missing));
ok('the pack’s missing list names the line', pack.missing.some((m) => m.line === fuel.n));
ok('the proof of delivery is attached once, photo and signature with their fingerprints', pack.attached.filter((a) => a.kind === 'pod-photo').length === 1 && pack.attached.some((a) => a.kind === 'pod-signature' && a.sha256 === 'b'.repeat(64)));

// no proof of delivery from the driver link
const p4 = buildPack(r.invoices.find((i) => i.id === 'i4')!, ctx);
const d4 = p4.lines.find((l) => l.code === 'DETENTION')!;
ok('a POD marked received but not held is listed as missing, not attached', !d4.pod && d4.missing.some((m) => /marked received, but the OS holds no copy/.test(m)) && !p4.attached.some((a) => a.kind.startsWith('pod')), JSON.stringify(d4.missing));
// no release time: the time is listed as missing, not estimated
const noRelease = new Map(gates);
noRelease.set('s2', { ...gates.get('s2')!, releasedAt: undefined });
const pNR = buildPack(i2, { ...ctx, gates: noRelease }).lines.find((l) => l.code === 'DETENTION')!;
ok('a gate time the OS does not hold is listed as missing, never estimated', pNR.times.length === 1 && pNR.missing.some((m) => /gate release time/.test(m)));
// a card not read from a contract
const typed = matchInvoices(projectAudit(evs.map((e) => (e.type === 'RATECARD_PUBLISHED' ? { ...e, card: { ...card, passages: undefined, source: undefined } } : e)), ships, new Map(), gates));
const pT = buildPack(typed.invoices.find((i) => i.id === 'i2')!, { ...ctx, cards: projectAudit(evs.map((e) => (e.type === 'RATECARD_PUBLISHED' ? { ...e, card: { ...card, passages: undefined } } : e)), ships, new Map(), gates).cards, contractFor: typed.contractFor });
ok('a card typed in or from a sheet has no passage, and the pack says why', pT.lines.every((l) => !l.passage) && pT.missing.some((m) => /was not read from a contract/.test(m.what)));

// a charge outside the contract: its reason says what the card allows, and no passage is reported missing
const iU = matchInvoices(projectAudit([...evs, E({ type: 'INVOICE_RECEIVED', invoice: inv('i5', 's2', [['Unloading charges', 2500]]) })], ships, new Map(), gates)).invoices.find((i) => i.id === 'i5')!;
const pU = buildPack(iU, ctx).lines[0];
ok('a charge with no contract basis is not short of a passage: the absence is the point', pU.status === 'unexpected' && !pU.missing.some((m) => /contract passage/.test(m)) && /allows/.test(pU.why), JSON.stringify(pU));

// ---- a hand edit keeps only the passages whose terms did not change ----
const withBase = { ...card, passages: [{ code: 'BASE' as const, text: 'Base rate INR 1,00,000 per trip.' }, { code: 'DETENTION' as const, text: PASSAGE }] };
ok('an unchanged card keeps its passages', keptPassages(withBase, { ...withBase })?.length === 2);
const editedDet = keptPassages(withBase, { ...withBase, extras: [{ code: 'DETENTION', unit: 'hour', rate: 600, ccy: 'INR', freeH: 4 }] });
ok('editing detention drops the detention passage and keeps the base one', editedDet?.length === 1 && editedDet[0].code === 'BASE');
ok('editing the base rate drops the base passage', !keptPassages(withBase, { ...withBase, base: { '*': 110000 } })?.some((p) => p.code === 'BASE'));

// ---- the letter ----
const letter = ruleLetter(pack);
ok('the rule-based letter quotes the passage exactly, in quotation marks', letter.body.includes(`“${PASSAGE}”`) && missingQuotes(pack, letter.body).length === 0);
ok('the letter gives the gate times and the proof of delivery', /Gate arrival at Bhiwandi/.test(letter.body) && /Gate release at Bhiwandi/.test(letter.body) && /received by R\. Patil/.test(letter.body));
ok('the letter lists what is attached', /Attached:\n- Line 3: contract passage for detention, from TCI contract 2026\.pdf\n- Rate card v3 for lines 2, 3/.test(letter.body) && /Line 3: Gate arrival at Bhiwandi DC; Gate release at Bhiwandi DC/.test(letter.body) && /Proof of delivery photo for S2/.test(letter.body), letter.body);
ok('the rule-based letter passes its own check', letterProblem(pack, letter.body) === null);
ok('a reworded letter that paraphrases the passage is refused', letterProblem(pack, letter.body.replace(PASSAGE, 'Detention is charged after four free hours.'))?.includes('does not quote') === true);
ok('spacing differences in a quoted passage are allowed', letterProblem(pack, letter.body.replace(PASSAGE, PASSAGE.replace(/ /g, '\n  '))) === null);
ok('a reworded letter with a figure the pack does not have is refused', /figures the pack does not/.test(letterProblem(pack, `${letter.body}\nWe also note a late fee of 7777.`) ?? ''));
const simPack = buildPack(i2, { ...ctx, simulated: true });
const simLetter = ruleLetter(simPack);
ok('a practice pack says so in its letter, subject and evidence file', simLetter.body.startsWith(`[${SIM_NOTE}]`) && /practice data/.test(simLetter.subject) && packManifest(simPack).includes(SIM_NOTE));
ok('a reworded practice letter that drops the notice is refused', /practice-data notice/.test(letterProblem(simPack, simLetter.body.replace(`[${SIM_NOTE}]`, '')) ?? ''));

// ---- amounts with paise add up as printed (#1574) ----
ok('an amount shows its paise when there are any, and none when there are not', exactMoney(43500.5, 'INR') === '₹43,500.50' && exactMoney(52000, 'INR') === '₹52,000' && exactMoney(1200, 'USD') === 'US$1,200' && exactMoney(1200.05, 'EUR') === '€1,200.05' && exactMoney(0.1 + 0.2, 'INR') === '₹0.30' && exactMoney(99.999, 'INR') === '₹100', [exactMoney(1200, 'USD'), exactMoney(99.999, 'INR')].join());
ok('a price per unit keeps the places it was agreed at', exactMoney(12.345, 'INR', 4) === '₹12.345' && exactMoney(12.5, 'INR', 4) === '₹12.50' && exactMoney(12, 'INR', 4) === '₹12');
const letterFor = (base: number, billed: [string, number][]) => {
  const list = evs.map((e) => (e.type === 'RATECARD_PUBLISHED' ? { ...e, card: { ...card, base: { '*': base } } } : e)).filter((e) => e.type !== 'INVOICE_RECEIVED');
  const a = projectAudit([...list, E({ type: 'INVOICE_RECEIVED', invoice: inv('i9', 's2', billed) })], ships, new Map(), gates);
  const m = matchInvoices(a);
  const k = buildPack(m.invoices.find((i) => i.id === 'i9')!, { ...ctx, cards: a.cards, contractFor: m.contractFor });
  return { pack: k, body: ruleLetter(k).body };
};
const read2 = (x: string) => Math.round(Number(x.replace(/,/g, '')) * 100);
/** Every line of the letter, and its total, checked from the printed text alone, in paise. */
const addsUp = (body: string) => {
  const lines = [...body.matchAll(/Billed ₹([\d,.]+), payable ₹([\d,.]+), in dispute ₹([\d,.]+)\. /g)].map((x) => x.slice(1).map(read2));
  const total = /Total in dispute: ₹([\d,.]+)\. /.exec(body);
  return lines.length > 0 && !!total && lines.every(([b, q, d]) => b - q === d) && lines.reduce((a, l) => a + l[2], 0) === read2(total[1]);
};
const pp = letterFor(43500.5, [['Line haul', 52000], ['Detention at consignee', 400.25]]);
ok('a letter on a price with paise says ₹43,500.50, and its amounts add up as printed', pp.body.includes('Billed ₹52,000, payable ₹43,500.50, in dispute ₹8,499.50. ') && pp.body.includes('₹43,500.50 per trip') && pp.body.includes('Total in dispute: ₹8,899.75. ') && addsUp(pp.body), pp.body);
let checked = 0;
let wrong = '';
for (let i = 0; i < 200; i++) {
  const x = letterFor(40000 + i * 37.13, [['Line haul', 52000 + i * 11.37], ['Fuel surcharge', 1600 + i * 3.19], ['Detention at consignee', 400 + i * 0.01]].map(([d, a]) => [d, +(a as number).toFixed(2)]) as [string, number][]);
  checked += x.pack.lines.length;
  if (!addsUp(x.body)) wrong ||= x.body;
}
ok('so do 200 others, fuel by the clause included', checked > 500 && !wrong, `${checked} lines. ${wrong}`);
ok('whole amounts have no decimals', !/₹[\d,]+\.\d/.test(ruleLetter(letterFor(100000, [['Line haul', 120000]]).pack).body));

// ---- the evidence file and the record on the dispute ----
const man = JSON.parse(packManifest(pack));
ok('the evidence list has paths and fingerprints, no links', man.lines[1].proofOfDelivery.photo.path === 'team/s2/cap-1/photo.jpg' && !/https?:/.test(packManifest(pack)));
const rec = disputeRecord(pack, { ...letter, by: 'rules' });
const after = matchInvoices(projectAudit([...evs, E({ type: 'INVOICE_DISPUTED', invoiceId: 'i2', lines: pack.lines.map((l) => l.n), amount: pack.amount, note: letter.body.slice(0, 2000), ...rec })], ships, new Map(), gates));
const d = after.invoices.find((i) => i.id === 'i2')!.dispute!;
ok('the letter and what was attached are recorded on the invoice’s dispute', d.letter?.by === 'rules' && d.letter.body === letter.body && d.attached?.length === pack.attached.length && d.missing?.length === pack.missing.length && d.attached.some((a) => a.sha256 === 'a'.repeat(64)));
const old = matchInvoices(projectAudit([...evs, E({ type: 'INVOICE_DISPUTED', invoiceId: 'i2', lines: [3], amount: 400, note: 'old dispute' })], ships, new Map(), gates));
ok('a dispute recorded before packs existed still reads', old.invoices.find((i) => i.id === 'i2')!.dispute?.note === 'old dispute' && old.invoices.find((i) => i.id === 'i2')!.dispute?.letter === undefined);

done();
