// Uncovered stable exports of kernel/intake.ts and kernel/sla.ts, directly. The sample-file
// detection and basic parseWhen cases in diagnosticpropertiestest (#1112) are not repeated here;
// this file pins the parsing, mapping and cleaning edges those scenarios never reach.
import { ok, done } from './_ok';
import {
  TEMPLATES, codeFromText, genericCandidate, mappedCandidate, parseCsv, parseWhen,
  resolveLocation, sampleEmail, sampleFile, zonedToUtc,
} from '../../src/kernel/intake';
import {
  CLIENT_PROFILES, MODE_SLA, SEVERITIES, SLA_EVENT_FAMILY, applySla, cleanClocks, cleanMode,
  cleanProfile, defaultProfile, exceptionHours, isLate,
} from '../../src/kernel/sla';
import type { ShipmentState } from '../../src/kernel/types';

const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// --- parseCsv: delimiter choice, quoting, blank rows ---
ok('csv strips a BOM and reads semicolon files', eq(parseCsv('\uFEFFa;b\n"x;y";2'), [['a', 'b'], ['x;y', '2']]));
ok('csv reads tab files when the header has no comma', eq(parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]));
ok('csv keeps quoted commas, doubled quotes and newlines, trims cells, drops blank rows',
  eq(parseCsv('a,b\r\n" x, y ","say ""hi""\nthere"\r\n\r\n 3 , 4 '),
    [['a', 'b'], ['x, y', 'say "hi"\nthere'], ['3', '4']]));
ok('csv of nothing is no rows', eq(parseCsv(''), []) && eq(parseCsv('\n \n'), []));

// --- zonedToUtc / parseWhen ---
ok('zoned wall time converts through the zone offset',
  zonedToUtc(2026, 1, 15, 12, 0, 'Asia/Kolkata') === Date.UTC(2026, 0, 15, 6, 30));
ok('zoned conversion follows daylight saving',
  zonedToUtc(2026, 1, 15, 12, 0, 'Europe/Berlin') === Date.UTC(2026, 0, 15, 11, 0) &&
  zonedToUtc(2026, 7, 15, 12, 0, 'Europe/Berlin') === Date.UTC(2026, 6, 15, 10, 0));
ok('zoned conversion refuses impossible dates and times',
  [zonedToUtc(2026, 2, 31, 12, 0, 'UTC'), zonedToUtc(2026, 13, 1, 0, 0, 'UTC'),
    zonedToUtc(2026, 1, 1, 24, 0, 'UTC'), zonedToUtc(1999, 1, 1, 0, 0, 'UTC')].every(Number.isNaN));
ok('parseWhen honours an explicit offset over the zone argument',
  parseWhen('2026-12-13T09:00:00+05:30', 'UTC') === Date.UTC(2026, 11, 13, 3, 30) &&
  parseWhen('2026-12-13T09:00Z', 'Asia/Kolkata') === Date.UTC(2026, 11, 13, 9, 0));
ok('parseWhen reads offset-free ISO as local time in the zone',
  parseWhen('2026-07-15T12:00', 'Europe/Berlin') === Date.UTC(2026, 6, 15, 10, 0));
ok('parseWhen is day-first for slash dates and takes a separate time',
  parseWhen('13/12/2026', 'Asia/Kolkata', '14:30') === Date.UTC(2026, 11, 13, 9, 0));
ok('parseWhen reads month names with a two-digit year',
  parseWhen('13-Dec-26 10:00', 'Asia/Kolkata') === Date.UTC(2026, 11, 13, 4, 30));
ok('parseWhen reads compact yyyymmddHHMM',
  parseWhen('202612131430', 'Asia/Kolkata') === Date.UTC(2026, 11, 13, 9, 0));
ok('parseWhen reads an Excel serial as that local date',
  parseWhen('46000', 'Asia/Kolkata') === Date.UTC(2025, 11, 8, 18, 30));
ok('parseWhen refuses impossible and unreadable dates',
  parseWhen('31-02-2026') === undefined && parseWhen('garbage') === undefined && parseWhen('') === undefined);

// --- resolveLocation ---
ok('location resolves by id, code and name, case and space aside',
  resolveLocation('INNSA') === 'INNSA' && resolveLocation(' innsa ') === 'INNSA' &&
  resolveLocation('Nhava Sheva') === 'INNSA' && resolveLocation('Mumbai airport') === 'BOM' && resolveLocation('Mumbai') === undefined);
