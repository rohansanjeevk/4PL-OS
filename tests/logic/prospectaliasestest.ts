import { ok, done } from './_ok';
import { parseCsv } from '../../src/kernel/intake';
import { guessMapping } from '../../src/kernel/sheets';
import { PROSPECT_FIELDS, prospectTable, readProspectInvoices, readProspectRates } from '../../src/kernel/prospect';
for (const [invoice, amount] of [['Inv No', 'Freight Amount'], ['Bill No', 'Amt']] as const) {
  const rows = parseCsv(`\uFEFF${invoice};Carrier;Invoice date;Reference;Origin;Destination;Charge;${amount};Currency Code\nSIM-1;Practice carrier;21/12/2026;REF-1;Alpha;Beta;freight;1200;USD`, true);
  const map = guessMapping(prospectTable(rows, 'invoices').headers, PROSPECT_FIELDS.invoices.fields);
  const read = readProspectInvoices(rows, map);
  ok(`${invoice}, ${amount} and Currency Code read a synthetic USD invoice`, read.items.length === 1 && read.items[0].amount === 1200 && read.items[0].ccy === 'USD' && !read.errors.length);
}
const rows = parseCsv('Carrier;Origin;Destination;Amt;Currency Code\nPractice carrier;Alpha;Beta;1000;EUR', true);
const rates = readProspectRates(rows, guessMapping(prospectTable(rows, 'rates').headers, PROSPECT_FIELDS.rates.fields));
ok('rate card amount and Currency Code preserve EUR', rates.items.length === 1 && rates.items[0].rate === 1000 && rates.items[0].ccy === 'EUR' && !rates.errors.length);
done();
