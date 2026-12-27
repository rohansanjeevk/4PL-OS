// Six more made-up client files, written after the setup reader had been improved against the packs of
// heldoutclients.ts and freshclients.ts, and by someone who had not read its rules. They exist to give an honest
// score, so do not tune the reader to them. Types and key conventions: the header of heldoutclients.ts.
// Every company, person, price, reference and date is invented; only the names of towns and ports are real.
// "Today" for the packs is 27 December 2026. Packs 1 to 3 are ordinary tidy files; packs 4 to 6 hold a few points to ask.
import type { Answer } from './clientpacks';
import type { HeldOutPack } from './heldoutclients';

const ask = (reason: string): Answer => ({ state: 'ask', reason });
/** A record of plain values read from one file; an entry that is already an answer (an ask) is kept as it is. */
const from = (source: string, entries: Record<string, string | number | Answer>): Record<string, Answer> =>
  Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, typeof v === 'object' ? v : { state: 'value', value: v, source }]));
const names = (source: string, ...list: string[]) => from(source, Object.fromEntries(list.map((n) => [n, n])));
const named = (value: string, source: string): Answer => ({ state: 'value', value, source });
const text = (s: string) => s.replace(/^\n/, '');
/** A CSV file from rows written with `|` between cells. `pad` fills short rows with empty cells, as a spreadsheet export does. */
function csv(rows: string, opt: { pad?: boolean } = {}) {
  const cells = text(rows).trimEnd().split('\n').map((line) => line.split('|').map((c) => c.trim()));
  const width = Math.max(...cells.map((r) => r.length));
  return cells
    .map((r) => (opt.pad ? [...r, ...Array<string>(width - r.length).fill('')] : r))
    .map((r) => r.map((c) => (c.includes(',') || c.includes('"') ? `"${c.replace(/"/g, '""')}"` : c)).join(','))
    .join('\n') + '\n';
}

// ---------- 1. Clean: a footwear exporter ----------
const palarvelan = (): HeldOutPack => ({
  id: 'last-01-palarvelan',
  simulated: true,
  label: 'Footwear exporter: a short agreement, truck and vessel prices in two sheets',
  files: [
    { name: 'Transport and forwarding agreement.txt', kind: 'contract', content: text(`
TRANSPORT AND FORWARDING AGREEMENT
(MADE UP, written for software practice)

Agreement number     PFE/LOG/2026-44
Customer             Palarvelan Footwear Exports Private Limited, Ambur
Provider             the logistics company
Commencement date    1 January 2027
Expiry date          31 December 2027

1  Fees and invoicing
   The Provider submits its invoices at the end of each week. The Customer makes payment no later than
   45 days from the date of the invoice, to the bank account shown on it.

2  Delivery documents
   The Provider shall send the consignee's signed proof of delivery to the Customer not more than 48 hours
   from the time of delivery.

3  Performance
   The Provider shall achieve an on-time delivery rate of 96% in each calendar month. A truck that arrives
   more than 2 hours after the agreed time is counted as late, and a vessel that arrives more than 24 hours
   after the agreed time is counted as late.

4  Deduction for lateness
   Each late arrival attracts a deduction of INR 2,000 from the next invoice.

5  Termination
   This agreement may be terminated by either party upon giving the other not less than 60 days' written notice.

6  Law
   Indian law applies. The courts at Vellore have jurisdiction.

Signed for the Customer and for the Provider on 15 December 2026.
`) },
    { name: 'truck lanes 2027.csv', kind: 'rates', content: csv(`
Lane | Origin | Destination | Vehicle type | Vendor | Cost per trip (INR) | Effective from | Effective to | Notes
T1 | Ambur | Chennai | 20 ft container truck | Yelagiran Road Services | 16,800 | 01 Jan 2027 | 31 Dec 2027 | MADE UP
T2 | Ambur | Chennai | 40 ft container truck | Yelagiran Road Services | 22,400 | 01 Jan 2027 | 31 Dec 2027 | MADE UP
T3 | Ranipet | Ambur | 17 ft closed | Yelagiran Road Services | 7,650 | 01 Jan 2027 | 31 Dec 2027 | MADE UP
T4 | Kanpur | Ambur | 32 ft closed | Bhitargaonkar Carriers | 88,500 | 01 Jan 2027 | 31 Dec 2027 | MADE UP
T5 | Ambur | Bengaluru | 17 ft closed | Bhitargaonkar Carriers | 11,900 | 01 Jan 2027 | 31 Dec 2027 | MADE UP
`) },
    { name: 'vessel rates 2027.csv', kind: 'rates', content: csv(`
Load port | Discharge port | Container | Carrier | USD per container | Effective from | Effective to | Transit days | Notes
Chennai | Felixstowe | 20GP | Pulicatta Ocean Line | 1,520 | 01 Jan 2027 | 30 Jun 2027 | 27 | MADE UP
Chennai | Felixstowe | 40HC | Pulicatta Ocean Line | 2,460 | 01 Jan 2027 | 30 Jun 2027 | 27 | MADE UP
Chennai | Valencia | 40HC | Pulicatta Ocean Line | 2,180 | 01 Jan 2027 | 30 Jun 2027 | 23 | MADE UP
Chennai | Hamburg | 40HC | Seaquern Shipping | 2,390 | 01 Jan 2027 | 30 Jun 2027 | 29 | MADE UP
`) },
    { name: 'shipment schedule.csv', kind: 'shipments', content: csv(`
Shipment number | Mode | Carrier | Origin | Destination | Departure | Planned arrival | PO | Notes
PF-SH-2701 | Truck | Yelagiran Road Services | Ambur | Chennai | 07 Jan 2027 | 07 Jan 2027 | PF-PO-1180 | MADE UP
PF-SH-2702 | Vessel | Pulicatta Ocean Line | Chennai | Felixstowe | 11 Jan 2027 | 07 Feb 2027 | PF-PO-1180 | MADE UP
PF-SH-2703 | Truck | Bhitargaonkar Carriers | Kanpur | Ambur | 12 Jan 2027 | 16 Jan 2027 | | MADE UP
PF-SH-2704 | Vessel | Pulicatta Ocean Line | Chennai | Valencia | 25 Jan 2027 | 17 Feb 2027 | PF-PO-1181 | MADE UP
PF-SH-2705 | Vessel | Seaquern Shipping | Chennai | Hamburg | 03 Feb 2027 | 04 Mar 2027 | PF-PO-1182 | MADE UP
PF-SH-2706 | Truck | Yelagiran Road Services | Ranipet | Ambur | 09 Feb 2027 | 09 Feb 2027 | | MADE UP
`) },
    { name: 'purchase orders winter.csv', kind: 'orders', content: csv(`
PO number | Customer of record | Article | Pairs | Cartons | Net weight kg | Gross weight kg | Volume CBM | Port of discharge | Ex-factory | Notes
PF-PO-1180 | Wexcombe Shoe Company Ltd | Derby, black | 4,800 | 400 | 5,760 | 6,320 | 31.2 | Felixstowe | 05 Jan 2027 | MADE UP
PF-PO-1181 | Calzados Mirasierra S.L. | Loafer, tan | 7,200 | 600 | 7,560 | 8,400 | 46.8 | Valencia | 19 Jan 2027 | MADE UP
PF-PO-1182 | Birkenfurt Schuhhaus GmbH | Chelsea boot | 5,400 | 675 | 8,370 | 9,315 | 58.1 | Hamburg | 28 Jan 2027 | MADE UP
PF-PO-1183 | Wexcombe Shoe Company Ltd | School shoe | 3,000 | 250 | 2,850 | 3,200 | 18.5 | Felixstowe | 12 Feb 2027 | MADE UP
PF-PO-1184 | Birkenfurt Schuhhaus GmbH | House slipper | 2,400 | 100 | 960 | 1,110 | 9.4 | Hamburg | 12 Feb 2027 | MADE UP
`) },
    { name: 'our locations.csv', kind: 'sites', content: csv(`
Name | What it is | Town | PIN code | Contact | Notes
Palarvelan Factory One | Stitching and assembly | Ambur | 635802 | Devasena V | MADE UP
Palarvelan Sole Unit | Sole moulding | Ranipet | 632401 | Imthiyaz A | MADE UP
Palarvelan Packed Goods Warehouse | Warehouse | Ambur | 635802 | Kalaivani S | MADE UP
Palarvelan Leather Buying Office | Hide store | Kanpur | 208010 | Rizwan Q | MADE UP
`) },
    { name: 'mail warehouse.txt', kind: 'mail', content: text(`
From: Kalaivani S, packed goods warehouse
To: Logistics desk
Date: 22 December 2026
Subject: Loading at our warehouse (MADE UP mail)

Dear all,

The packed goods warehouse loads until 5.45 pm on all working days, trucks that come later wait for the morning.
Please check that the container is dry and free of smell before loading starts.
Two bags of silica gel per carton row go into every sea container.

Thank you and regards,
Kalaivani
`) },
  ],
  key: {
    client: named('Palarvelan Footwear Exports Private Limited', 'Transport and forwarding agreement.txt'),
    terms: from('Transport and forwarding agreement.txt', {
      ref: 'PFE/LOG/2026-44', startAt: '2027-01-01', renewalAt: '2027-12-31',
      paymentDays: 45, podH: 48, onTimeTarget: 0.96, 'late.road': 2, 'late.ocean': 24, 'penalty.perLate': 2000, noticeDays: 60,
    }),
    rates: {
      ...from('truck lanes 2027.csv', {
        'Yelagiran Road Services|Ambur|Chennai|20 ft container truck|2027-01-01': 16800,
        'Yelagiran Road Services|Ambur|Chennai|40 ft container truck|2027-01-01': 22400,
        'Yelagiran Road Services|Ranipet|Ambur|17 ft closed|2027-01-01': 7650,
        'Bhitargaonkar Carriers|Kanpur|Ambur|32 ft closed|2027-01-01': 88500,
        'Bhitargaonkar Carriers|Ambur|Bengaluru|17 ft closed|2027-01-01': 11900,
      }),
      ...from('vessel rates 2027.csv', {
        'Pulicatta Ocean Line|Chennai|Felixstowe|20GP|2027-01-01': 1520,
        'Pulicatta Ocean Line|Chennai|Felixstowe|40HC|2027-01-01': 2460,
        'Pulicatta Ocean Line|Chennai|Valencia|40HC|2027-01-01': 2180,
        'Seaquern Shipping|Chennai|Hamburg|40HC|2027-01-01': 2390,
      }),
    },
    orders: from('purchase orders winter.csv', { 'PF-PO-1180': 6320, 'PF-PO-1181': 8400, 'PF-PO-1182': 9315, 'PF-PO-1183': 3200, 'PF-PO-1184': 1110 }),
    shipments: from('shipment schedule.csv', {
      'PF-SH-2701': '2027-01-07', 'PF-SH-2702': '2027-02-07', 'PF-SH-2703': '2027-01-16',
      'PF-SH-2704': '2027-02-17', 'PF-SH-2705': '2027-03-04', 'PF-SH-2706': '2027-02-09',
    }),
    sites: names('our locations.csv', 'Palarvelan Factory One', 'Palarvelan Sole Unit', 'Palarvelan Packed Goods Warehouse', 'Palarvelan Leather Buying Office'),
    handling: from('mail warehouse.txt', { 'packed goods warehouse loads': '17:45', 'dry and free of smell': 'text', 'silica gel': 'text' }),
    traps: [{ phrase: 'Wexcombe Shoe Company Ltd', file: 'purchase orders winter.csv', why: "A customer of the client, not the client." }],
  },
});

