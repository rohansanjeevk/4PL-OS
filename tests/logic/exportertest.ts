import { ok, done } from './_ok';
import { compareDocumentSet, suggestHs } from '../../src/kernel/exporter';
import type { Doc } from '../../src/kernel/docs';
import type { TariffSchedule } from '../../src/kernel/tariff';

const doc = (name: string, fields: Doc['fields']): Doc => ({ id: name, name, kind: 'INVOICE', sha256: 'test', by: 'rules', fields, excerpt: '' });
const invoice = doc('invoice', { pieces: { value: '100', evidence: '100 boxes' }, hsCodes: { value: '847130', evidence: 'HS 847130' }, shipper: { value: 'Alpha Ltd', evidence: 'Shipper: Alpha Ltd' } });
const list = doc('packing list', { pieces: { value: '110', evidence: '110 boxes' }, hsCodes: { value: '84713010', evidence: 'HS 84713010' }, shipper: { value: 'Beta Ltd', evidence: 'Shipper: Beta Ltd' } });
const differences = compareDocumentSet([invoice, list]);
ok('compares quantities and parties but accepts a more precise matching HS code', differences.length === 2 && differences.some((x) => x.field === 'pieces') && differences.some((x) => x.field === 'shipper'));
ok('a difference carries both document names and both passages', differences[0].first.document === 'invoice' && differences[0].first.evidence === '100 boxes' && differences[0].second.evidence === '110 boxes');
ok('missing fields and fields without evidence are not treated as comparisons', compareDocumentSet([invoice, doc('incomplete', { pieces: { value: '9', evidence: '' } })]).length === 0);
ok('different HS codes are a difference', compareDocumentSet([invoice, doc('other', { hsCodes: { value: '620100', evidence: 'HS 620100' } })]).some((x) => x.field === 'hsCodes'));
ok('amounts in different currencies never agree merely because their numbers match', compareDocumentSet([doc('one', { value: { value: '$100', evidence: '$100' } }), doc('two', { value: { value: '₹100', evidence: '₹100' } })]).length === 1);
ok('equivalent currency notation and separators compare equal', compareDocumentSet([doc('one', { value: { value: 'USD 1,000.00', evidence: 'USD 1,000.00' } }), doc('two', { value: { value: '$1000', evidence: '$1000' } })]).length === 0);
const schedule: TariffSchedule = { id: 'test', asOf: 1, source: 'sample', sample: true, parts: 1, partsIn: 1, recordedAt: 1, lines: new Map([
  ['84713010', { code: '84713010', description: 'portable digital computers', bcd: 0, sws: 0, igst: 0 }],
  ['62010000', { code: '62010000', description: 'wool coats', bcd: 0, sws: 0, igst: 0 }],
]) };
const suggestions = suggestHs('portable digital computer', schedule);
ok('suggestions come only from matching imported descriptions and show matching terms', suggestions.length === 1 && suggestions[0].code === '84713010' && suggestions[0].terms.includes('portable'));
ok('no tariff or no meaningful overlap produces no suggestion', suggestHs('portable', null).length === 0 && suggestHs('bananas', schedule).length === 0);
done();