ok('location aliases land on their places',
  resolveLocation('JNPT') === 'INNSA' && resolveLocation('Gurgaon') === 'GGN' &&
  resolveLocation('Bengaluru') === 'BLR' && resolveLocation('Pune') === 'PNQ');
ok('unknown and empty locations stay unresolved',
  resolveLocation('Atlantis') === undefined && resolveLocation('') === undefined &&
  resolveLocation(undefined) === undefined);

// --- codeFromText ---
ok('status text maps internal, DCSA, FSU and road wordings',
  codeFromText('CUSTOMS_CLEARED') === 'CUSTOMS_CLEARED' && codeFromText('customs cleared') === 'CUSTOMS_CLEARED' &&
  codeFromText('ARRI') === 'ARRIVED' && codeFromText('DLV') === 'DELIVERED' &&
  codeFromText('picked up') === 'PICKED_UP' && codeFromText('gate in') === 'RECEIVED');
ok('status phrases keep their specific meaning over a generic verb',
  codeFromText('out for delivery') === 'ARRIVED' && codeFromText('vessel sailed') === 'DEPARTED' &&
  codeFromText('berthing') === 'ARRIVED');
ok('unknown and empty statuses stay unmapped',
  codeFromText('empty return') === undefined && codeFromText('') === undefined && codeFromText('  ') === undefined);

// --- TEMPLATES candidate conversion ---
ok('the three templates keep their ids in order', eq(TEMPLATES.map((t) => t.id), ['dcsa', 'fsu', 'road']));
ok('template detection needs its own headers',
  TEMPLATES[0].detect(['eventClassifierCode', 'equipmentReference']) &&
  !TEMPLATES[0].detect(['eventClassifierCode']) &&
  TEMPLATES[1].detect(['AWB', 'StatusCode', 'Station']) && !TEMPLATES[1].detect(['AWB', 'Station']) &&
  TEMPLATES[2].detect(['LR No', 'Status']) && !TEMPLATES[2].detect(['LR No']));
{
  const pln = TEMPLATES[0].toCandidate({
    eventClassifierCode: 'PLN', equipmentReference: 'MSKU1', transportDocumentReference: 'MBL1',
    equipmentEventTypeCode: 'GTIN', emptyIndicatorCode: 'EMPTY', UNLocationCode: 'INNSA',
    eventDateTime: '2026-12-13T09:00',
  }, 2);
  ok('dcsa planned rows are excluded with a warning and empty gate-ins carry no milestone',
    pln.include === false && pln.code === undefined && pln.warnings.length === 1 &&
    pln.refType === 'container' && pln.refs?.mbl === 'MBL1' && pln.location === 'INNSA');
  const est = TEMPLATES[0].toCandidate({
    eventClassifierCode: 'EST', transportDocumentReference: 'MBL1', transportEventTypeCode: 'ARRI',
    UNLocationCode: 'INNSA', eventDateTime: '2026-12-13T09:00',
  }, 3);
  ok('dcsa estimate rows fall back to the document reference in local time',
    est.classifier === 'EST' && est.refType === 'mbl' && est.code === 'ARRIVED' &&
    est.at === Date.UTC(2026, 11, 13, 3, 30));
  const fsu = TEMPLATES[1].toCandidate(
    { AWB: '176 1234 5678', StatusCode: 'ccd', Station: 'BOM', EventDateTimeLocal: '13-12-2026', Time: '10:00' }, 4);
  ok('fsu rows strip AWB spaces and map the status at the station zone',
    fsu.ref === '17612345678' && fsu.code === 'CUSTOMS_CLEARED' && fsu.location === 'BOM' &&
    fsu.at === Date.UTC(2026, 11, 13, 4, 30));
  const road = TEMPLATES[2].toCandidate(
    { 'LR No': 'LR1', Status: 'Delivered', Date: '13-12-2026', Time: '10:00', Location: 'Pune', POD: 'yes' }, 5);
  ok('road delivered rows carry the POD flag', road.code === 'DELIVERED' && road.pod === true && road.location === 'PNQ');
  const eway = TEMPLATES[2].toCandidate(
    { 'E-way Bill': 'EW1', Status: 'Reached', Date: '13-12-2026', Location: 'Pune', POD: 'yes' }, 6);
  ok('road rows without an LR fall back to the e-way bill and POD stays unset before delivery',
    eway.refType === 'eway' && eway.ref === 'EW1' && eway.code === 'ARRIVED' && eway.pod === undefined);
}