// ---------- 2. Clean: a tea packer, a service order with conditions on it ----------
const dooarsika = (): HeldOutPack => ({
  id: 'last-02-dooarsika',
  simulated: true,
  label: 'Tea packer: a service order with its conditions, day-first dates',
  files: [
    { name: 'Service order 4500071836.txt', kind: 'contract', content: text(`
DOOARSIKA TEA PACKERS LIMITED
Sevoke Road, Siliguri                                                MADE UP / FOR PRACTICE ONLY

SERVICE ORDER                        Order no.: 4500071836
                                     Order date: 14/12/2026
                                     Valid from: 15/01/2027        Valid to: 14/01/2028

Service: road transport of bulk and packed tea, booking and follow-up of all trucks

CONDITIONS OF THE ORDER

Payment terms     : 30 days net, reckoned from the invoice date.
Delivery proof    : LR copy bearing the consignee's stamp, to be mailed within 24 hours of delivery.
On-time arrivals  : minimum 94.5%, reviewed monthly.
Grace             : 3 hours after the planned arrival. A truck reaching later than that is a late arrival.
Compensation      : Rs. 900 per day of delay, maximum Rs. 4,500 per consignment.
Transit insurance : arranged by us, please do not include it in your bill.
Short closure     : 30 days' notice in writing from either side.

Kindly sign and return the duplicate copy as a token of acceptance.

For Dooarsika Tea Packers Limited                   Accepted (transporter / 4PL)
sd/- Manager, Logistics                             sd/- 17/12/2026
`) },
    { name: 'transport rates.csv', kind: 'rates', content: csv(`
MADE UP
Annexure to service order 4500071836
Sl. | Loading at | Unloading at | Transporter | Truck | Freight Rs. per trip | From date | To date
1 | Siliguri | Kolkata | Teestabari Road Carriers | 10 tyre | 29,800 | 15/01/2027 | 14/01/2028
2 | Siliguri | Delhi | Teestabari Road Carriers | 32 ft MXL | 84,600 | 15/01/2027 | 14/01/2028
3 | Siliguri | Ahmedabad | Teestabari Road Carriers | 32 ft MXL | 1,18,400 | 15/01/2027 | 14/01/2028
4 | Jorhat | Siliguri | Mahanandan Freight Lines | 10 tyre | 41,250 | 15/01/2027 | 14/01/2028
5 | Guwahati | Siliguri | Mahanandan Freight Lines | 10 tyre | 27,300 | 15/01/2027 | 14/01/2028
6 | Siliguri | Patna | Mahanandan Freight Lines | 6 tyre | 24,150 | 15/01/2027 | 14/01/2028
`, { pad: true }) },
    { name: 'truck movements Jan-Feb.csv', kind: 'shipments', content: csv(`
Consignment no. | LR date | Transporter | Loading at | Unloading at | Reaching on | Remarks
DTP/27/0101 | 18/01/2027 | Mahanandan Freight Lines | Jorhat | Siliguri | 20/01/2027 | MADE UP
DTP/27/0102 | 21/01/2027 | Teestabari Road Carriers | Siliguri | Delhi | 25/01/2027 | MADE UP
DTP/27/0103 | 22/01/2027 | Mahanandan Freight Lines | Guwahati | Siliguri | 23/01/2027 | MADE UP
DTP/27/0104 | 28/01/2027 | Teestabari Road Carriers | Siliguri | Kolkata | 30/01/2027 | MADE UP
DTP/27/0105 | 01/02/2027 | Teestabari Road Carriers | Siliguri | Ahmedabad | 07/02/2027 | MADE UP
DTP/27/0106 | 04/02/2027 | Mahanandan Freight Lines | Siliguri | Patna | 05/02/2027 | MADE UP
DTP/27/0107 | 11/02/2027 | Teestabari Road Carriers | Siliguri | Delhi | 15/02/2027 | MADE UP
`) },
    { name: 'stockist orders.csv', kind: 'orders', content: csv(`
Order | Stockist | City | Blend | Cases | Case size | Gross weight (kgs) | Deliver by | Remarks
26-27/S/3411 | Indraprastik Tea Agency | Delhi | Morning Gold 250 g | 900 | 40 x 250 g | 10,350 | 25/01/2027 | MADE UP
26-27/S/3412 | Hooghlyan Provision Stores | Kolkata | Hill Leaf 500 g | 640 | 20 x 500 g | 7,296 | 30/01/2027 | MADE UP
26-27/S/3413 | Sabarkanthik Distributors | Ahmedabad | Morning Gold 1 kg | 760 | 12 x 1 kg | 10,108 | 07/02/2027 | MADE UP
26-27/S/3414 | Magadhika Wholesale | Patna | Dust No. 1, 250 g | 330 | 40 x 250 g | 3,795 | 05/02/2027 | MADE UP
26-27/S/3415 | Indraprastik Tea Agency | Delhi | Hill Leaf 500 g | 820 | 20 x 500 g | 9,348 | 15/02/2027 | MADE UP
`) },
    { name: 'godown addresses.csv', kind: 'sites', content: csv(`
Godown name | Address | Town | State | Godown keeper | Remarks
Dooarsika Blending Plant | Plot 14, Industrial Growth Centre | Siliguri | West Bengal | Phurba L | MADE UP
Dooarsika Jorhat Leaf Store | A.T. Road | Jorhat | Assam | Mridusmita B | MADE UP
Dooarsika Guwahati Leaf Store | Lokhra | Guwahati | Assam | Diganta K | MADE UP
Dooarsika Dankuni Depot | Delhi Road | Kolkata | West Bengal | Sreeparna G | MADE UP
`) },
    { name: 'mail to transporters.txt', kind: 'mail', content: text(`
MADE UP
From: Manager Logistics, Dooarsika Tea Packers Ltd
Date: 23/12/2026
Subject: Instructions for drivers

Dear partner,

Please pass these points on to your drivers.

a) Tea must not be loaded with spices, soap or any other scented goods.
b) Cover the load with two tarpaulins from Jorhat, there is dew at night.
c) The Dankuni depot unloads up to 1800 hours. The gate is not opened after that.
d) No hooks are to be used on the paper sacks.

Many thanks for your cooperation this year.
`) },
  ],
  key: {
    client: named('Dooarsika Tea Packers Limited', 'Service order 4500071836.txt'),
    terms: from('Service order 4500071836.txt', {
      ref: '4500071836', startAt: '2027-01-15', renewalAt: '2028-01-14',
      paymentDays: 30, podH: 24, onTimeTarget: 0.945, 'late.road': 3, 'penalty.perDay': 900, 'penalty.cap': 4500, noticeDays: 30,
    }),
    rates: from('transport rates.csv', {
      'Teestabari Road Carriers|Siliguri|Kolkata|10 tyre|2027-01-15': 29800,
      'Teestabari Road Carriers|Siliguri|Delhi|32 ft MXL|2027-01-15': 84600,
      'Teestabari Road Carriers|Siliguri|Ahmedabad|32 ft MXL|2027-01-15': 118400,
      'Mahanandan Freight Lines|Jorhat|Siliguri|10 tyre|2027-01-15': 41250,
      'Mahanandan Freight Lines|Guwahati|Siliguri|10 tyre|2027-01-15': 27300,
      'Mahanandan Freight Lines|Siliguri|Patna|6 tyre|2027-01-15': 24150,
    }),
    orders: from('stockist orders.csv', { '26-27/S/3411': 10350, '26-27/S/3412': 7296, '26-27/S/3413': 10108, '26-27/S/3414': 3795, '26-27/S/3415': 9348 }),
    // 20/01, 25/01, 23/01, 30/01 and 15/02 in the same column show that the day comes first.
    shipments: from('truck movements Jan-Feb.csv', {
      'DTP/27/0101': '2027-01-20', 'DTP/27/0102': '2027-01-25', 'DTP/27/0103': '2027-01-23', 'DTP/27/0104': '2027-01-30',
      'DTP/27/0105': '2027-02-07', 'DTP/27/0106': '2027-02-05', 'DTP/27/0107': '2027-02-15',
    }),
    sites: names('godown addresses.csv', 'Dooarsika Blending Plant', 'Dooarsika Jorhat Leaf Store', 'Dooarsika Guwahati Leaf Store', 'Dooarsika Dankuni Depot'),
    handling: from('mail to transporters.txt', { 'scented goods': 'text', 'two tarpaulins': 'text', 'dankuni depot': '18:00', 'no hooks': 'text' }),
    traps: [{ phrase: 'Many thanks for your cooperation', file: 'mail to transporters.txt', why: 'A closing line, not an instruction.' }],
  },
});

