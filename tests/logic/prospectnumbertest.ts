import { ok, done } from './_ok';
import { parseCsv } from '../../src/kernel/intake';
import { guessMapping, toRecords } from '../../src/kernel/sheets';
import { PROSPECT_FIELDS, readProspectInvoices, readProspectRates, readProspectShipments } from '../../src/kernel/prospect';
const invoice = (amount: string, qty = '1') => {
  const rows = parseCsv(`Invoice;Carrier;Invoice date;Reference;Origin;Destination;Charge;Amount;Qty\nSIM-1;Practice carrier;21/12/2026;REF-1;Alpha;Beta;freight;${amount};${qty}`);
  return readProspectInvoices(rows, guessMapping(toRecords(rows).headers, PROSPECT_FIELDS.invoices.fields));
};
for (const amount of ['1.200,50', '1200,50', '1,20', '12,34.50']) {
  const r = invoice(amount);
  ok(`ambiguous amount ${amount} is refused with its row and separator reason`, !r.items.length && r.errors.some(e => e.row === 2 && e.msg.includes('ambiguous number separators')));
}
for (const [amount, expected] of [['1,200.50', 1200.5], ['₹1,23,456.50', 123456.5], ['1200.50', 1200.5]] as const) ok(`ordinary amount ${amount} keeps its value`, invoice(amount).items[0]?.amount === expected);
ok('ambiguous optional invoice quantity is refused', invoice('1200', '1,50').errors.some(e => e.msg.includes('ambiguous number separators')));
const rateRows = parseCsv('Carrier;Origin;Destination;Rate;Free time\nPractice carrier;Alpha;Beta;1.200,50;2');
const rates = readProspectRates(rateRows, guessMapping(toRecords(rateRows).headers, PROSPECT_FIELDS.rates.fields));
ok('rate card comma decimal is refused with a separator reason', !rates.items.length && rates.errors.some(e => e.row === 2 && e.msg.includes('ambiguous number separators')));
const shipRows = parseCsv('Reference;Carrier;Weight kg\nREF-1;Practice carrier;1200,50');
const ships = readProspectShipments(shipRows, guessMapping(toRecords(shipRows).headers, PROSPECT_FIELDS.shipments.fields));
ok('shipment number with comma decimal is refused with a separator reason', !ships.items.length && ships.errors.some(e => e.row === 2 && e.msg.includes('ambiguous number separators')));
done();