// --- genericCandidate / mappedCandidate ---
{
  const g = genericCandidate(
    { Ref: ' ABC ', Status: 'arrived', When: '13-12-2026', At: '10:00', Where: 'Mumbai', Kind: 'ETA' }, 7,
    { ref: 'Ref', refType: 'shipment', code: 'Status', at: 'When', time: 'At', location: 'Where', classifier: 'Kind' });
  ok('generic mapping leaves an ambiguous city and its local time unresolved',
    g.ref === 'ABC' && g.code === 'ARRIVED' && g.location === undefined && g.classifier === 'EST' &&
    g.at === undefined);
  const bare = genericCandidate({}, 8, { ref: 'Ref', refType: 'lr', code: 'Status', at: 'When' });
  ok('generic mapping of an empty row is an included blank candidate, not a crash',
    bare.ref === '' && bare.code === undefined && bare.at === undefined && bare.classifier === 'ACT' && bare.include);
  const skipped = mappedCandidate(null, 9);
  ok('a learned importer skipping a row excludes it with the reason',
    skipped.include === false && eq(skipped.errors, ['The learned importer skipped this row']));
  const m = mappedCandidate(
    { refType: 'bogus', ref: 123, status: 'ARRI', location: 'JNPT', date: '2026-12-13T09:00', classifier: 'est' }, 10);
  ok('mapped rows coerce values, default an unknown reference type and keep EST',
    m.refType === 'container' && m.ref === '123' && m.code === 'ARRIVED' && m.location === 'INNSA' &&
    m.classifier === 'EST' && m.at === Date.UTC(2026, 11, 13, 3, 30));
  const long = mappedCandidate({ ref: 'x'.repeat(100), status: 'y'.repeat(100) }, 11);
  ok('mapped rows truncate over-long reference and status text',
    long.ref?.length === 60 && long.rawCode?.length === 80 && long.classifier === 'ACT');
}

// --- sampleFile / sampleEmail edges (no fleet: only the planted rows) ---
{
  const now = Date.UTC(2026, 11, 22, 12);
  const dcsa = sampleFile('dcsa', [], now);
  const drows = parseCsv(dcsa.text);
  ok('dcsa sample with no shipments is the header plus its two planted rows',
    dcsa.name === 'dcsa-events-sample.csv' && drows.length === 3 &&
    drows[1][6] === 'TGHU9938271' && drows[2][4] === '31-02-2026');
  const fsu = sampleFile('fsu', [], now);
  ok('fsu sample with no shipments is the header plus its planted row',
    fsu.name === 'fsu-status-sample.csv' && parseCsv(fsu.text).length === 2 &&
    parseCsv(fsu.text)[1][0] === '176-99999990');
  const road = sampleFile('road', [], now);
  ok('road sample with no shipments is the header plus its planted row',
    road.name === 'transporter-status-sample.csv' && parseCsv(road.text).length === 2 &&
    parseCsv(road.text)[1][0] === 'LR0000001');
  const ship = {
    plan: { ref: 'REF1', refs: { MBL: 'MBL9' } },
    legs: [{
      mode: 'ocean', to: 'INNSA',
      details: { container: 'MSKU9', equipment: '40HC', vessel: 'MV Test', voyage: 'V1' },
      milestones: [{ code: 'ARRIVED', act: null, plannedAt: Date.UTC(2026, 11, 23), locationId: 'INNSA' }],
    }],
  } as unknown as ShipmentState;
  const mail = sampleEmail([ship], now);
  ok('sample email names the bill, container, vessel and discharge port',
    mail.includes('Subject: Arrival notice / revised ETA') && mail.includes('B/L No: MBL9') &&
    mail.includes('Container: MSKU9 (40HC)') && mail.includes('Vessel / Voyage: MV Test / V1') &&
    mail.includes('Port of discharge: Nhava Sheva (JNPT) (INNSA)'));
}

// --- sla constants and cleaners ---
ok('severities run most to least urgent', eq([...SEVERITIES], ['critical', 'high', 'medium', 'low']));
ok('mode thresholds keep their published defaults',
  MODE_SLA.ocean.etaDriftH === 24 && MODE_SLA.air.customsH === 24 &&
  MODE_SLA.road.silenceH === 6 && MODE_SLA.warehouse.milestoneGraceH === 24);
