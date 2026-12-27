// Made-up rate agreements as PDFs for the free audit's practice prospect (#1402): the sample prospect's own rate rows
// (prospectsample.ts) set out the way each kind of carrier writes them, so the PDF reader is practised and tested on the
// same rates the Excel sample holds. Sandbox only; every page says it is a sample (rule 8).
import { sampleProspect, SAMPLE_PROSPECT } from './prospectsample';
import { pdfFromPages, type Drawn } from './prospectpdfsample';

type Row = Record<string, string>;
const comma = (v: string) => Number(v).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(Number(v)) ? 0 : 2 });
const UNIT: Record<string, string> = { shipment: 'per shipment', container: 'per container', day: 'per container per day' };

/** The practice prospect's agreements as PDFs, one for each carrier. */
export function sampleRatePdfs(now: number): { name: string; carrier: string; bytes: Uint8Array }[] {
  const [head, ...cells] = sampleProspect(now).rates;
  const rows: Row[] = cells.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
  const of = (carrier: string) => rows.filter((r) => r.Carrier === carrier);
  const base = (r: Row) => !r.Charge || r.Charge === 'Freight';
  const top = (carrier: string, title: string): Drawn[] => [
    { t: carrier, x: 40, y: 48, size: 15 },
    { t: title, x: 40, y: 70, size: 11 },
    { t: 'SAMPLE, made up for practice', x: 40, y: 84, size: 8 },
    { t: `This agreement is between ${carrier} (the "Carrier") and ${SAMPLE_PROSPECT}.`, x: 40, y: 106 },
  ];
  const text = (p: Drawn[], y: number, lines: string[]) => {
    lines.forEach((t, i) => p.push({ t, x: 40, y: y + i * 14 }));
    return y + lines.length * 14;
  };
  const table = (p: Drawn[], y: number, cols: [name: string, x: number, right?: boolean][], body: string[][]) => {
    for (const [t, x, right] of cols) p.push({ t, x, y, right });
    body.forEach((r, i) => r.forEach((t, j) => t && p.push({ t, x: cols[j][1], y: y + 16 + i * 14, right: cols[j][2] })));
    return y + 16 + body.length * 14;
  };

  // ocean: a table for each period, and the surcharges in sentences
  const sea = of('Blue Harbour Lines');
  const ocean = top('Blue Harbour Lines', 'Ocean freight agreement');
  let y = 132;
  const periods = [...new Set(sea.map((r) => `${r['Valid From']}|${r['Valid To']}`))];
  for (const p of periods) {
    const own = sea.filter((r) => `${r['Valid From']}|${r['Valid To']}` === p && base(r));
    y = text(ocean, y, [`Rates valid from ${p.replace('|', ' to ')}`]) + 4;
    y = table(ocean, y, [['Port of loading', 40], ['Port of discharge', 150], ...own.map((r, i): [string, number, boolean] => [`${r.Equipment} (${r.Currency})`, 340 + i * 100, true])], [[own[0].Origin, own[0].Destination, ...own.map((r) => comma(r.Rate))]]) + 14;
  }
  const extras = sea.filter((r) => !base(r) && `${r['Valid From']}|${r['Valid To']}` === periods[0]);
  text(ocean, y + 4, [
    'Surcharges',
    ...extras.map((r, i) => `${i + 1}. ${r.Charge === 'Demurrage' ? `Demurrage: ${r['Free time']} free days at the port of discharge, then ${r.Currency} ${comma(r.Rate)} per container per day.` : `${r.Charge}: ${r.Currency} ${comma(r.Rate)} ${UNIT[r.Per]}.`}`),
    `${extras.length + 1}. The surcharges above apply in both periods. No other charges are payable.`,
  ]);

  // air: one table of charges under the lane
  const fly = of('Skyline Air Cargo');
  const air = top('Skyline Air Cargo', 'Air freight rates');
  text(air, 132, [`Valid from ${fly[0]['Valid From']} to ${fly[0]['Valid To']}. All amounts are in USD.`, `Airport of departure: ${fly[0].Origin}`, `Airport of destination: ${fly[0].Destination}`]);
  table(air, 192, [['Charge', 40], ['Basis', 220], ['Amount', 420, true]], fly.map((r) => [r.Charge || 'Air freight', r.Per === 'kg' ? 'per kg' : 'per air waybill', r.Rate]));

  // road: a lane on every line, the unit in the heading
  const road = (carrier: string, name: string, tail: string[]) => {
    const own = of(carrier);
    const p = top(name, 'Road transport rate sheet');
    text(p, 132, [`Effective from ${own[0]['Valid From']} until ${own[0]['Valid To']}`]);
    const end = table(p, 158, [['From', 40], ['To', 150], ['Vehicle type', 260], ['Rate per trip (Rs.)', 460, true]], own.filter(base).map((r) => [r.Origin, r.Destination, r.Equipment, `${comma(r.Rate)}/-`]));
    text(p, end + 14, [...own.filter((r) => !base(r)).map((r) => `${r.Charge} charges of Rs. ${comma(r.Rate)} per consignment are payable in addition.`), ...tail]);
    return p;
  };
  const files: [string, string, Drawn[]][] = [
    ['sample-ocean-agreement.pdf', 'Blue Harbour Lines', ocean],
    ['sample-air-rates.pdf', 'Skyline Air Cargo', air],
    ['sample-road-rates-konkan.pdf', 'Konkan Roadways Pvt Ltd', road('Konkan Roadways', 'Konkan Roadways Pvt Ltd', ['GST is charged by the carrier and is not under reverse charge.'])],
    ['sample-road-rates-deccan.pdf', 'Deccan Freight Carriers', road('Deccan Freight Carriers', 'Deccan Freight Carriers', ['GST is payable by the customer under reverse charge.'])],
  ];
  return files.map(([name, carrier, page]) => ({ name, carrier, bytes: pdfFromPages([page]) }));
}