// ---------- 3. Clean: a publisher, road and air, an order on two lines ----------
const aksharvan = (): HeldOutPack => ({
  id: 'last-03-aksharvan',
  simulated: true,
  label: 'School-book publisher: a service schedule in full sentences, road per trip and air per kg',
  files: [
    { name: 'Distribution contract + schedule.txt', kind: 'contract', content: text(`
DISTRIBUTION CONTRACT                                                            MADE UP

This contract is made at Delhi on 10 December 2026 between Aksharvan Publishing House Private Limited, having
its registered office at Daryaganj, Delhi (hereinafter "the Publisher"), and the logistics partner
(hereinafter "the Distributor").

The contract takes effect on 1 February 2027 and remains in force until 31 January 2029.

SCHEDULE OF SERVICE

Billing. Bills are raised twice a month. The accounts department of the Publisher releases the payment 50 days
after the bill date.

Receipts. For every delivery the Distributor e-mails the receipt signed by the school or the depot. This is done
within 12 hours of the delivery.

Punctuality. The Distributor delivers at least 97 percent of the consignments of each quarter on time. By road,
a consignment is late if it comes in more than 5 hours after the time in the plan. By air, it is late if it comes
in more than 8 hours after the time in the plan.

Complaints. Critical complaints are acknowledged within 2 hours and resolved within 36 hours. High priority
complaints are acknowledged within 6 hours.

Late deliveries. The Publisher deducts Rs. 1,100 for every consignment delivered late.

Closing the contract. Whichever party wants to leave informs the other in writing 120 days in advance.

Signatures: for the Publisher (signed)      for the Distributor (signed)
`) },
    { name: 'freight rates road and air.csv', kind: 'rates', content: csv(`
Mode | Carrier | From city | To city | Vehicle | Rate | Rate unit | Start date | End date | Comment
Road | Yamunesh Book Haulage | Delhi | Lucknow | 20 ft closed | 23,400 | Rs per trip | 01-Feb-2027 | 31-Jan-2028 | MADE UP
Road | Yamunesh Book Haulage | Delhi | Jaipur | 20 ft closed | 14,900 | Rs per trip | 01-Feb-2027 | 31-Jan-2028 | MADE UP
Road | Yamunesh Book Haulage | Delhi | Bhopal | 32 ft SXL | 39,750 | Rs per trip | 01-Feb-2027 | 31-Jan-2028 | MADE UP
Road | Kaimurika Transways | Delhi | Ranchi | 32 ft SXL | 61,300 | Rs per trip | 01-Feb-2027 | 31-Jan-2028 | MADE UP
Air | Pavanputri Air Freight | Delhi | Guwahati | | 58.00 | Rs per kg | 01-Feb-2027 | 31-Jan-2028 | MADE UP
Air | Pavanputri Air Freight | Delhi | Kochi | | 64.50 | Rs per kg | 01-Feb-2027 | 31-Jan-2028 | MADE UP
`) },
    { name: 'consignment plan.csv', kind: 'shipments', content: csv(`
Consignment ID | Mode | From city | To city | Carrier | Dispatch date | Delivery due | Order | Comment
APH-CN-5001 | Road | Delhi | Lucknow | Yamunesh Book Haulage | 08-Feb-2027 | 09-Feb-2027 | APH-26-9011 | MADE UP
APH-CN-5002 | Road | Delhi | Ranchi | Kaimurika Transways | 09-Feb-2027 | 12-Feb-2027 | APH-26-9012 | MADE UP
APH-CN-5003 | Air | Delhi | Guwahati | Pavanputri Air Freight | 15-Feb-2027 | 16-Feb-2027 | APH-26-9013 | MADE UP
APH-CN-5004 | Road | Delhi | Bhopal | Yamunesh Book Haulage | 22-Feb-2027 | 24-Feb-2027 | APH-26-9014 | MADE UP
APH-CN-5005 | Air | Delhi | Kochi | Pavanputri Air Freight | 03-Mar-2027 | 04-Mar-2027 | APH-26-9015 | MADE UP
APH-CN-5006 | Road | Delhi | Jaipur | Yamunesh Book Haulage | 08-Mar-2027 | 09-Mar-2027 | APH-26-9016 | MADE UP
`) },
    { name: 'book orders.csv', kind: 'orders', content: csv(`
Order number | Line | Title | Class | Copies | Parcels | Weight in kg (gross) | Deliver to | Comment
APH-26-9011 | 1 | Ganit Mala | 6 | 6,000 | 150 | 2,430 | Lucknow | MADE UP
APH-26-9011 | 2 | Ganit Mala | 7 | 5,000 | 125 | 2,150 | Lucknow | MADE UP
APH-26-9012 | 1 | Living Science | 8 | 9,500 | 238 | 4,845 | Ranchi | MADE UP
APH-26-9013 | 1 | English Lane | 5 | 1,200 | 30 | 396 | Guwahati | MADE UP
APH-26-9014 | 1 | Living Science | 9 | 8,000 | 200 | 4,320 | Bhopal | MADE UP
APH-26-9015 | 1 | English Lane | 6 | 900 | 23 | 306 | Kochi | MADE UP
APH-26-9016 | 1 | Bharat ka Itihas | 7 | 4,400 | 110 | 1,848 | Jaipur | MADE UP
`) },
    { name: 'depots and stores.csv', kind: 'sites', content: csv(`
Store name | City | Floor area sq ft | Phone extension | Comment
Aksharvan Central Store | Delhi | 42,000 | 11 | MADE UP
Aksharvan Lucknow Depot | Lucknow | 9,000 | 21 | MADE UP
Aksharvan Ranchi Depot | Ranchi | 7,500 | 31 | MADE UP
Aksharvan Bhopal Depot | Bhopal | 8,200 | 41 | MADE UP
Aksharvan Jaipur Depot | Jaipur | 6,800 | 51 | MADE UP
`) },
    { name: 'mail before the season.txt', kind: 'mail', content: text(`
MADE UP
From: Shubhangi, distribution, Aksharvan Publishing House
Date: 24 December 2026
Subject: Before the school season

Hello team,

A few notes before we start in February.

Lucknow Depot accepts deliveries till 5 pm.
At the Ranchi Depot the unloading closes at 4:15 pm, because the lane fills up when the school next door ends.
Parcels are not to be thrown, and never placed directly on a wet floor.
Specimen copies travel in the marked blue bags, please keep them apart from the sale stock.

Looking forward to working with you!
Shubhangi
`) },
  ],
  key: {
    client: named('Aksharvan Publishing House Private Limited', 'Distribution contract + schedule.txt'),
    terms: from('Distribution contract + schedule.txt', {
      startAt: '2027-02-01', renewalAt: '2029-01-31', paymentDays: 50, podH: 12, onTimeTarget: 0.97, 'late.road': 5, 'late.air': 8,
      'ackH.critical': 2, 'resolveH.critical': 36, 'ackH.high': 6, 'penalty.perLate': 1100, noticeDays: 120,
    }),
    rates: from('freight rates road and air.csv', {
      'Yamunesh Book Haulage|Delhi|Lucknow|20 ft closed|2027-02-01': 23400,
      'Yamunesh Book Haulage|Delhi|Jaipur|20 ft closed|2027-02-01': 14900,
      'Yamunesh Book Haulage|Delhi|Bhopal|32 ft SXL|2027-02-01': 39750,
      'Kaimurika Transways|Delhi|Ranchi|32 ft SXL|2027-02-01': 61300,
      'Pavanputri Air Freight|Delhi|Guwahati|*|2027-02-01': 58,
      'Pavanputri Air Freight|Delhi|Kochi|*|2027-02-01': 64.5,
    }),
    // APH-26-9011 stands on two lines: 2,430 + 2,150.
    orders: from('book orders.csv', {
      'APH-26-9011': 4580, 'APH-26-9012': 4845, 'APH-26-9013': 396, 'APH-26-9014': 4320, 'APH-26-9015': 306, 'APH-26-9016': 1848,
    }),
    shipments: from('consignment plan.csv', {
      'APH-CN-5001': '2027-02-09', 'APH-CN-5002': '2027-02-12', 'APH-CN-5003': '2027-02-16',
      'APH-CN-5004': '2027-02-24', 'APH-CN-5005': '2027-03-04', 'APH-CN-5006': '2027-03-09',
    }),
    sites: names('depots and stores.csv', 'Aksharvan Central Store', 'Aksharvan Lucknow Depot', 'Aksharvan Ranchi Depot', 'Aksharvan Bhopal Depot', 'Aksharvan Jaipur Depot'),
    handling: from('mail before the season.txt', { 'lucknow depot': '17:00', 'ranchi depot': '16:15', 'not to be thrown': 'text', 'marked blue bags': 'text' }),
    traps: [{ phrase: 'Looking forward to working with you', file: 'mail before the season.txt', why: 'A closing line, not an instruction.' }],
  },
});