ok('tier profiles keep their published clocks and POD hours',
  CLIENT_PROFILES.standard.ackH.critical === 1 && CLIENT_PROFILES.standard.podH === 24 &&
  CLIENT_PROFILES.premium.resolveH.low === 48 && CLIENT_PROFILES.premium.podH === 12);
ok('the SLA event family maps its one event type', SLA_EVENT_FAMILY.SLA_SET === 'terms');
ok('defaultProfile returns the untouched defaults, not the live row',
  eq(defaultProfile('standard'), CLIENT_PROFILES.standard) &&
  defaultProfile('standard') !== CLIENT_PROFILES.standard && defaultProfile('bogus') === undefined);
ok('cleanClocks of nothing is empty', eq(cleanClocks(null), {}) && eq(cleanClocks(undefined), {}));
ok('cleanClocks keeps only usable hours, bounds included',
  eq(cleanClocks({
    ackH: { critical: 0.01, high: 0, medium: 2160, low: 2161 },
    resolveH: { critical: NaN, high: Infinity, medium: -1, low: 2 },
  }), { ackH: { critical: 0.01, medium: 2160 }, resolveH: { low: 2 } }));
ok('cleanMode keeps only positive hours up to ninety days',
  eq(cleanMode({ etaDriftH: 2160, milestoneGraceH: 0, silenceH: NaN, customsH: 2161 }), { etaDriftH: 2160 }));
{
  const ackH = { critical: 1, high: 2, medium: 3, low: 4 };
  const cleaned = cleanProfile({ ackH, resolveH: { critical: 1, high: 2, medium: 3 } as never, podH: 0 });
  ok('cleanProfile takes a clock row only whole, and copies it',
    eq(cleaned, { ackH }) && cleaned.ackH !== ackH);
  ok('cleanProfile keeps a usable POD allowance', eq(cleanProfile({ podH: 6 }), { podH: 6 }));
}

// --- exceptionHours / isLate, tier first then contract ---
ok('exception hours come from the tier for an unknown client',
  eq(exceptionHours('nobody', 'standard', 'critical'),
    { ackH: 1, resolveH: 12, clockSource: { ack: 'tier', resolve: 'tier' } }));
ok('premium and unknown tiers resolve to their profiles',
  exceptionHours('nobody', 'premium', 'low').resolveH === 48 &&
  exceptionHours('nobody', 'bogus', 'high').ackH === 2);
ok('late is strictly past the mode allowance, equality is on time',
  !isLate({ driftH: 4, modes: ['road'], legs: [{ mode: 'road', from: 'A', to: 'B' }] }) &&
  isLate({ driftH: 4.01, modes: ['road'], legs: [{ mode: 'road', from: 'A', to: 'B' }] }));
ok('the main mode decides lateness, ocean before road',
  !isLate({
    driftH: 10, modes: ['road', 'ocean'],
    legs: [{ mode: 'road', from: 'A', to: 'B' }, { mode: 'ocean', from: 'C', to: 'D' }],
  }));
ok('no modes falls back to the warehouse allowance',
  !isLate({ driftH: 24, modes: [], legs: [] }) && isLate({ driftH: 25, modes: [], legs: [] }));
{
  applySla([{
    type: 'CLIENT_CONTRACT_SET', recordedAt: 1, actor: 'test', clientId: 'c1',
    terms: { ackH: { critical: 0.25 }, late: { road: 1 } },
  } as never]);
  ok('a contract clock overrides only the side it sets',
    eq(exceptionHours('c1', 'standard', 'critical'),
      { ackH: 0.25, resolveH: 12, clockSource: { ack: 'contract', resolve: 'tier' } }));
  ok('a contract late allowance overrides the mode allowance',
    isLate({ driftH: 2, modes: ['road'], legs: [{ mode: 'road', from: 'A', to: 'B' }], plan: { clientId: 'c1' } }));
  applySla([]);
  ok('replaying no events restores the tier clocks',
    exceptionHours('c1', 'standard', 'critical').ackH === 1 &&
    !isLate({ driftH: 2, modes: ['road'], legs: [{ mode: 'road', from: 'A', to: 'B' }], plan: { clientId: 'c1' } }));
}

done();
