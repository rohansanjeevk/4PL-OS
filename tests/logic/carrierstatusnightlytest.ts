// The fixed-business carrier file from the nightly program (#1629).
import { ok, done } from './_ok';
import { active, withConfig } from '../../src/kernel/config';
import { locationChoices, parseCsv, resolve, resolveLocation, TEMPLATES, zonedToUtc } from '../../src/kernel/intake';
import { fileCandidates } from '../../src/kernel/intakefile';
import { applyReference } from '../../src/kernel/ref';
import { readDate } from '../../src/kernel/sheetclean';
import { evaluate } from '../synth/evaluate';
import { buildSynth4pl, SITES } from '../synth/synth4pl';

const sample = buildSynth4pl({ seed: 1, now: Date.UTC(2026, 11, 28), scale: 1 });
const score = () => evaluate(sample, 1).areas.find((x) => x.area === 'Carrier status file import')!;
const result = score();
ok('the fixed carrier file does not count a correct place question as a wrong alarm', result.falseAlarms === 0 && result.missed === 0 && Number(result.detail?.needPlaceConfirmation) > 0, result.note);
ok('the score says how many clean rows still need a person to confirm a place', /\d+ need a place confirmed/.test(result.note), result.note);

// These mappings represent a person’s explicit confirmations, not guesses from the shipment.
const current = active();
const known = withConfig({ ...current, aliases: { ...current.aliases, location: { ...current.aliases.location, sonipat: 'SNPP', 'bhiwandi w/h': 'BHW', sriperumbudur: 'CHN' } } }, score);
ok('with confirmed place aliases the same clean file reads without place questions', known.falseAlarms === 0 && known.detail?.needPlaceConfirmation === 0, known.note);

const f = sample.files.find((x) => x.kind === 'status')!;
const rows = parseCsv(f.text!);
const row = rows.findIndex((r, i) => i > 0 && r[5] === 'Sonipat' && !f.badRows.some((b) => b.row === i + 1));
if (row > 0) rows[row][3] = '31-13-2026';
const saved = f.text!;
f.text = rows.map((r) => r.map((v) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(',')).join('\n');
const invalid = score();
f.text = saved;
ok('an invalid date is not hidden by a place question', row > 0 && (invalid.falseAlarms ?? 0) > 0, invalid.note);

const site = SITES.find((s) => s.id === 'SNPP')!;
applyReference({ clients: [], parties: [], lanes: [], locations: [site, { ...site, id: 'SNP2', code: 'IN-SNP-P2', name: 'Sonipat second plant' }] }, true);
ok('an ambiguous city offers both sites and is never chosen automatically', locationChoices('Sonipat').includes('SNPP') && locationChoices('Sonipat').includes('SNP2') && !resolveLocation('Sonipat'));
ok('a genuinely ambiguous spreadsheet date still needs a date order', readDate('03/04/2026').ambiguous === true);
const road = TEMPLATES.find((t) => t.id === 'road')!;
const asRow = (date: string, i: number) => road.toCandidate({ 'LR No': 'made-up-lr', Status: 'Reached', Date: date, Time: '10:30', Location: 'Sonipat' }, i);
const one = fileCandidates([asRow('03/04/2026', 2)])[0];
ok('an ambiguous carrier date asks for the order', one.at == null && one.errors.some((e) => /Choose the date order/.test(e)));
const settled = fileCandidates([asRow('13/04/2026', 2), asRow('03/04/2026', 3)]);
const manuallyPlaced = resolve({ ...settled[1], location: 'SNPP' }, new Map(), new Map(), Date.UTC(2026, 11, 28));
ok('a day-first date in the same file settles the other row after the place is confirmed', manuallyPlaced.at === zonedToUtc(2026, 4, 3, 10, 30, 'Asia/Kolkata'));
const monthFirst = fileCandidates([asRow('03/04/2026', 2)], 'mdy')[0];
const chosenPlace = resolve({ ...monthFirst, location: 'SNPP' }, new Map(), new Map(), Date.UTC(2026, 11, 28));
ok('a person’s month-first choice survives place confirmation', chosenPlace.at === zonedToUtc(2026, 3, 4, 10, 30, 'Asia/Kolkata'));
const stillAsked = resolve({ ...one, location: 'SNPP' }, new Map(), new Map(), Date.UTC(2026, 11, 28));
ok('confirming a place never guesses an unresolved date', stillAsked.at == null && stillAsked.errors.some((e) => /Choose the date order/.test(e)));
applyReference({ clients: [], parties: [], lanes: [], locations: [] }, true);
done();