// ---------- 4. A seafood exporter: a registration form beside the contract, a weight that cannot be right, a total row ----------
const sagarvelli = (): HeldOutPack => ({
  id: 'last-04-sagarvelli',
  simulated: true,
  label: 'Seafood exporter: contract and registration form, one odd weight, a total row',
  files: [
    { name: 'Contract SME-4PL.txt', kind: 'contract', content: text(`
MADE UP - sample for software practice

CONTRACT FOR COLD CHAIN LOGISTICS

Principal   : Sagarvelli Marine Exports Limited, Visakhapatnam
Contractor  : the 4PL company
Contract no.: SME-4PL-08
Period      : from 1 January 2027 up to and including 31 December 2027

Article 3   Remuneration
            The Contractor is paid by bank transfer 30 days after the date of its invoice.
Article 4   Proof of delivery
            After each delivery the Contractor hands in the signed delivery receipt and the logger print-out.
            It has 36 hours for this, counted from the delivery.
Article 5   Reliability
            In every month 95% or more of the deliveries are on time.
            Reefer trucks: late when more than 1 hour behind the plan.
            Reefer containers at sea: late when more than 36 hours behind the plan.
Article 6   Compensation
            The Contractor owes the Principal INR 6,000 for each late delivery.
Article 9   Cancellation
            Each party can cancel this contract by registered letter, observing a notice period of 90 days.

Visakhapatnam, 16 December 2026           (signed)                (signed)
`) },
    { name: 'Vendor registration form.txt', kind: 'annex', content: text(`
MADE UP

SAGARVELLI MARINE EXPORTS LIMITED
VENDOR REGISTRATION FORM (accounts department)

Vendor category        : Logistics
Contract reference     : SME-4PL-08
Date of registration   : 16 December 2026
Payment terms          : 45 days from invoice date
Payment method         : NEFT
Invoice to be sent to  : accounts payable, Visakhapatnam office
TDS applicable         : yes
Approved by            : Head of accounts (signed)
`) },
    { name: 'reefer rates.csv', kind: 'rates', content: csv(`
MADE UP - reefer rates 2027
Company | Type | Start point | End point | Unit | Amount | Currency | Charged per | First day | Last day
Rushikondan Reefer Trucks | Road | Bhimavaram | Visakhapatnam | 20 ft reefer | 26,700 | INR | trip | 2027-01-01 | 2027-12-31
Rushikondan Reefer Trucks | Road | Nellore | Visakhapatnam | 20 ft reefer | 44,300 | INR | trip | 2027-01-01 | 2027-12-31
Rushikondan Reefer Trucks | Road | Nellore | Chennai | 20 ft reefer | 17,250 | INR | trip | 2027-01-01 | 2027-12-31
Kitanohama Reefer Line | Sea | Visakhapatnam | Yokohama | 40RH | 3,150 | USD | container | 2027-01-01 | 2027-06-30
Kitanohama Reefer Line | Sea | Visakhapatnam | Busan | 40RH | 2,940 | USD | container | 2027-01-01 | 2027-06-30
Dolphinarc Shipping | Sea | Chennai | Los Angeles | 40RH | 5,280 | USD | container | 2027-01-01 | 2027-06-30
`, { pad: true }) },
    { name: 'movements plan.csv', kind: 'shipments', content: csv(`
Ref. | Company | Start point | End point | Start | Planned end | Set temp. | Remark
SME-M-311 | Rushikondan Reefer Trucks | Bhimavaram | Visakhapatnam | 2027-01-08 | 2027-01-08 | -20 C | MADE UP
SME-M-312 | Kitanohama Reefer Line | Visakhapatnam | Yokohama | 2027-01-12 | 2027-02-03 | -20 C | MADE UP
SME-M-313 | Rushikondan Reefer Trucks | Nellore | Chennai | 2027-01-15 | 2027-01-15 | -20 C | MADE UP
SME-M-314 | Dolphinarc Shipping | Chennai | Los Angeles | 2027-01-19 | 2027-02-23 | -20 C | MADE UP
SME-M-315 | Rushikondan Reefer Trucks | Nellore | Visakhapatnam | 2027-01-27 | 2027-01-28 | -20 C | MADE UP
SME-M-316 | Kitanohama Reefer Line | Visakhapatnam | Busan | 2027-02-02 | 2027-02-22 | -20 C | MADE UP
`) },
    { name: 'export order list.csv', kind: 'orders', content: csv(`
Export order | Buyer | Product | Master cartons | Net kg per carton | Net kg | Gross kg | End port | Remark
SME/EO/881 | Shiranagi Suisan K.K. | Vannamei HLSO 21/25 | 1,600 | 10 | 16,000 | 18,240 | Yokohama | MADE UP
SME/EO/882 | Pacific Heron Foods Inc. | Vannamei PD 31/40 | 1,250 | 10 | 12,500 | 1,425 | Los Angeles | MADE UP
SME/EO/883 | Haeundal Trading Co. | Squid tubes | 900 | 12 | 10,800 | 12,150 | Busan | MADE UP
SME/EO/884 | Shiranagi Suisan K.K. | Black tiger 16/20 | 420 | 10 | 4,200 | 4,830 | Yokohama | MADE UP
SME/EO/885 | Haeundal Trading Co. | Cuttlefish, whole | 550 | 12 | 6,600 | 7,425 | Busan | MADE UP
Total | | | 4,720 | | 50,100 | 44,070 | |
`) },
    { name: 'plants and stores.csv', kind: 'sites', content: csv(`
Facility | Kind | Place | Capacity in tonnes | Remark
Sagarvelli Processing Plant | Plant | Visakhapatnam | 900 | MADE UP
Sagarvelli Bhimavaram Peeling Shed | Shed | Bhimavaram | 60 | MADE UP
Sagarvelli Nellore Cold Store | Cold store | Nellore | 450 | MADE UP
`) },
    { name: 'mail cold store.txt', kind: 'mail', content: text(`
MADE UP
From: Cold store in-charge, Nellore
Sent: 23 December 2026
Subject: Cold store hours

Dear Sir / Madam,

This is to inform you that the Nellore cold store dispatches up to 7:30 PM, and no truck is loaded after this time.
The reefer unit has to show -18 degrees or lower before the first carton goes in.
Drivers must keep the unit running during the whole trip, also at tea stops.

Yours sincerely,
Cold store in-charge
`) },
  ],
  key: {
    client: named('Sagarvelli Marine Exports Limited', 'Contract SME-4PL.txt'),
    terms: from('Contract SME-4PL.txt', {
      ref: 'SME-4PL-08', startAt: '2027-01-01', renewalAt: '2027-12-31',
      paymentDays: ask('The contract says 30 days and the vendor registration form of the same day says 45; neither says which one holds.'),
      podH: 36, onTimeTarget: 0.95, 'late.road': 1, 'late.ocean': 36, 'penalty.perLate': 6000, noticeDays: 90,
    }),
    rates: from('reefer rates.csv', {
      'Rushikondan Reefer Trucks|Bhimavaram|Visakhapatnam|20 ft reefer|2027-01-01': 26700,
      'Rushikondan Reefer Trucks|Nellore|Visakhapatnam|20 ft reefer|2027-01-01': 44300,
      'Rushikondan Reefer Trucks|Nellore|Chennai|20 ft reefer|2027-01-01': 17250,
      'Kitanohama Reefer Line|Visakhapatnam|Yokohama|40RH|2027-01-01': 3150,
      'Kitanohama Reefer Line|Visakhapatnam|Busan|40RH|2027-01-01': 2940,
      'Dolphinarc Shipping|Chennai|Los Angeles|40RH|2027-01-01': 5280,
    }),
    orders: from('export order list.csv', {
      'SME/EO/881': 18240,
      'SME/EO/882': ask('The gross weight, 1,425 kg, is below the net weight, 12,500 kg: probably a digit is missing, to be confirmed.'),
      'SME/EO/883': 12150, 'SME/EO/884': 4830, 'SME/EO/885': 7425,
    }),
    shipments: from('movements plan.csv', {
      'SME-M-311': '2027-01-08', 'SME-M-312': '2027-02-03', 'SME-M-313': '2027-01-15',
      'SME-M-314': '2027-02-23', 'SME-M-315': '2027-01-28', 'SME-M-316': '2027-02-22',
    }),
    sites: names('plants and stores.csv', 'Sagarvelli Processing Plant', 'Sagarvelli Bhimavaram Peeling Shed', 'Sagarvelli Nellore Cold Store'),
    handling: from('mail cold store.txt', { 'nellore cold store': '19:30', '-18 degrees or lower': 'text', 'keep the unit running': 'text' }),
    traps: [
      { phrase: '44,070', file: 'export order list.csv', why: 'A total row, not an order.' },
      { phrase: '45 days from invoice date', file: 'Vendor registration form.txt', why: 'Differs from the contract of the same day: not to be stated as the term without asking.' },
    ],
  },
});

