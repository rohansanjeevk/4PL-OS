// Tax by country rates queue filter (#2068): needs attention is a sample rate, not current law;
// sample and recorded partition the list, as do VAT and US sales tax.
import { ok, done } from './_ok';
import { filterTaxRates, type TaxRate } from '../../src/kernel/taxmarkets';

const rows: TaxRate[] = [
  { country: 'DE', pct: 19, source: 'Adviser letter', asOf: '2026-12-01' },
  { country: 'FR', pct: 20, source: 'Sample', asOf: '2026-01-01', sample: true },
  { country: 'US', region: 'CA', pct: 7.25, source: 'State page', asOf: '2026-12-01' },
  { country: 'US', region: 'TX', pct: 6.25, source: 'Sample', asOf: '2026-01-01', sample: true },
];
const ids = (q: Parameters<typeof filterTaxRates>[1]) => filterTaxRates(rows, q).map((r) => r.country + (r.region ?? '')).join(',');

ok('all rates is every rate, in order', ids('all') === 'DE,FR,USCA,USTX');
ok('needs attention is the sample rates', ids('attention') === 'FR,USTX');
ok('VAT is every rate outside the US', ids('vat') === 'DE,FR');
ok('US sales tax is the state rates', ids('sales') === 'USCA,USTX');
ok('recorded is the rates from a source', ids('recorded') === 'DE,USCA');
ok('sample and recorded partition the list', filterTaxRates(rows, 'attention').length + filterTaxRates(rows, 'recorded').length === rows.length);
ok('VAT and US sales tax partition the list', filterTaxRates(rows, 'vat').length + filterTaxRates(rows, 'sales').length === rows.length);
ok('a rate can be both sample and US sales tax', ids('attention').includes('USTX') && ids('sales').includes('USTX'));
ok('an empty list stays empty in every queue', (['attention', 'vat', 'sales', 'recorded', 'all'] as const).every((q) => filterTaxRates([], q).length === 0));

done();
