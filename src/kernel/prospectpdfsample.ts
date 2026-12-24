// Made-up PDF invoices for the free audit's practice prospect (#1349): the sample prospect's own invoice rows
// (prospectsample.ts) drawn the way carriers print them, so the PDF reader is practised and tested on the same charges
// the Excel sample holds. Sandbox only; every page says it is a sample (rule 8).
import { sampleProspect } from './prospectsample';

/** One piece of text to draw: from the left edge, or up to the right edge when `right` is set. `y` is from the top. */
export interface Drawn {
  t: string;
  x: number;
  y: number;
  size?: number;
  right?: boolean;
}

// Helvetica's own widths (thousandths of the size) for what gets right-aligned; letters by their average
const width = (s: string, size: number) => ([...s].reduce((a, c) => a + (/\d/.test(c) ? 556 : /[.,\s]/.test(c) ? 278 : /[()-]/.test(c) ? 333 : 560), 0) * size) / 1000;

/** A PDF with each page's text at its place (Helvetica, ASCII only). */
export function pdfFromPages(pages: Drawn[][]): Uint8Array {
  const esc = (s: string) => s.replace(/[^\x20-\x7e]/g, '?').replace(/([\\()])/g, '\\$1');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  pages.forEach((p, i) => {
    const body = p.map((d) => `BT /F1 ${d.size ?? 9} Tf ${(d.right ? d.x - width(d.t, d.size ?? 9) : d.x).toFixed(2)} ${(842 - d.y).toFixed(2)} Td (${esc(d.t)}) Tj ET`).join('\n');
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offsets = objs.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

const comma = (v: string) => {
  const [a, b] = Number(v).toFixed(2).split('.');
  return `${a.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${b}`;
};

/** An invoice's rows (the sample's columns) printed as its carrier would: one lane above a list of charges, or a lane on each trip. */
export function drawInvoice(head: string[], rows: string[][]): Drawn[][] {
  const at = (r: string[], h: string) => r[head.indexOf(h)] ?? '';
  const a = rows[0];
  const trips = new Set(rows.map((r) => at(r, 'Reference')).filter(Boolean)).size > 1;
  const pages: Drawn[][] = [];
  let y = 0;
  let p: Drawn[] = [];
  const cols: [name: string, x: number, right?: boolean][] = trips
    ? [['LR No', 40], ['LR Date', 100], ['From', 160], ['To', 232], ['Vehicle Type', 300], ['Particulars', 372], ['Amount', 555, true]]
    : [['S.No', 40], ['Description of charges', 75], ['Qty', 330, true], ['Currency', 380], ['Amount', 555, true]];
  const start = () => {
    p = [];
    pages.push(p);
    p.push({ t: at(a, 'Vendor'), x: 40, y: 50, size: 16 }, { t: 'TAX INVOICE', x: 555, y: 50, size: 11, right: true }, { t: 'SAMPLE, made up for practice', x: 40, y: 66, size: 8 });
    p.push({ t: `Invoice No: ${at(a, 'Invoice No')}`, x: 40, y: 92 }, { t: `Invoice Date: ${at(a, 'Invoice Date')}`, x: 330, y: 92 });
    p.push({ t: 'Bill to: Kaveri Home Appliances (sample)', x: 40, y: 106 }, { t: `Page ${pages.length}`, x: 330, y: 106 });
    y = 124;
    if (!trips) {
      const air = at(a, 'Mode') === 'Air';
      p.push({ t: `${air ? 'AWB No' : 'Container No'}: ${at(a, 'Reference')}`, x: 40, y }, { t: `${air ? 'Flight date' : 'Sailing date'}: ${at(a, 'Service Date')}`, x: 330, y });
      p.push({ t: air ? 'Airport of departure' : 'Port of loading', x: 40, y: y + 18, size: 8 }, { t: air ? 'Airport of destination' : 'Port of discharge', x: 200, y: y + 18, size: 8 });
      p.push({ t: at(a, 'From'), x: 40, y: y + 30 }, { t: at(a, 'To'), x: 200, y: y + 30 });
      p.push({ t: air ? `Chargeable weight: ${at(a, 'Chargeable Weight')} kg` : `Container type: ${at(a, 'Equipment')}`, x: 360, y: y + 30 });
      y += 54;
    }
    for (const [t, x, right] of cols) p.push({ t, x, y, right });
    y += 16;
  };
  start();
  const taxes = rows.filter((r) => /gst/i.test(at(r, 'Particulars')));
  rows.filter((r) => !taxes.includes(r)).forEach((r, i) => {
    if (y > 760) start();
    const cells: string[] = trips ? [at(r, 'Reference'), at(r, 'Service Date'), at(r, 'From'), at(r, 'To'), at(r, 'Equipment'), /freight/i.test(at(r, 'Particulars')) ? 'Freight' : at(r, 'Particulars'), comma(at(r, 'Amount'))] : [String(i + 1), at(r, 'Particulars'), at(r, 'Qty'), at(r, 'Currency'), comma(at(r, 'Amount'))];
    cells.forEach((t, j) => t && p.push({ t, x: cols[j][1], y, right: cols[j][2] }));
    y += 14;
  });
  if (y > 740) start();
  y += 6;
  if (taxes.length) {
    p.push({ t: 'Sub total', x: 372, y }, { t: comma(String(rows.filter((r) => !taxes.includes(r)).reduce((s, r) => s + Number(at(r, 'Amount')), 0))), x: 555, y, right: true });
    y += 14;
    for (const r of taxes) {
      p.push({ t: at(r, 'Particulars'), x: 372, y }, { t: comma(at(r, 'Amount')), x: 555, y, right: true });
      y += 14;
    }
  }
  const ccy = new Set(rows.map((r) => at(r, 'Currency')));
  p.push({ t: ccy.size === 1 ? `Invoice total (${[...ccy][0]})` : 'Invoice total', x: 372, y }, { t: comma(at(a, 'Invoice Total')), x: 555, y, right: true });
  return pages;
}

/** The practice prospect's invoices as PDFs, one file each, in the order of its invoice file. */
export function samplePdfInvoices(now: number): { name: string; invoice: string; bytes: Uint8Array; rows: string[][] }[] {
  const [head, ...rows] = sampleProspect(now).invoices;
  const no = head.indexOf('Invoice No');
  const date = head.indexOf('Invoice Date');
  const by = new Map<string, string[][]>();
  for (const r of rows) by.set(`${r[no]}|${r[date]}`, [...(by.get(`${r[no]}|${r[date]}`) ?? []), r]);
  return [...by.values()].map((g) => ({ name: `sample-${g[0][no].replace(/[^A-Za-z0-9]+/g, '-')}-${g[0][date]}.pdf`, invoice: g[0][no], bytes: pdfFromPages(drawInvoice(head, g)), rows: g }));
}