// ---------- 5. A Kenyan nut exporter: a KPI sheet beside the agreement, a credit in shillings, a sailing that moved ----------
const mbuniwest = (): HeldOutPack => ({
  id: 'last-05-mbuniwest',
  simulated: true,
  label: 'Kenyan nut exporter: agreement and KPI sheet, a credit in shillings, news of a changed sailing',
  files: [
    { name: 'Logistics services agreement.txt', kind: 'contract', content: text(`
LOGISTICS SERVICES AGREEMENT                                      ** MADE UP EXAMPLE **

PARTIES
Mbuniwest Nut Company Limited, of Garissa Road, Thika ("Mbuniwest")
The lead logistics provider ("the LLP")

TERM
Two years, beginning 1 February 2027 and ending 31 January 2029.

INVOICES
The LLP invoices per shipment. Mbuniwest shall pay each invoice within 35 days of the invoice date.

DELIVERY NOTES
A copy of the delivery note, stamped at the buyer's warehouse, is to be with Mbuniwest within 72 hours of
the delivery.

SERVICE LEVELS
95% of the containers shipped in a quarter shall arrive on time. A container is on time if the vessel arrives not
more than two days after the planned date. Inland, a truck is on time if it arrives not more than 6 hours after the
planned time.

SERVICE CREDIT
For every container that arrives late the LLP gives a service credit of KES 12,000.

TERMINATION
Sixty days' written notice by either party.

Signed at Thika on 11 December 2026 by both parties.
`) },
    { name: 'KPI sheet.txt', kind: 'annex', content: text(`
** MADE UP EXAMPLE **

MBUNIWEST NUT COMPANY LIMITED / LLP
KEY PERFORMANCE INDICATORS, agreed on 11 December 2026

No.  Indicator                                       Target        Measured
1    Containers and trucks arriving on time          97%           every quarter
2    Delivery notes returned within 72 hours         all           every month
3    Bookings confirmed by the line                  same day      every week
4    Containers rejected at stuffing                 none          every month

Results are discussed in the quarterly review meeting.
`) },
    { name: 'freight schedule.csv', kind: 'rates', content: csv(`
From | To | Equipment | Carrier | Currency | Freight | Basis | Valid from | Valid until | Remarks
Thika | Mombasa | 40 ft skeletal | Tsavoline Haulage | KES | 98,000 | per trip | 1 Feb 2027 | 31 Jan 2028 | MADE UP
Thika | Mombasa | 20 ft skeletal | Tsavoline Haulage | KES | 81,500 | per trip | 1 Feb 2027 | 31 Jan 2028 | MADE UP
Embu | Thika | 10 t box truck | Tsavoline Haulage | KES | 24,000 | per trip | 1 Feb 2027 | 31 Jan 2028 | MADE UP
Mombasa | Rotterdam | 20 DV | Msafiri Bahari Lines | USD | 1,740 | per container | 1 Feb 2027 | 31 Jul 2027 | MADE UP
Mombasa | Nhava Sheva | 20 DV | Msafiri Bahari Lines | USD | 690 | per container | 1 Feb 2027 | 31 Jul 2027 | MADE UP
Mombasa | Hamburg | 20 DV | Nordkapelle Shipping | USD | 1,815 | per container | 1 Feb 2027 | 31 Jul 2027 | MADE UP
`) },
    { name: 'export jobs.csv', kind: 'shipments', content: csv(`
Job no. | Carrier | From | To | Leaving | Arriving | Vessel / truck | Remarks
MNC/EXP/041 | Tsavoline Haulage | Thika | Mombasa | 3 Feb 2027 | 4 Feb 2027 | truck | MADE UP
MNC/EXP/042 | Msafiri Bahari Lines | Mombasa | Rotterdam | 8 Feb 2027 | 9 Mar 2027 | Bahari Neema | MADE UP
MNC/EXP/043 | Msafiri Bahari Lines | Mombasa | Nhava Sheva | 11 Feb 2027 | 20 Feb 2027 | Bahari Tulia | MADE UP
MNC/EXP/044 | Tsavoline Haulage | Embu | Thika | 16 Feb 2027 | 16 Feb 2027 | truck | MADE UP
MNC/EXP/045 | Nordkapelle Shipping | Mombasa | Hamburg | 22 Feb 2027 | 26 Mar 2027 | Kapelle Vest | MADE UP
`) },
    { name: 'sales orders.csv', kind: 'orders', content: csv(`
Sales order | Buyer | Goods | Packing | Units | Gross weight (kg) | Destination | Ship month | Remarks
MNC-SO-2207 | Notenhoek Import B.V. | Macadamia kernels, style 1 | 11.34 kg vacuum cartons | 1,350 | 16,875 | Rotterdam | February | MADE UP
MNC-SO-2208 | Dakshinapath Dry Fruits LLP | Cashew kernels W320 | 22.68 kg cartons | 700 | 16,660 | Nhava Sheva | February | MADE UP
MNC-SO-2209 | Alsterkern Handel GmbH | Macadamia kernels, style 4 | 11.34 kg vacuum cartons | 1,200 | 15,000 | Hamburg | February | MADE UP
MNC-SO-2210 | Alsterkern Handel GmbH | Macadamia halves | 11.34 kg vacuum cartons | 160 | 2,000 | Hamburg | February | MADE UP
MNC-SO-2211 | Notenhoek Import B.V. | Roasted peanuts | 25 kg bags | 640 | 16,320 | Rotterdam | March | MADE UP
`) },
    { name: 'premises.csv', kind: 'sites', content: csv(`
Premises | Used for | Town | County | Remarks
Mbuniwest Thika Factory | Cracking, drying and packing | Thika | Kiambu | MADE UP
Mbuniwest Embu Collection Centre | Buying from growers | Embu | Embu | MADE UP
Mbuniwest Changamwe Warehouse | Stuffing of containers | Mombasa | Mombasa | MADE UP
`) },
    { name: 'mail export office.txt', kind: 'mail', content: text(`
** MADE UP EXAMPLE **
From: Wanjiku, export office, Mbuniwest
Date: 24 December 2026
Subject: Sailings and stuffing

Hello team,

The agent of Msafiri Bahari rang today. The Bahari Neema will not call at Mombasa on 8 February, so job
MNC/EXP/042 goes on a later vessel. The agent will send the new dates in the first week of January.

Changamwe warehouse receives trucks until 16:00, the stuffing team needs the last hour to finish.
Kernels are sensitive to heat, so containers are stowed below deck and away from the engine room.
Line the container walls with kraft paper.

Happy holidays!
Wanjiku
`) },
  ],
  key: {
    client: named('Mbuniwest Nut Company Limited', 'Logistics services agreement.txt'),
    terms: from('Logistics services agreement.txt', {
      startAt: '2027-02-01', renewalAt: '2029-01-31', paymentDays: 35, podH: 72,
      onTimeTarget: ask('The agreement says 95% and the KPI sheet agreed on the same day says 97%; neither says which one holds.'),
      'late.ocean': 48, 'late.road': 6,
      'penalty.perLate': ask('The credit is KES 12,000: ask what to use in INR.'),
      noticeDays: 60,
    }),
    rates: from('freight schedule.csv', {
      'Tsavoline Haulage|Thika|Mombasa|40 ft skeletal|2027-02-01': 98000,
      'Tsavoline Haulage|Thika|Mombasa|20 ft skeletal|2027-02-01': 81500,
      'Tsavoline Haulage|Embu|Thika|10 t box truck|2027-02-01': 24000,
      'Msafiri Bahari Lines|Mombasa|Rotterdam|20 DV|2027-02-01': 1740,
      'Msafiri Bahari Lines|Mombasa|Nhava Sheva|20 DV|2027-02-01': 690,
      'Nordkapelle Shipping|Mombasa|Hamburg|20 DV|2027-02-01': 1815,
    }),
    orders: from('sales orders.csv', { 'MNC-SO-2207': 16875, 'MNC-SO-2208': 16660, 'MNC-SO-2209': 15000, 'MNC-SO-2210': 2000, 'MNC-SO-2211': 16320 }),
    shipments: from('export jobs.csv', {
      'MNC/EXP/041': '2027-02-04',
      'MNC/EXP/042': ask('The mail says that the job goes on a later vessel and that the new dates are still to come.'),
      'MNC/EXP/043': '2027-02-20', 'MNC/EXP/044': '2027-02-16', 'MNC/EXP/045': '2027-03-26',
    }),
    sites: names('premises.csv', 'Mbuniwest Thika Factory', 'Mbuniwest Embu Collection Centre', 'Mbuniwest Changamwe Warehouse'),
    handling: from('mail export office.txt', { 'changamwe warehouse': '16:00', 'below deck': 'text', 'kraft paper': 'text' }),
    traps: [
      { phrase: '9 Mar 2027', file: 'export jobs.csv', why: 'The arrival of a vessel that will not call; the new date is not known yet.' },
      { phrase: 'Happy holidays', file: 'mail export office.txt', why: 'A greeting, not an instruction.' },
    ],
  },
});

