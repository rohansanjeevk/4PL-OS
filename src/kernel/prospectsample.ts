// A sample prospect pack for the free invoice audit (#486): six months of made-up carrier invoices, the rate sheet
// they should have followed and a shipment export, with known problems planted in them, for demos in the practice
// workspace (the screen offers it only there, and marks every figure as sample data, rule 8). The carriers, the
// prospect and every number are invented; real places are used as places. The files are written the way real ones
// arrive: carrier names spelt two ways, "40' HC" on the rate sheet and "40HC" on invoices, dates as "05-Dec-2026",
// rupees as "Rs.".
import { rng } from './ids';

const D = 24 * 3600_000;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (t: number) => {
  const d = new Date(t + 5.5 * 3600_000);
  return `${String(d.getUTCDate()).padStart(2, '0')}-${MON[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
};

export const SAMPLE_PROSPECT = 'Kaveri Home Appliances (sample)';
export type SamplePlant = 'base_overcharge' | 'wrong_equipment_rate' | 'no_basis' | 'duplicate_invoice' | 'duplicate_line' | 'gst_wrong' | 'gst_reverse_charge' | 'total_mismatch' | 'early_rate' | 'demurrage_inflated' | 'near_duplicate' | 'within_tolerance';
export interface SamplePack {
  invoices: string[][];
  rates: string[][];
  shipments: string[][];
  /** every planted problem, by the invoice file's row (header is row 1) */
  planted: { kind: SamplePlant; row: number; invoice: string; detail: string }[];
}

const OCEAN = 'Blue Harbour Lines';
const AIR = 'Skyline Air Cargo';
const KONKAN = 'Konkan Roadways Pvt Ltd';
const DECCAN = 'Deccan Freight Carriers';

export function sampleProspect(now: number, seed = 486): SamplePack {
  const r = rng(seed);
  const start = Math.floor((now - 183 * D) / D) * D;
  const gri = start + 100 * D; // the ocean line's rate increase
  const invoices: string[][] = [['Invoice No', 'Vendor', 'Invoice Date', 'Reference', 'From', 'To', 'Mode', 'Equipment', 'Qty', 'Chargeable Weight', 'Particulars', 'Amount', 'Currency', 'Invoice Total', 'Service Date']];
  const planted: SamplePack['planted'] = [];
  const shipments: string[][] = [['Reference', 'Carrier', 'Origin', 'Destination', 'Mode', 'Equipment', 'Containers', 'Weight kg', 'Sailed', 'Discharged', 'Gate out', 'Delivered', 'POD']];
  type L = [ref: string, from: string, to: string, mode: string, eq: string, qty: string, kg: string, charge: string, amount: number, ccy: string, svc: number];
  const pushInvoice = (no: string, vendor: string, date: number, lines: L[], opt: { total?: number; plant?: (rows: number[]) => void } = {}) => {
    const total = Math.round(lines.reduce((a, l) => a + l[8], 0) * 100) / 100;
    const rows: number[] = [];
    for (const l of lines) {
      invoices.push([no, vendor, day(date), l[0], l[1], l[2], l[3], l[4], l[5], l[6], l[7], l[8].toFixed(2), l[9], String(opt.total ?? total), day(l[10])]);
      rows.push(invoices.length);
    }
    opt.plant?.(rows);
    return rows;
  };
  const digits = (n: number) => Array.from({ length: n }, () => Math.floor(r() * 10)).join('');

  // ---- ocean: Shanghai to Nhava Sheva, freight in dollars, local charges in rupees ----
  const sent: { no: string; date: number; lines: L[] }[] = [];
  for (let t = start + 3 * D, k = 0; t < now - 20 * D; t += (4 + Math.floor(r() * 4)) * D, k++) {
    const twenty = r() < 0.3;
    const eq = twenty ? '20GP' : '40HC';
    const cont = `BHLU${digits(7)}`;
    const rate = twenty ? 1050 : t >= gri ? 1900 : 1750;
    const sailed = t;
    const disc = sailed + (16 + Math.floor(r() * 4)) * D + Math.floor(r() * 20) * 3600_000;
    const stay = 2 + Math.floor(r() * 6); // days at the port
    const gateOut = disc + stay * D + 3 * 3600_000;
    shipments.push([cont, 'Blue Harbour Lines', 'Shanghai', 'Nhava Sheva', 'Ocean', eq, '1', String(12000 + Math.floor(r() * 9000)), day(sailed), day(disc), day(gateOut), day(gateOut), 'yes']);
    const no = `BHL/${String(k + 1001)}`;
    const lines: L[] = [
      [cont, 'Shanghai', 'Nhava Sheva', 'Ocean', eq, '1', '', `Ocean freight ${eq}`, rate, 'USD', sailed],
      [cont, 'Shanghai', 'Nhava Sheva', 'Ocean', eq, '1', '', 'BAF', 120, 'USD', sailed],
      [cont, 'Shanghai', 'Nhava Sheva', 'Ocean', eq, '1', '', 'B/L fee', 45, 'USD', sailed],
    ];
    const date = disc + 2 * D;
    let plant: ((rows: number[]) => void) | undefined;
    const roll = r();
    if (roll < 0.08) {
      lines[0][8] = Math.round(rate * 1.07);
      plant = (rows) => planted.push({ kind: 'base_overcharge', row: rows[0], invoice: no, detail: 'Ocean freight 7% over the contract rate' });
    } else if (roll < 0.12 && twenty) {
      lines[0][8] = t >= gri ? 1900 : 1750;
      plant = (rows) => planted.push({ kind: 'wrong_equipment_rate', row: rows[0], invoice: no, detail: 'The 40 ft high cube rate billed for a 20 ft box' });
    } else if (roll < 0.19) {
      lines.push([cont, 'Shanghai', 'Nhava Sheva', 'Ocean', eq, '1', '', 'Peak season surcharge', 300, 'USD', sailed]);
      plant = (rows) => planted.push({ kind: 'no_basis', row: rows[rows.length - 1], invoice: no, detail: 'A peak season surcharge the contract does not allow' });
    } else if (roll < 0.23 && !twenty && t < gri && t > gri - 25 * D) {
      lines[0][8] = 1900;
      plant = (rows) => planted.push({ kind: 'early_rate', row: rows[0], invoice: no, detail: 'The new rate billed before the increase took effect' });
    } else if (roll < 0.3) {
      lines[0][8] = Math.round(rate * 1.012);
      plant = (rows) => planted.push({ kind: 'within_tolerance', row: rows[0], invoice: no, detail: '1.2% over the rate: inside the audit’s tolerance, should pass' });
    }
    pushInvoice(no, OCEAN, date, lines, { plant });
    sent.push({ no, date, lines });
    // local charges, with demurrage after four free days at US$85 a day, billed in rupees at ₹84 to the dollar
    const free = 4;
    const chargeable = Math.max(0, stay + 1 - free);
    const inflate = chargeable > 0 && r() < 0.25 ? 2 : 0;
    const loc: L[] = [
      [cont, 'Shanghai', 'Nhava Sheva', 'Ocean', eq, '1', '', 'Terminal handling charges', 7800, 'Rs.', sailed],
      [cont, 'Shanghai', 'Nhava Sheva', 'Ocean', eq, '1', '', 'Delivery order fee', 4500, 'Rs.', sailed],
    ];
    if (chargeable + inflate > 0) loc.push([cont, 'Shanghai', 'Nhava Sheva', 'Ocean', eq, '1', '', `Demurrage ${chargeable + inflate} days`, (chargeable + inflate) * 85 * 84, 'Rs.', sailed]);
    pushInvoice(`BHL/LC/${String(k + 501)}`, OCEAN, gateOut + 3 * D, loc, { plant: inflate ? (rows) => planted.push({ kind: 'demurrage_inflated', row: rows[rows.length - 1], invoice: `BHL/LC/${String(k + 501)}`, detail: `Demurrage billed for ${chargeable + inflate} days; the port dates allow ${chargeable}` }) : undefined });
  }
  // the ocean line sends two invoices again: one under the same number, one under a new number
  const again = sent[Math.floor(sent.length / 3)];
  pushInvoice(again.no, OCEAN, again.date + 5 * D, again.lines.map((l) => [...l] as L), { plant: (rows) => planted.push({ kind: 'duplicate_invoice', row: rows[0], invoice: again.no, detail: `Invoice ${again.no} received a second time` }) });
  const twice = sent[Math.floor((sent.length * 2) / 3)];
  pushInvoice(`${twice.no}-R`, OCEAN, twice.date + 9 * D, twice.lines.map((l) => [...l] as L), { plant: (rows) => planted.push({ kind: 'near_duplicate', row: rows[0], invoice: `${twice.no}-R`, detail: `Invoice ${twice.no} sent again under a new number` }) });

  // ---- air: Hong Kong to Mumbai, per kg ----
  for (let t = start + 6 * D, k = 0; t < now - 10 * D; t += (8 + Math.floor(r() * 10)) * D, k++) {
    const awb = `176-${digits(8)}`;
    const kg = 180 + Math.floor(r() * 900);
    shipments.push([awb, AIR, 'Hong Kong', 'Mumbai airport', 'Air', '', '', String(kg), day(t), day(t + D), day(t + 2 * D), day(t + 2 * D), 'yes']);
    const no = `SAC-${String(7001 + k)}`;
    const lines: L[] = [
      [awb, 'Hong Kong', 'Mumbai airport', 'Air', '', '', String(kg), 'Air freight', Math.round(kg * 3.2 * 100) / 100, 'USD', t],
      [awb, 'Hong Kong', 'Mumbai airport', 'Air', '', '', String(kg), 'Fuel surcharge', Math.round(kg * 0.65 * 100) / 100, 'USD', t],
      [awb, 'Hong Kong', 'Mumbai airport', 'Air', '', '', String(kg), 'AWB fee', 35, 'USD', t],
    ];
    let plant: ((rows: number[]) => void) | undefined;
    if (k % 7 === 3) {
      lines.push([awb, 'Hong Kong', 'Mumbai airport', 'Air', '', '', String(kg), 'Security screening surcharge', Math.round(kg * 0.12 * 100) / 100, 'USD', t]);
      plant = (rows) => planted.push({ kind: 'no_basis', row: rows[rows.length - 1], invoice: no, detail: 'Security screening not in the contract' });
    }
    pushInvoice(no, AIR, t + 4 * D, lines, { plant });
  }

  // ---- road: monthly invoices with one line per trip (LR) ----
  const monthly = (carrier: string, code: string, lanes: [from: string, to: string, base: Record<string, number>][], perMonth: number, reverseCharge: boolean) => {
    for (let m = 0; m < 6; m++) {
      const mStart = start + m * 30 * D;
      if (mStart + 33 * D > now) break;
      const no = `${code}/${String(2601 + m)}`;
      const lines: L[] = [];
      const plants: ((rows: number[]) => void)[] = [];
      for (let i = 0; i < perMonth; i++) {
        const [from, to, base] = lanes[i % lanes.length];
        const truck = r() < 0.7 ? '32 ft MXL' : '20 ft SXL';
        const lr = `${code}${digits(6)}`;
        const t = mStart + Math.floor(r() * 28) * D;
        shipments.push([lr, carrier.replace(' Pvt Ltd', ''), from, to, 'Road', truck, '1', '', day(t), '', '', day(t + D), r() < 0.97 ? 'yes' : 'no']);
        let amt = base[truck];
        if (r() < 0.06) {
          amt += 2000 + Math.floor(r() * 3) * 500;
          const at = lines.length;
          plants.push((rows) => planted.push({ kind: 'base_overcharge', row: rows[at], invoice: no, detail: `Freight on ${lr} billed above the contract` }));
        }
        lines.push([lr, from, to, 'Road', truck, '1', '', `Freight ${from} to ${to}`, amt, 'INR', t]);
        if (!reverseCharge && base.loading) lines.push([lr, from, to, 'Road', truck, '1', '', 'Loading charges', base.loading, 'INR', t]);
        if (m === 2 && i === 3) {
          const at = lines.length;
          lines.push([lr, from, to, 'Road', truck, '1', '', `Freight ${from} to ${to}`, amt, 'INR', t]);
          plants.push((rows) => planted.push({ kind: 'duplicate_line', row: rows[at], invoice: no, detail: `Freight on ${lr} appears twice on one invoice` }));
        }
      }
      const sub = lines.reduce((a, l) => a + l[8], 0);
      const date = mStart + 33 * D;
      if (!reverseCharge) {
        const wrong = m === 4;
        lines.push(['', lanes[0][0], lanes[0][1], 'Road', '', '', '', 'IGST 18%', Math.round((wrong ? sub * 1.1 : sub) * 0.18 * 100) / 100, 'INR', mStart]);
        if (wrong) plants.push((rows) => planted.push({ kind: 'gst_wrong', row: rows[rows.length - 1], invoice: no, detail: 'GST at 18% worked on a base 10% above the freight' }));
      } else if (m === 3) {
        lines.push(['', lanes[0][0], lanes[0][1], 'Road', '', '', '', 'CGST 2.5% + SGST 2.5%', Math.round(sub * 0.05 * 100) / 100, 'INR', mStart]);
        plants.push((rows) => planted.push({ kind: 'gst_reverse_charge', row: rows[rows.length - 1], invoice: no, detail: 'GST billed by a carrier under reverse charge, so it would be paid twice' }));
      }
      const total = Math.round(lines.reduce((a, l) => a + l[8], 0) * 100) / 100;
      const off = !reverseCharge && m === 1 ? 10000 : 0;
      if (off) plants.push((rows) => planted.push({ kind: 'total_mismatch', row: rows[0], invoice: no, detail: 'The invoice total is ₹10,000 more than its lines' }));
      pushInvoice(no, carrier, date, lines, { total: total + off, plant: (rows) => plants.forEach((p) => p(rows)) });
    }
  };
  monthly(KONKAN, 'KRW', [['Nhava Sheva', 'Pune', { '32 ft MXL': 28500, '20 ft SXL': 18200, loading: 1500 }]], 14, false);
  monthly(DECCAN, 'DFC', [['Bhiwandi', 'Ahmedabad', { '32 ft MXL': 31000, '20 ft SXL': 19800 }]], 8, true);

  // ---- the rate sheet ----
  const vf = day(start - 30 * D);
  const vt = day(now + 180 * D);
  const rates: string[][] = [
    ['Carrier', 'Origin', 'Destination', 'Mode', 'Charge', 'Per', 'Equipment', 'Rate', 'Currency', 'Valid From', 'Valid To', 'Free time', 'Reverse charge'],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'Freight', 'container', "20' GP", '1050', 'USD', vf, day(gri - D), '', ''],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'Freight', 'container', "40' HC", '1750', 'USD', vf, day(gri - D), '', ''],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'BAF', 'container', '', '120', 'USD', vf, day(gri - D), '', ''],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'B/L fee', 'shipment', '', '45', 'USD', vf, day(gri - D), '', ''],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'Terminal handling', 'container', '', '7800', 'INR', vf, day(gri - D), '', ''],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'Delivery order fee', 'shipment', '', '4500', 'INR', vf, day(gri - D), '', ''],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'Demurrage', 'day', '', '85', 'USD', vf, day(gri - D), '4', ''],
    // after the general rate increase: the 40 ft rate goes up, the rest stays
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'Freight', 'container', "20' GP", '1050', 'USD', day(gri), vt, '', ''],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'Freight', 'container', "40' HC", '1900', 'USD', day(gri), vt, '', ''],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'BAF', 'container', '', '120', 'USD', day(gri), vt, '', ''],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'B/L fee', 'shipment', '', '45', 'USD', day(gri), vt, '', ''],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'Terminal handling', 'container', '', '7800', 'INR', day(gri), vt, '', ''],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'Delivery order fee', 'shipment', '', '4500', 'INR', day(gri), vt, '', ''],
    [OCEAN, 'Shanghai', 'Nhava Sheva', 'Ocean', 'Demurrage', 'day', '', '85', 'USD', day(gri), vt, '4', ''],
    [AIR, 'Hong Kong', 'Mumbai airport', 'Air', '', 'kg', '', '3.20', 'USD', vf, vt, '', ''],
    [AIR, 'Hong Kong', 'Mumbai airport', 'Air', 'Fuel surcharge', 'kg', '', '0.65', 'USD', vf, vt, '', ''],
    [AIR, 'Hong Kong', 'Mumbai airport', 'Air', 'AWB fee', 'shipment', '', '35', 'USD', vf, vt, '', ''],
    ['Konkan Roadways', 'Nhava Sheva', 'Pune', 'Road', '', 'trip', '32 ft MXL', '28500', 'Rs.', vf, vt, '', 'no'],
    ['Konkan Roadways', 'Nhava Sheva', 'Pune', 'Road', '', 'trip', '20 ft SXL', '18200', 'Rs.', vf, vt, '', 'no'],
    ['Konkan Roadways', 'Nhava Sheva', 'Pune', 'Road', 'Loading', 'shipment', '', '1500', 'Rs.', vf, vt, '', 'no'],
    [DECCAN, 'Bhiwandi', 'Ahmedabad', 'Road', '', 'trip', '32 ft MXL', '31000', 'INR', vf, vt, '', 'yes'],
    [DECCAN, 'Bhiwandi', 'Ahmedabad', 'Road', '', 'trip', '20 ft SXL', '19800', 'INR', vf, vt, '', 'yes'],
  ];
  return { invoices, rates, shipments, planted };
}