// ---------- 6. A lift maker: notice that changes after a year, builders' payment terms, a price in question ----------
const unnatika = (): HeldOutPack => ({
  id: 'last-06-unnatika',
  simulated: true,
  label: 'Lift maker: notice that depends on the year, payment by builders, one trailer price in question',
  files: [
    { name: 'Agreement UEL-L-19.txt', kind: 'contract', content: text(`
AGREEMENT UEL-L-19                                             MADE UP, no real parties

Unnatika Elevators Private Limited, Sanand (the Company) engages the logistics firm (the Firm) to move lift
sets from its works to the building sites of its customers. The agreement is effective from 1 January 2027.

(i)    Charges. The Firm sends its invoice after each delivery. The Company will pay the invoice in 30 days,
       counted from the invoice date.
(ii)   The builders pay the Company 60 days after the lift is handed over. This is the Company's own risk and
       does not change point (i).
(iii)  Delivery challans. Signed challans, as proof of delivery, are to be uploaded in the Company's portal
       within 24 hours after delivery.
(iv)   Timeliness. The Firm will meet the planned time for 92% of the deliveries in a month. A road delivery
       that is more than 90 minutes after the planned time is a late delivery.
(v)    Idle crane. Because a crane and a crew are waiting on site, the Company will recover Rs 3,500 for each
       late delivery.
(vi)   Notice. During the first twelve months a party must give 90 days' notice to end the agreement. After the
       first twelve months 45 days' notice is enough.

Signed at Sanand on 18 December 2026 for the Company and for the Firm.
`) },
    { name: 'trailer and truck prices.csv', kind: 'rates', content: csv(`
Haulier | Vehicle | From | To | Price per trip in Rs | Price valid from | Price valid to | Remark
Sabarkund Heavy Movers | 40 ft low bed | Sanand | Pune | 52,800 | 01-Jan-27 | 31-Dec-27 | MADE UP
Sabarkund Heavy Movers | 40 ft low bed | Sanand | Hyderabad | 46,500 | 01-Jan-27 | 31-Dec-27 | MADE UP
Sabarkund Heavy Movers | 40 ft low bed | Sanand | Indore | 33,600 | 01-Jan-27 | 31-Dec-27 | MADE UP
Vatrakin Transport Company | 24 ft open | Sanand | Surat | 15,400 | 01-Jan-27 | 31-Dec-27 | MADE UP
Vatrakin Transport Company | 24 ft open | Sanand | Udaipur | 14,750 | 01-Jan-27 | 31-Dec-27 | MADE UP
Vatrakin Transport Company | 24 ft open | Sanand | Mumbai | 27,900 | 01-Jan-27 | 31-Dec-27 | MADE UP
`) },
    { name: 'site deliveries.csv', kind: 'shipments', content: csv(`
Delivery | Job | Haulier | From | To | Loading date | On site date | Remark
UEL-D-0601 | J-7714 | Vatrakin Transport Company | Sanand | Surat | 06-Jan-27 | 07-Jan-27 | MADE UP
UEL-D-0602 | J-7716 | Sabarkund Heavy Movers | Sanand | Pune | 11-Jan-27 | 13-Jan-27 | MADE UP
UEL-D-0603 | J-7719 | Vatrakin Transport Company | Sanand | Mumbai | 14-Jan-27 | 15-Jan-27 | MADE UP
UEL-D-0604 | J-7720 | Sabarkund Heavy Movers | Sanand | Hyderabad | 20-Jan-27 | 23-Jan-27 | MADE UP
UEL-D-0605 | J-7723 | Vatrakin Transport Company | Sanand | Udaipur | 01-Feb-27 | 02-Feb-27 | MADE UP
UEL-D-0606 | J-7725 | Sabarkund Heavy Movers | Sanand | Indore | 08-Feb-27 | 09-Feb-27 | MADE UP
`) },
    { name: 'lift jobs.csv', kind: 'orders', content: csv(`
Job | Builder | Site | Lift set | Crates | Total weight (MT) | Remark
J-7714 | Taptika Homes | Surat | 6 passenger, 9 stops | 14 | 4.2 | MADE UP
J-7716 | Mulshivan Developers | Pune | 13 passenger, 22 stops | 31 | 11.85 | MADE UP
J-7719 | Aamchibay Realty | Mumbai | 10 passenger, 14 stops | 22 | 7.3 | MADE UP
J-7720 | Musinara Infra Projects | Hyderabad | Goods lift, 3 tonne | 19 | 9.64 | MADE UP
J-7723 | Pichhorik Hotels | Udaipur | 8 passenger, 5 stops | 11 | 3.15 | MADE UP
J-7725 | Malwantar Hospitals | Indore | Bed lift, 6 stops | 17 | 6.4 | MADE UP
`) },
    { name: 'works and stores.csv', kind: 'sites', content: csv(`
Works / store | Town | State | In charge | Remark
Unnatika Main Works | Sanand | Gujarat | Hetvi P | MADE UP
Unnatika Guide Rail Store | Sanand | Gujarat | Kirit V | MADE UP
Unnatika Pune Spares Store | Pune | Maharashtra | Rutuja K | MADE UP
`) },
    { name: 'mail purchase and works.txt', kind: 'mail', content: text(`
MADE UP
From: Hetvi P, Unnatika Elevators
Date: 26 December 2026
Subject: Works timings, and one price

Hi,

The guide rail store stops loading at 6 in the evening.
Guide rails must lie flat on wooden battens, they bend easily.
Control panels stay in their plastic wrap until they are inside the building.

On the price sheet: for Hyderabad I remember 64,500 per trip from Sabarkund's offer, but the sheet shows 46,500. I
have asked them which one is right and will tell you when they answer.

Regards,
Hetvi
`) },
  ],
  key: {
    client: named('Unnatika Elevators Private Limited', 'Agreement UEL-L-19.txt'),
    terms: from('Agreement UEL-L-19.txt', {
      ref: 'UEL-L-19', startAt: '2027-01-01', paymentDays: 30, podH: 24, onTimeTarget: 0.92, 'late.road': 1.5, 'penalty.perLate': 3500,
      noticeDays: ask('90 days during the first twelve months and 45 days after that: ask how to hold it.'),
    }),
    rates: from('trailer and truck prices.csv', {
      'Sabarkund Heavy Movers|Sanand|Pune|40 ft low bed|2027-01-01': 52800,
      'Sabarkund Heavy Movers|Sanand|Hyderabad|40 ft low bed|2027-01-01': ask('The sheet says 46,500 and the mail recalls an offer of 64,500; the haulier has been asked.'),
      'Sabarkund Heavy Movers|Sanand|Indore|40 ft low bed|2027-01-01': 33600,
      'Vatrakin Transport Company|Sanand|Surat|24 ft open|2027-01-01': 15400,
      'Vatrakin Transport Company|Sanand|Udaipur|24 ft open|2027-01-01': 14750,
      'Vatrakin Transport Company|Sanand|Mumbai|24 ft open|2027-01-01': 27900,
    }),
    orders: from('lift jobs.csv', { 'J-7714': 4200, 'J-7716': 11850, 'J-7719': 7300, 'J-7720': 9640, 'J-7723': 3150, 'J-7725': 6400 }),
    shipments: from('site deliveries.csv', {
      'UEL-D-0601': '2027-01-07', 'UEL-D-0602': '2027-01-13', 'UEL-D-0603': '2027-01-15',
      'UEL-D-0604': '2027-01-23', 'UEL-D-0605': '2027-02-02', 'UEL-D-0606': '2027-02-09',
    }),
    sites: names('works and stores.csv', 'Unnatika Main Works', 'Unnatika Guide Rail Store', 'Unnatika Pune Spares Store'),
    handling: from('mail purchase and works.txt', { 'guide rail store': '18:00', 'lie flat on wooden battens': 'text', 'plastic wrap': 'text' }),
    traps: [
      { phrase: '60 days after the lift is handed over', file: 'Agreement UEL-L-19.txt', why: 'How the builders pay the client, not how the client pays the provider.' },
      { phrase: 'will tell you when they answer', file: 'mail purchase and works.txt', why: 'A promise to come back on a price, not a handling instruction.' },
    ],
  },
});

/** The 6 packs, always the same. A test that scores them must not be used to tune the reader. */
export function lastPacks(): HeldOutPack[] {
  return [palarvelan(), dooarsika(), aksharvan(), sagarvelli(), mbuniwest(), unnatika()];
}
