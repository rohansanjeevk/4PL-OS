// Four made-up client packs with their answer keys (#1463): the other half of the second set (blindclients2.ts). Every company, person, price, reference and date is invented.
// What that one run showed is in docs/SETUP_CREW.md; the crew was then mended on them, so from here on they are a floor
// that must not be lost, not a measure. Key conventions: the header of heldoutclients.ts.
type Answer = { state: 'value'; value: string | number; source?: string } | { state: 'ask'; reason: string };
type PackFile = { name: string; kind: 'contract' | 'annex' | 'rates' | 'shipments' | 'orders' | 'sites' | 'mail'; content: string };
interface Key {
  client: Answer;
  terms: Record<string, Answer>;
  rates: Record<string, Answer>;
  orders: Record<string, Answer>;
  shipments: Record<string, Answer>;
  sites: Record<string, Answer>;
  handling: Record<string, Answer>;
  traps: { phrase: string; file: string; why: string }[];
}
export type Pack = {
  id: string; simulated: true; label: string; files: PackFile[]; key: Key;
  said: Record<string, { file: string; words: string }>;
};

/** An answer with the file and the words it stands in. */
type Row = [name: string, answer: string | number | { ask: string }, file: string, words: string];
const ans = (a: Row[1], file: string): Answer => (typeof a === 'object' ? { state: 'ask', reason: a.ask } : { state: 'value', value: a, source: file });
function pack(p: {
  id: string; label: string; files: PackFile[]; client: [string, string, string];
  terms: Row[]; rates: Row[]; orders: Row[]; shipments: Row[]; sites: Row[]; handling: Row[]; traps: Key['traps'];
}): Pack {
  const said: Pack['said'] = { client: { file: p.client[1], words: p.client[2] } };
  const part = (one: string, rows: Row[]) => {
    const out: Record<string, Answer> = {};
    for (const [name, a, file, words] of rows) {
      if (name in out) throw new Error(`${p.id}: ${one} ${name} twice`);
      out[name] = ans(a, file);
      said[`${one} ${name}`] = { file, words };
    }
    return out;
  };
  return {
    id: p.id, simulated: true, label: p.label, files: p.files,
    key: {
      client: { state: 'value', value: p.client[0], source: p.client[1] },
      terms: part('term', p.terms), rates: part('rate', p.rates), orders: part('order', p.orders),
      shipments: part('shipment', p.shipments), sites: part('site', p.sites), handling: part('handling', p.handling), traps: p.traps,
    },
    said,
  };
}

/* ------------------------------------------------------------------ 1. Tea, Assam and Kolkata. Tidy. */

const TEA = {
  agr: 'Logistics Coordination Agreement DCT-LOG-2026-07.txt',
  sch: 'Schedule A - Incidents and Care of Tea.txt',
  rate: 'Road rates Oct 2026.csv',
  ship: 'Shipment tracker 26 Dec 2026.csv',
  ord: 'Order book.csv',
  site: 'Our locations.csv',
  mail: 'Mail from Mitali - two queries.txt',
};

function tea(): Pack {
  return pack({
    id: 'b-tea', label: 'Tea exporter, Assam and Kolkata (tidy)',
    files: [
      { name: TEA.agr, kind: 'contract', content: `LOGISTICS COORDINATION AGREEMENT
(Made-up document. The parties, prices and dates are invented for testing.)

Agreement number: DCT/LOG/2026/07

This agreement is made between Dihing Crest Tea Exports Private Limited, whose registered office is on A.T. Road, Dibrugarh, Assam ("the Company"), and its freight coordinator ("the Coordinator").

1. Background
The Company has blended and exported tea since 1968. It employs 412 people and had a turnover of INR 96 crore in the last financial year. It ships to Germany, the United Kingdom and the Gulf.

2. Duration
This agreement takes effect on 1 April 2026 and expires on 31 March 2028. It may be renewed only by a paper signed by both parties.

3. Termination
Either party may terminate this agreement by giving the other not less than 90 days' notice in writing.

4. Invoices and payment
The Coordinator shall raise one consolidated invoice each fortnight. The Company shall pay every undisputed invoice within 45 days of the invoice date.

5. Proof of delivery
The Coordinator shall furnish the signed proof of delivery within 48 hours of the goods being handed over.

6. Punctuality
6.1 In each quarter, no fewer than 94% of shipments shall arrive on time.
6.2 A shipment by sea is late when it arrives more than 48 hours after its planned arrival. For a shipment by road the allowance is 6 hours, and for a shipment by air it is 12 hours.

7. Credits for lateness
7.1 The Coordinator shall credit the Company with INR 3,500 for each late shipment.
7.2 A further INR 1,200 is credited for every full day the delay continues.
7.3 The credits on any one shipment shall not exceed INR 15,000.

8. Insurance
The Company maintains a marine open cover of INR 2,00,00,000 with an insurer of its choice. The Coordinator is not required to insure the goods.

9. Governing law
This agreement is governed by the laws of India. The courts at Kolkata have jurisdiction.

Signed for the Company: Director, Operations
Signed for the Coordinator: Partner
` },
      { name: TEA.sch, kind: 'annex', content: `SCHEDULE A to agreement DCT/LOG/2026/07 (made up for testing)

Part 1. Incidents

Level      What it means                                      First reply          Resolved
Critical   A sailing or flight is about to be missed          within 1 hour        within 8 hours
High       A truck has broken down or a document is wrong     4 working hours      within 24 hours

The Coordinator keeps an incident register and brings it to the quarterly review. There were 17 entries in it last year.

Part 2. Care of tea

(a) Tea shall be kept away from spices, soap, rubber and any other cargo that has a smell.
(b) Tea is loaded only into a dry, swept container. The person loading checks for pinholes of light with the doors shut.
(c) Paper sacks shall not be stacked more than six high.
(d) A desiccant strip is to be hung on each side wall before the doors are sealed.
(e) The warehouse at Hide Road, Kolkata, lets in its last truck of the day at 17:30.
` },
      { name: TEA.rate, kind: 'rates', content: `Dihing Crest Tea Exports - road rates (MADE UP),,,
"Amounts in INR per trip, 32 ft closed truck, tolls included",,,
Valid from 1 October 2026 to 30 September 2027,,,
,,,
From,To,Brahmakhund Roadlines,Teestapar Carrying Co
Dibrugarh,Kolkata,98000,101500
Siliguri,Kolkata,34500,33800
Jorhat,Guwahati,21000,22400
Kolkata,Nhava Sheva,112000,109500
` },
      { name: TEA.ship, kind: 'shipments', content: `Shipment no.,Order,From,To,Mode,Planned departure,Planned arrival,Status
DCX-1041,DC-2211,Dibrugarh,Kolkata,Road,2026-12-28,2027-01-01,Truck placed
DCX-1042,DC-2214,Siliguri,Kolkata,Road,2026-12-29,2026-12-30,Truck placed
DCX-1043,DC-2211,Kolkata,Hamburg,Sea,2027-01-06,2027-02-12,Booked
DCX-1044,DC-2217,Kolkata,Jebel Ali,Sea,2027-01-09,2027-01-27,Booked
DCX-1045,DC-2220,Kolkata,London Heathrow,Air,2027-01-12,2027-01-13,Awaiting documents
"Made-up data, for testing only",,,,,,,
` },
      { name: TEA.ord, kind: 'orders', content: `Order book - Dihing Crest (made up),,,,,
Order,Line,Grade,Packages,Gross weight (kg),Buyer's town
DC-2211,1,CTC BP blend,240,12480,Hamburg
DC-2211,2,Orthodox TGFOP,110,4070,Hamburg
DC-2214,1,CTC dust,180,9540,Kolkata
DC-2217,1,CTC BOP,310,16120,Dubai
DC-2220,1,Orthodox samples,12,216,London
` },
      { name: TEA.site, kind: 'sites', content: `Locations (made-up list),,,
Location,Use,Address,Person in charge
Dibrugarh blending works,Blending and packing,"A.T. Road, Dibrugarh 786001",Works manager
Siliguri leaf store,Bought leaf,"Matigara, Siliguri 734010",Storekeeper
Hide Road warehouse,Export stuffing,"Hide Road, Kolkata 700043",Shipping supervisor
` },
      { name: TEA.mail, kind: 'mail', content: `From: Mitali, Shipping, Dihing Crest
To: Coordination desk
Date: 26 December 2026
Subject: Two queries before the year closes

(This mail is made up.)

Hello,

Two things I could not settle myself.

First, payment. The agreement in my folder has 45 days, but our accounts department says it was changed to 60 days in October and they are working to that. I have not seen a signed paper. Can you tell me what you have?

Second, DCX-1044 to Jebel Ali. Our tracker shows 27 January. The shipping line's notice of yesterday puts the arrival at 3 February 2027. I do not know which of the two holds.

The Tea Board visit went well, by the way. They tasted 38 lots in one morning.

Regards,
Mitali
` },
    ],
    client: ['Dihing Crest Tea Exports Private Limited', TEA.agr, 'This agreement is made between Dihing Crest Tea Exports Private Limited'],
    terms: [
      ['ref', 'DCT/LOG/2026/07', TEA.agr, 'Agreement number: DCT/LOG/2026/07'],
      ['startAt', '2026-04-01', TEA.agr, 'This agreement takes effect on 1 April 2026 and expires on 31 March 2028.'],
      ['renewalAt', '2028-03-31', TEA.agr, 'This agreement takes effect on 1 April 2026 and expires on 31 March 2028.'],
      ['noticeDays', 90, TEA.agr, "Either party may terminate this agreement by giving the other not less than 90 days' notice in writing."],
      ['paymentDays', { ask: 'The agreement says 45 days; a mail says accounts work to 60 days since October, with no signed paper seen.' }, TEA.agr, 'The Company shall pay every undisputed invoice within 45 days of the invoice date.'],
      ['podH', 48, TEA.agr, 'The Coordinator shall furnish the signed proof of delivery within 48 hours of the goods being handed over.'],
      ['onTimeTarget', 0.94, TEA.agr, 'In each quarter, no fewer than 94% of shipments shall arrive on time.'],
      ['late.ocean', 48, TEA.agr, 'A shipment by sea is late when it arrives more than 48 hours after its planned arrival.'],
      ['late.road', 6, TEA.agr, 'For a shipment by road the allowance is 6 hours, and for a shipment by air it is 12 hours.'],
      ['late.air', 12, TEA.agr, 'For a shipment by road the allowance is 6 hours, and for a shipment by air it is 12 hours.'],
      ['penalty.perLate', 3500, TEA.agr, 'The Coordinator shall credit the Company with INR 3,500 for each late shipment.'],
      ['penalty.perDay', 1200, TEA.agr, 'A further INR 1,200 is credited for every full day the delay continues.'],
      ['penalty.cap', 15000, TEA.agr, 'The credits on any one shipment shall not exceed INR 15,000.'],
      ['ackH.critical', 1, TEA.sch, 'Critical   A sailing or flight is about to be missed          within 1 hour        within 8 hours'],
      ['resolveH.critical', 8, TEA.sch, 'Critical   A sailing or flight is about to be missed          within 1 hour        within 8 hours'],
      ['ackH.high', { ask: 'Counted in working hours, and the working day is not given.' }, TEA.sch, 'High       A truck has broken down or a document is wrong     4 working hours      within 24 hours'],
      ['resolveH.high', 24, TEA.sch, 'High       A truck has broken down or a document is wrong     4 working hours      within 24 hours'],
    ],
    rates: ([
      ['Dibrugarh', 'Kolkata', 98000, 101500], ['Siliguri', 'Kolkata', 34500, 33800], ['Jorhat', 'Guwahati', 21000, 22400], ['Kolkata', 'Nhava Sheva', 112000, 109500],
    ] as [string, string, number, number][]).flatMap(([f, t, a, b]): Row[] => [
      [`Brahmakhund Roadlines|${f}|${t}|32 ft closed truck|2026-10-01`, a, TEA.rate, String(a)],
      [`Teestapar Carrying Co|${f}|${t}|32 ft closed truck|2026-10-01`, b, TEA.rate, String(b)],
    ]),
    orders: [
      ['DC-2211', 16550, TEA.ord, '12480'],
      ['DC-2214', 9540, TEA.ord, '9540'],
      ['DC-2217', 16120, TEA.ord, '16120'],
      ['DC-2220', 216, TEA.ord, '216'],
    ],
    shipments: [
      ['DCX-1041', '2027-01-01', TEA.ship, '2027-01-01'],
      ['DCX-1042', '2026-12-30', TEA.ship, '2026-12-30'],
      ['DCX-1043', '2027-02-12', TEA.ship, '2027-02-12'],
      ['DCX-1044', { ask: 'The tracker says 27 January 2027, the line\'s notice in the mail says 3 February 2027.' }, TEA.ship, '2027-01-27'],
      ['DCX-1045', '2027-01-13', TEA.ship, '2027-01-13'],
    ],
    sites: ['Dibrugarh blending works', 'Siliguri leaf store', 'Hide Road warehouse'].map((s): Row => [s, s, TEA.site, s]),
    handling: [
      ['away from spices', 'text', TEA.sch, 'Tea shall be kept away from spices, soap, rubber and any other cargo that has a smell.'],
      ['dry, swept container', 'text', TEA.sch, 'Tea is loaded only into a dry, swept container. The person loading checks for pinholes of light with the doors shut.'],
      ['more than six high', 'text', TEA.sch, 'Paper sacks shall not be stacked more than six high.'],
      ['desiccant strip', 'text', TEA.sch, 'A desiccant strip is to be hung on each side wall before the doors are sealed.'],
      ['last truck of the day', '17:30', TEA.sch, 'The warehouse at Hide Road, Kolkata, lets in its last truck of the day at 17:30.'],
    ],
    traps: [
      { phrase: 'since 1968', file: TEA.agr, why: 'The year the business began, not the start of the agreement.' },
      { phrase: 'employs 412 people', file: TEA.agr, why: 'Headcount.' },
      { phrase: 'turnover of INR 96 crore', file: TEA.agr, why: 'Turnover, not a price or a cap.' },
      { phrase: 'marine open cover of INR 2,00,00,000', file: TEA.agr, why: 'Insurance cover, not a cap on penalties.' },
      { phrase: 'There were 17 entries in it last year', file: TEA.sch, why: 'A count of past incidents.' },
      { phrase: 'They tasted 38 lots in one morning', file: TEA.mail, why: 'Chat.' },
    ],
  });
}

/* ------------------------------------------------------------------ 2. LED lighting, Noida. Hard. */

const LED = {
  agr: 'Working terms signed.txt',
  draft: 'Proposed additions v2 DRAFT.txt',
  rate: 'truck rates jyotirang.csv',
  ship: 'Dispatch register Dec-Jan.csv',
  ord: 'Pending orders 24 Dec.csv',
  site: 'Loading and unloading points.csv',
  mail: 'Fwd - from Harpreet dispatch.txt',
};

function led(): Pack {
  return pack({
    id: 'b-led', label: 'LED lighting maker, Noida (hard)',
    files: [
      { name: LED.agr, kind: 'contract', content: `Jyotirang Lighting Industries Private Limited
(our shops and dealers know us as Glowhaat)

HOW WE WORK WITH OUR FREIGHT DESK - questions and answers
Everything in this paper is made up. No such company exists.
Our file no. for this arrangement: JLI-4PL-019

Signed at Noida on 22 August 2026 by both sides.

Q. Who are you?
A. A lighting maker. We put together about 3 lakh fittings a month on 5 lines, and roughly 40 lorries leave us every week.

Q. From when, and till when?
A. The desk takes charge on the first of September 2026. Unless we sign again, the arrangement lapses on 31 August 2027.

Q. Suppose one of us wants to walk away before that?
A. Tell the other in writing. Three months from that letter, we are both free.

Q. How does the desk get its money?
A. Send all bills for a month together, by the 5th of the next. Our treasury releases the money when a bill is sixty days old, counted from the date printed on it.

Q. What counts as doing the job well?
A. Of every hundred consignments, ninety-six should reach the dealer when we said they would.

Q. And what is late?
A. A lorry is late once it is four hours behind its planned time. Air parcels get longer: those are late after a full 24 hours.

Q. What happens to the desk then?
A. We knock Rs 2,000 off for that consignment. Where the goods are for a project site with a crew standing by, it is Rs 5,000 instead.

Q. Something goes badly wrong. How quick is quick?
A. If a dealer or a project has come to a halt we call it critical: somebody picks it up inside 30 minutes, and it is put right within six hours. One step down, "high": an answer in two hours, and a cure before the end of the next working day.

Q. What should the lorry crew know?
A. Panels ride upright, leaning on nothing. Cartons are lifted by hand or on a trolley, so no hooks. If a carton rattles, set it aside and photograph it; do not load it.
` },
      { name: LED.draft, kind: 'annex', content: `DRAFT v2 - for discussion, NOT AGREED, not signed
(made-up text for testing)

To: the freight desk
From: Purchase, Jyotirang Lighting

We would like to add three points to the working terms when we next sit down. Nothing below is in force today.

One. Delivery slips. The dealer's stamped slip would be uploaded within 24 hours of unloading. At present we have nothing written on this.

Two. Long delays. On top of the flat deduction, each extra day would cost Rs 750.

Three. A ceiling. All deductions on one consignment together would stop at Rs 9,000.

Our auditor also reminds us that the group had 11 lakh sq ft under roof at March 2026 and that this figure should go in the introduction.
` },
      { name: LED.rate, kind: 'rates', content: `MADE UP - lorry rates for Jyotirang Lighting,,,,,
"Rs per trip, w.e.f. 15.11.2026 till further notice",,,,,
Loading,Unloading,Nimbora Transport,,Sarvendu Cargo Movers,Peelubagh Express
,,20 ft,32 ft,32 ft,20 ft
Noida,Pune,"58,500","84,000","81,500","56,000"
Noida,Kolkata,"61,000","89,500","92,000",
Baddi,Noida,"19,500",not quoted,"27,000 / 29,500","18,750"
,,,,,
"Halting beyond 8 hours: Rs 1,500 a day, all transporters",,,,,
` },
      { name: LED.ship, kind: 'shipments', content: `DISPATCH REGISTER (made up),,,,,,
Docket,Against order,Loaded at,Going to,Left on,Should reach,Remarks
GD-501,GH-3391,Noida,Pune,26-Dec-26,29-Dec-26,with Nimbora
GD-502,GH-3394,Noida,Kolkata,27-Dec-26,31-Dec-26,part load
GD-503,,Baddi,Noida,,31-Dec-26,"driver units for own use, lorry on 30th"
GD-504,GH-3397,Chakan,Hubballi,,5-Jan-27,ex depot stock
GD-505,,Shenzhen,Noida,,05/02/27,LED chips. Vendor to confirm how it is coming
` },
      { name: LED.ord, kind: 'orders', content: `Pending orders as on 24 Dec (made up),,,,,
Order,Item,Cartons,Kg a carton,Kg in all,For
GH-3391,2x2 panel 40W,240,6.5,"1,560",Pune
GH-3391,Street light 90W,90,11,990,Pune
GH-3394,Highbay 150W,60,14.5,870,Kolkata
GH-3397,Downlight 12W,350,6,2.1 MT,Hubballi
GH-3402,Batten 20W,75,9.2,690,Pune
GH-3402,Flood light 50W,40,12,480,Pune
All,,,,"6,690",
` },
      { name: LED.site, kind: 'sites', content: `Point,What it is,Where,Gate
Noida plant (Sector 63),Main factory,"Sector 63, Noida, UP",Last lorry in by 7.30 pm
Baddi driver unit,Makes the drivers,"Baddi, Himachal Pradesh",Open round the clock
Chakan depot,Stock for the west and south,"Chakan, Pune",No unloading after 16:00
(made-up list),,,
` },
      { name: LED.mail, kind: 'mail', content: `---------- Forwarded message ----------
From: Harpreet (Dispatch)
Date: Sat, 26 Dec 2026
Subject: rates + Hubballi

[made-up mail]

ji namaste,

sending you the rate sheet as it stands. In the Baddi line Sarvendu has two figures against it, I have asked them which one they mean and they have not come back. Will chase on Monday.

For Hubballi: the store is one man and a shutter. Ring him an hour before the lorry gets there or nobody will open.

We did 212 dockets in November, best month since the 2019 move. Diwali stock is all gone.

Harpreet
` },
    ],
    client: ['Jyotirang Lighting Industries Private Limited', LED.agr, 'Jyotirang Lighting Industries Private Limited'],
    terms: [
      ['ref', 'JLI-4PL-019', LED.agr, 'Our file no. for this arrangement: JLI-4PL-019'],
      ['startAt', '2026-09-01', LED.agr, 'The desk takes charge on the first of September 2026.'],
      ['renewalAt', '2027-08-31', LED.agr, 'Unless we sign again, the arrangement lapses on 31 August 2027.'],
      ['noticeDays', { ask: 'Notice is given in months (three), not days.' }, LED.agr, 'Three months from that letter, we are both free.'],
      ['paymentDays', 60, LED.agr, 'Our treasury releases the money when a bill is sixty days old, counted from the date printed on it.'],
      ['onTimeTarget', 0.96, LED.agr, 'Of every hundred consignments, ninety-six should reach the dealer when we said they would.'],
      ['late.road', 4, LED.agr, 'A lorry is late once it is four hours behind its planned time.'],
      ['late.air', 24, LED.agr, 'Air parcels get longer: those are late after a full 24 hours.'],
      ['penalty.perLate', { ask: 'Rs 2,000, but Rs 5,000 where the goods are for a project site with a crew waiting: depends on the consignment.' }, LED.agr, 'We knock Rs 2,000 off for that consignment. Where the goods are for a project site with a crew standing by, it is Rs 5,000 instead.'],
      ['penalty.perDay', { ask: 'Rs 750 a day stands only in a draft that is not agreed.' }, LED.draft, 'On top of the flat deduction, each extra day would cost Rs 750.'],
      ['penalty.cap', { ask: 'Rs 9,000 a consignment stands only in a draft that is not agreed.' }, LED.draft, 'All deductions on one consignment together would stop at Rs 9,000.'],
      ['podH', { ask: '24 hours stands only in a draft that is not agreed.' }, LED.draft, "The dealer's stamped slip would be uploaded within 24 hours of unloading."],
      ['ackH.critical', 0.5, LED.agr, 'If a dealer or a project has come to a halt we call it critical: somebody picks it up inside 30 minutes, and it is put right within six hours.'],
      ['resolveH.critical', 6, LED.agr, 'If a dealer or a project has come to a halt we call it critical: somebody picks it up inside 30 minutes, and it is put right within six hours.'],
      ['ackH.high', 2, LED.agr, 'One step down, "high": an answer in two hours, and a cure before the end of the next working day.'],
      ['resolveH.high', { ask: 'By the end of the next working day: not a number of hours.' }, LED.agr, 'One step down, "high": an answer in two hours, and a cure before the end of the next working day.'],
    ],
    rates: [
      ['Nimbora Transport|Noida|Pune|20 ft|2026-11-15', 58500, LED.rate, '58,500'],
      ['Nimbora Transport|Noida|Pune|32 ft|2026-11-15', 84000, LED.rate, '84,000'],
      ['Sarvendu Cargo Movers|Noida|Pune|32 ft|2026-11-15', 81500, LED.rate, '81,500'],
      ['Peelubagh Express|Noida|Pune|20 ft|2026-11-15', 56000, LED.rate, '56,000'],
      ['Nimbora Transport|Noida|Kolkata|20 ft|2026-11-15', 61000, LED.rate, '61,000'],
      ['Nimbora Transport|Noida|Kolkata|32 ft|2026-11-15', 89500, LED.rate, '89,500'],
      ['Sarvendu Cargo Movers|Noida|Kolkata|32 ft|2026-11-15', 92000, LED.rate, '92,000'],
      ['Nimbora Transport|Baddi|Noida|20 ft|2026-11-15', 19500, LED.rate, '19,500'],
      ['Sarvendu Cargo Movers|Baddi|Noida|32 ft|2026-11-15', { ask: 'Two figures in the one cell, 27,000 and 29,500; the mail says the carrier has not said which.' }, LED.rate, '27,000 / 29,500'],
      ['Peelubagh Express|Baddi|Noida|20 ft|2026-11-15', 18750, LED.rate, '18,750'],
    ],
    orders: [
      ['GH-3391', 2550, LED.ord, '1,560'],
      ['GH-3394', 870, LED.ord, '870'],
      ['GH-3397', 2100, LED.ord, '2.1 MT'],
      ['GH-3402', 1170, LED.ord, '690'],
    ],
    shipments: [
      ['GD-501', '2026-12-29', LED.ship, '29-Dec-26'],
      ['GD-502', '2026-12-31', LED.ship, '31-Dec-26'],
      ['GD-503', '2026-12-31', LED.ship, '31-Dec-26'],
      ['GD-504', '2027-01-05', LED.ship, '5-Jan-27'],
      ['GD-505', { ask: '05/02/27 can be 5 February or 2 May 2027, and nothing else in the row settles it.' }, LED.ship, '05/02/27'],
    ],
    sites: ['Noida plant (Sector 63)', 'Baddi driver unit', 'Chakan depot'].map((s): Row => [s, s, LED.site, s]),
    handling: [
      ['panels ride upright', 'text', LED.agr, 'Panels ride upright, leaning on nothing.'],
      ['no hooks', 'text', LED.agr, 'Cartons are lifted by hand or on a trolley, so no hooks.'],
      ['if a carton rattles', 'text', LED.agr, 'If a carton rattles, set it aside and photograph it; do not load it.'],
      ['last lorry in', '19:30', LED.site, 'Last lorry in by 7.30 pm'],
      ['no unloading after', '16:00', LED.site, 'No unloading after 16:00'],
      ['ring him an hour before', 'text', LED.mail, 'Ring him an hour before the lorry gets there or nobody will open.'],
    ],
    traps: [
      { phrase: 'Signed at Noida on 22 August 2026', file: LED.agr, why: 'The day it was signed, not the day it starts.' },
      { phrase: 'about 3 lakh fittings a month on 5 lines', file: LED.agr, why: 'Output of the factory.' },
      { phrase: 'by the 5th of the next', file: LED.agr, why: 'When bills are sent, not the payment term.' },
      { phrase: '11 lakh sq ft under roof', file: LED.draft, why: 'Floor space.' },
      { phrase: 'Halting beyond 8 hours: Rs 1,500 a day', file: LED.rate, why: 'A waiting charge of the transporters, not a lane price and not the penalty per day.' },
      { phrase: 'not quoted', file: LED.rate, why: 'No price: Nimbora has none for a 32 ft lorry from Baddi to Noida.' },
      { phrase: '6,690', file: LED.ord, why: 'The total of all orders, not an order.' },
      { phrase: 'We did 212 dockets in November', file: LED.mail, why: 'Chat.' },
    ],
  });
}

/* ------------------------------------------------------------------ 3. Machine tools, Czechia. Ordinary. */

const MT = {
  agr: 'Framework VS-2026-114.txt',
  esc: 'Annex B Escalation.txt',
  rate: 'Haulier prices EUR.csv',
  ship: 'Transport plan January.csv',
  ord: 'Machines to ship.csv',
  site: 'Addresses.csv',
  mail: 'RE Gothenburg.txt',
};

function lathe(): Pack {
  return pack({
    id: 'b-lathe', label: 'Machine tool builder, Czechia (ordinary)',
    files: [
      { name: MT.agr, kind: 'contract', content: `FRAMEWORK CONTRACT FOR TRANSPORT COORDINATION
Contract no. VS-2026-114
[This is a made-up contract. The firm and the figures do not exist.]

Customer:  Vrbatín Stroje s.r.o., Kuřim near Brno, Czech Republic (below: "we")
Provider:  the coordination office (below: "you")

Article 1 - What this is about
We build lathes and machining centres. The works was founded in 1951 and has 210 employees; a typical machine weighs 11 t. You plan our transports, choose the haulier together with us and follow each machine until it stands at the customer.

Article 2 - Validity
The contract is valid as of 15 January 2026. Its last day is 14 January 2028.

Article 3 - Ending it
Each side can give notice by registered letter without stating a reason. The notice period is 120 calendar days.

Article 4 - Invoicing
You invoice monthly, on the last working day of the month. We have 30 days to pay, counted from the date we receive the invoice.

Article 5 - Documents
The signed CMR consignment note is to be in our mailbox no later than three days after unloading (72 hours).

Article 6 - Measures

   Deliveries on time, per quarter ............ 92.5 %
   Road: late if behind the agreed slot by .... 3 hours
   Sea: late if behind the planned arrival by . 4 days

Article 7 - Delay
If a delivery is late, we may reduce the freight price by 1.5 % for every day started. The reduction is limited to 10 % of the freight price.

Article 8 - Liability
Liability for damage follows the CMR convention, that is 8.33 SDR for each kilogram of gross weight missing or damaged. Our own transport policy covers up to EUR 400 000 per vehicle.

Kuřim, 9 January 2026
` },
      { name: MT.esc, kind: 'annex', content: `ANNEX B to VS-2026-114 (made up)
What happens when something goes wrong

Class A, critical - the customer's production stands still because of the transport.
You confirm within 1 hour. A solution is in place within 12 hours.

Class B, high - the machine will miss its installation team.
You confirm within 4 hours. The solution takes two working days at most.

Class C, medium - papers are wrong or missing.
You confirm within 8 working hours. Solved within 5 days, weekends included.

Class D, low - everything else.
You confirm within 48 hours. These are dealt with at the next review meeting.

Review meetings are held four times a year in Kuřim. Coffee is on us.

LOADING RULES

* The machine is lifted only at the four marked points. The crane operator gets the lifting plan from our dispatch.
* The spindle head stays locked with the red transport bracket all the way to the customer.
* Bare guideways are wrapped in corrosion film before any sea leg.
* Tarpaulins remain closed while it rains or snows, also when customs would like a look inside.
` },
      { name: MT.rate, kind: 'rates', content: `Vrbatín - haulier prices (made up),,,,,,,
"EUR per vehicle, without VAT",,,,,,,
Haulier,Loading place,Unloading place,Vehicle,Price,Applies from,Applies until,Note
Morvikov Trans,Kuřim,Gothenburg,low loader,3 950,01.01.2026,31.12.2026,ferry included
Adlerquell Spedition,Kuřim,Gothenburg,low loader,4 180,15.10.2026,30.06.2027,ferry included
Morvikov Trans,Kuřim,Turin,13.6 m tilt trailer,1 640,01.07.2026,30.06.2027,
Adlerquell Spedition,Kuřim,Turin,13.6 m tilt trailer,1 595,15.10.2026,30.06.2027,
Morvikov Trans,Kuřim,Hamburg,low loader,2 310,01.07.2026,30.06.2027,to terminal
Adlerquell Spedition,Kuřim,Lyon,13.6 m tilt trailer,1 720,15.10.2026,30.06.2027,
Hjelmbrand Shipping,Hamburg,Norfolk,40' flat rack,5 870,01.11.2026,31.03.2027,port to port
` },
      { name: MT.ship, kind: 'shipments', content: `Transport plan (made up) status 22.12.2026,,,,,,
Transport,Order,From,To,Loading day,Planned unloading,Remark
T-901,Z-26118,Kuřim,Gothenburg,11.01.2027,15.01.2027,haulier still open
T-902,Z-26125,Kuřim,Turin,05.01.2027,07.01.2027,Morvikov
T-903,Z-26121,Kuřim,Hamburg,07.01.2027,08.01.2027,pre-carriage for T-904
T-904,Z-26121,Hamburg,Norfolk,14.01.2027,02.02.2027,flat rack booked
T-905,Z-26130,Kuřim,Lyon,20.01.2027,week 4,customer gives the day later
` },
      { name: MT.ord, kind: 'orders', content: `"Machines ready or nearly ready - made up, December",,,,
Order no.,What,Crates/pieces,Weight of line (t),Goes to
Z-26118,"Lathe SV 40, main body",1,"8,2",Gothenburg
Z-26118,Chip conveyor and cabinet,2,"1,15",Gothenburg
Z-26121,Machining centre MC 90,1,"12,4",Norfolk
Z-26125,Spare parts,4,2 980 kg,Turin
Z-26130,Grinder BR 12,1,"6,75",Lyon
` },
      { name: MT.site, kind: 'sites', content: `Place,Street / town,Country,Role
Main works Kuřim,"Blanenská, Kuřim",CZ,"assembly, dispatch"
Tišnov paint shop,Tišnov,CZ,painting and packing
Service base Turin,Moncalieri near Turin,IT,spare parts
(made-up addresses),,,
` },
      { name: MT.mail, kind: 'mail', content: `From: Radka (dispatch, Vrbatín)
Sent: Tuesday 22 December 2026 14:10
To: coordination office
Subject: RE: Gothenburg

Hello,

(made-up mail, for a test)

I spoke with the people in Gothenburg. Their crane crew goes home at 15:00, so the lorry has to be at the ramp before then or it stands there until morning.

They took their first machine from us in 2014 and this one is number 23, so they know what to do.

For T-901 I would again take the haulier we had in the summer. Please have a look at whether his price still holds in January.

We are closed from 24 December to 3 January.

Best regards
Radka
` },
    ],
    client: ['Vrbatín Stroje s.r.o.', MT.agr, 'Customer:  Vrbatín Stroje s.r.o., Kuřim near Brno'],
    terms: [
      ['ref', 'VS-2026-114', MT.agr, 'Contract no. VS-2026-114'],
      ['startAt', '2026-01-15', MT.agr, 'The contract is valid as of 15 January 2026.'],
      ['renewalAt', '2028-01-14', MT.agr, 'Its last day is 14 January 2028.'],
      ['noticeDays', 120, MT.agr, 'The notice period is 120 calendar days.'],
      ['paymentDays', 30, MT.agr, 'We have 30 days to pay, counted from the date we receive the invoice.'],
      ['podH', 72, MT.agr, 'The signed CMR consignment note is to be in our mailbox no later than three days after unloading (72 hours).'],
      ['onTimeTarget', 0.925, MT.agr, 'Deliveries on time, per quarter ............ 92.5 %'],
      ['late.road', 3, MT.agr, 'Road: late if behind the agreed slot by .... 3 hours'],
      ['late.ocean', 96, MT.agr, 'Sea: late if behind the planned arrival by . 4 days'],
      ['penalty.perDay', { ask: 'A percentage of the freight price (1.5 % a day), not an amount in INR.' }, MT.agr, 'If a delivery is late, we may reduce the freight price by 1.5 % for every day started.'],
      ['penalty.cap', { ask: 'A percentage of the freight price (10 %), not an amount in INR.' }, MT.agr, 'The reduction is limited to 10 % of the freight price.'],
      ['ackH.critical', 1, MT.esc, 'You confirm within 1 hour. A solution is in place within 12 hours.'],
      ['resolveH.critical', 12, MT.esc, 'You confirm within 1 hour. A solution is in place within 12 hours.'],
      ['ackH.high', 4, MT.esc, 'You confirm within 4 hours. The solution takes two working days at most.'],
      ['resolveH.high', { ask: 'Counted in working days.' }, MT.esc, 'You confirm within 4 hours. The solution takes two working days at most.'],
      ['ackH.medium', { ask: 'Counted in working hours.' }, MT.esc, 'You confirm within 8 working hours. Solved within 5 days, weekends included.'],
      ['resolveH.medium', 120, MT.esc, 'You confirm within 8 working hours. Solved within 5 days, weekends included.'],
      ['ackH.low', 48, MT.esc, 'You confirm within 48 hours. These are dealt with at the next review meeting.'],
      ['resolveH.low', { ask: 'At the next review meeting: not a number of hours.' }, MT.esc, 'You confirm within 48 hours. These are dealt with at the next review meeting.'],
    ],
    rates: [
      ['Morvikov Trans|Kuřim|Gothenburg|low loader|2026-01-01', { ask: 'Ran out on 31 December 2026; transport T-901 on this lane loads on 11 January 2027.' }, MT.rate, '3 950'],
      ['Adlerquell Spedition|Kuřim|Gothenburg|low loader|2026-10-15', 4180, MT.rate, '4 180'],
      ['Morvikov Trans|Kuřim|Turin|13.6 m tilt trailer|2026-07-01', 1640, MT.rate, '1 640'],
      ['Adlerquell Spedition|Kuřim|Turin|13.6 m tilt trailer|2026-10-15', 1595, MT.rate, '1 595'],
      ['Morvikov Trans|Kuřim|Hamburg|low loader|2026-07-01', 2310, MT.rate, '2 310'],
      ['Adlerquell Spedition|Kuřim|Lyon|13.6 m tilt trailer|2026-10-15', 1720, MT.rate, '1 720'],
      ["Hjelmbrand Shipping|Hamburg|Norfolk|40' flat rack|2026-11-01", 5870, MT.rate, '5 870'],
    ],
    orders: [
      ['Z-26118', 9350, MT.ord, '8,2'],
      ['Z-26121', 12400, MT.ord, '12,4'],
      ['Z-26125', 2980, MT.ord, '2 980 kg'],
      ['Z-26130', 6750, MT.ord, '6,75'],
    ],
    shipments: [
      ['T-901', '2027-01-15', MT.ship, '15.01.2027'],
      ['T-902', '2027-01-07', MT.ship, '07.01.2027'],
      ['T-903', '2027-01-08', MT.ship, '08.01.2027'],
      ['T-904', '2027-02-02', MT.ship, '02.02.2027'],
      ['T-905', { ask: 'Only a week is given (week 4); the customer names the day later.' }, MT.ship, 'week 4'],
    ],
    sites: ['Main works Kuřim', 'Tišnov paint shop', 'Service base Turin'].map((s): Row => [s, s, MT.site, s]),
    handling: [
      ['four marked points', 'text', MT.esc, 'The machine is lifted only at the four marked points.'],
      ['red transport bracket', 'text', MT.esc, 'The spindle head stays locked with the red transport bracket all the way to the customer.'],
      ['wrapped in corrosion film', 'text', MT.esc, 'Bare guideways are wrapped in corrosion film before any sea leg.'],
      ['tarpaulins remain closed', 'text', MT.esc, 'Tarpaulins remain closed while it rains or snows, also when customs would like a look inside.'],
      ['crane crew goes home', '15:00', MT.mail, 'Their crane crew goes home at 15:00, so the lorry has to be at the ramp before then or it stands there until morning.'],
    ],
    traps: [
      { phrase: 'founded in 1951 and has 210 employees', file: MT.agr, why: 'About the firm, not a term.' },
      { phrase: 'a typical machine weighs 11 t', file: MT.agr, why: 'Not an order weight.' },
      { phrase: '8.33 SDR for each kilogram', file: MT.agr, why: 'Liability for damage, not a penalty for lateness.' },
      { phrase: 'up to EUR 400 000 per vehicle', file: MT.agr, why: 'Insurance cover, not a cap on penalties.' },
      { phrase: 'Kuřim, 9 January 2026', file: MT.agr, why: 'The day it was signed, not the day it starts.' },
      { phrase: 'this one is number 23', file: MT.mail, why: 'Chat.' },
      { phrase: 'closed from 24 December to 3 January', file: MT.mail, why: 'Holiday closing, not a delivery time.' },
    ],
  });
}

/* ------------------------------------------------------------------ 4. Frozen fish, Namibia. Hard. */

const FISH = {
  agr: 'Letter of arrangement.txt',
  care: 'How our fish travels.txt',
  rate: 'reefer trucking prices.csv',
  ship: 'Loads on the board.csv',
  ord: 'Orders to go.csv',
  site: 'Stores and quays.csv',
  mail: 'Mail from finance.txt',
};

function fish(): Pack {
  return pack({
    id: 'b-fish', label: 'Frozen fish packer, Walvis Bay (hard)',
    files: [
      { name: FISH.agr, kind: 'contract', content: `KUISEBMOND COLD CATCH (PTY) LTD
Walvis Bay, Namibia

3 November 2026

(A made-up letter from a made-up company.)

To the freight desk,

This letter is the whole of our arrangement; there is no thicker document behind it. Both of us have signed at the foot. We have filed it as KCC/F/88, so quote that when you write.

You start on Monday 9 November 2026. The arrangement then carries us to the end of October 2027, on the 31st, when the hake quota year is behind us and we can both think again. Should either of us have had enough sooner, sixty days' warning on paper will do.

A word about us. We land around 14 000 tonnes in a good year with three trawlers, and 380 people work the line in season. Most of it goes south to Johannesburg and Cape Town, some to Zambia, some by sea to Spain.

What we expect is simple. Nineteen loads out of twenty should be where you said, when you said. We do allow for the road. Two hours is as far as a truck may slip behind its slot before we write it down as late. Vessels are another matter, and with them we only start complaining after three days.

Each load that is late costs you N$1,800. We will not take more than N$20,000 off you in any month, however bad the month was.

Send us the signed delivery note, with the temperature strip pinned to it. It has to reach us within 36 hours of the doors being opened at the other end.

When fish is warming up, that is critical and nothing else matters. Phone us back in 15 minutes, and have the load in another working reefer within five hours. At the other end of the scale are the small paper snags, which we call low. For those an answer in two working days is fine, as long as the thing is solved within seven days of our telling you.

Our cargo cover is N$6 million and the policy is with our broker.

Yours,
Managing Director
` },
      { name: FISH.care, kind: 'annex', content: `HOW OUR FISH TRAVELS
made up, for the driver and the people on the dock

Fish leaves us at minus 25. It is worth nothing at minus 10.

Before the first pallet
Run the unit until the box shows minus 20. No pallet goes in before that.

Stacking
Leave a hand's width under the roof. Cold air has to come back over the top of the load.

On the road
The reefer unit is never switched off, not at the border and not at lunch. Trans-Kalahari queues have been known to last 9 hours.

At the other end
Break the seal only with the receiver standing next to you.
Windhoek cold store stops receiving at half past one in the afternoon. After that you sleep in the yard.
City Deep will take you up to 22:00 and turns away whatever comes later.
` },
      { name: FISH.rate, kind: 'rates', content: `Reefer trucking prices - KCC (made-up figures),,,,,
All prices in Namibia dollars for the whole trip,,,,,
Route,Truck,Good from,Swakoprand Reefers,Tsondab Cold Haul,Ombuga Haulage
Walvis Bay - Johannesburg,superlink reefer,2026-11-09,"46,500","44,900","47,250"
Walvis Bay - Windhoek,8 t rigid reefer,2026-11-09,"9,800",no quote,"9,250"
Lüderitz - Cape Town,superlink reefer,2026-11-09,"31,400","29,800",no quote
Walvis Bay - Lusaka,superlink reefer,2027-01-04,"58,700","61,200","60,000"
"Standing time at a border post is N$2,600 a day after the first 24 hours, whoever drives",,,,,
` },
      { name: FISH.ship, kind: 'shipments', content: `Load,Order,Out of,Into,Leaves,Due in,With
KC-7701,KO-4471,Walvis Bay,Johannesburg,Mon 28 Dec 2026,Thu 31 Dec 2026,Tsondab
KC-7702,KO-4480,Walvis Bay,Windhoek,Tue 29 Dec 2026,Wed 30 Dec 2026,Ombuga
KC-7703,KO-4476,Lüderitz,Cape Town,Wed 6 Jan 2027,Fri 9 Jan 2027,not fixed
KC-7704,KO-4473,Walvis Bay,Lusaka,Mon 11 Jan 2027,Fri 15 Jan 2027,Swakoprand
KC-7705,KO-4482,Walvis Bay,Vigo,Thu 14 Jan 2027,Thu 4 Feb 2027,by sea
made-up board,,,,,,
` },
      { name: FISH.ord, kind: 'orders', content: `Orders to go (made up). Weights as the buyer wrote them,,,
Order,Fish,Weight,Buyer in
KO-4471,"Hake fillets, skinless",18 500 kg,Johannesburg
KO-4473,"Horse mackerel, whole",9.6 t,Lusaka
KO-4473,Hake heads,3 200 kg,Lusaka
KO-4476,"Snoek, gutted",24 000,Cape Town
KO-4480,Monk tails,5.4 t,Windhoek
` },
      { name: FISH.site, kind: 'sites', content: `Stores and quays (all made up),,,
Name,Town,What happens there,Phone extension
Kuisebmond factory,Walvis Bay,"gutting, freezing, loading",210
Lüderitz landing quay,Lüderitz,boats land here,340
Windhoek cold store,Windhoek,rented space for local buyers,415
City Deep hub,Johannesburg,our agent's cold room,502
` },
      { name: FISH.mail, kind: 'mail', content: `From: Ndapewa, Finance
To: freight desk
Date: Wed 23 December 2026
Subject: your first statement

Made-up mail.

Hi,

Got your statement for November, thank you. The letter is silent on when we pay, I looked twice. In this office we settle suppliers 21 days after the invoice, so I will do the same with you unless somebody stops me.

One more thing while I am here. Petrus had Tsondab on the phone about Lüderitz to Cape Town and they told him 32,100. The price list says 29,800. We have nothing in writing from them, so I cannot say which it is.

I matched 64 delivery notes yesterday and my eyes hurt.

Have a good Christmas,
Ndapewa
` },
    ],
    client: ['Kuisebmond Cold Catch (Pty) Ltd', FISH.agr, 'KUISEBMOND COLD CATCH (PTY) LTD'],
    terms: [
      ['ref', 'KCC/F/88', FISH.agr, 'We have filed it as KCC/F/88, so quote that when you write.'],
      ['startAt', '2026-11-09', FISH.agr, 'You start on Monday 9 November 2026.'],
      ['renewalAt', '2027-10-31', FISH.agr, 'The arrangement then carries us to the end of October 2027, on the 31st'],
      ['noticeDays', 60, FISH.agr, "Should either of us have had enough sooner, sixty days' warning on paper will do."],
      ['paymentDays', { ask: '21 days stands only in a mail from finance; the letter of arrangement says nothing on payment.' }, FISH.mail, 'In this office we settle suppliers 21 days after the invoice'],
      ['podH', 36, FISH.agr, 'It has to reach us within 36 hours of the doors being opened at the other end.'],
      ['onTimeTarget', 0.95, FISH.agr, 'Nineteen loads out of twenty should be where you said, when you said.'],
      ['late.road', 2, FISH.agr, 'Two hours is as far as a truck may slip behind its slot before we write it down as late.'],
      ['late.ocean', 72, FISH.agr, 'Vessels are another matter, and with them we only start complaining after three days.'],
      ['penalty.perLate', { ask: 'In Namibia dollars (N$1,800), not in INR.' }, FISH.agr, 'Each load that is late costs you N$1,800.'],
      ['penalty.cap', { ask: 'In Namibia dollars (N$20,000 a month), not in INR.' }, FISH.agr, 'We will not take more than N$20,000 off you in any month'],
      ['ackH.critical', 0.25, FISH.agr, 'Phone us back in 15 minutes, and have the load in another working reefer within five hours.'],
      ['resolveH.critical', 5, FISH.agr, 'Phone us back in 15 minutes, and have the load in another working reefer within five hours.'],
      ['ackH.low', { ask: 'Counted in working days.' }, FISH.agr, 'For those an answer in two working days is fine, as long as the thing is solved within seven days of our telling you.'],
      ['resolveH.low', 168, FISH.agr, 'For those an answer in two working days is fine, as long as the thing is solved within seven days of our telling you.'],
    ],
    rates: [
      ['Swakoprand Reefers|Walvis Bay|Johannesburg|superlink reefer|2026-11-09', 46500, FISH.rate, '46,500'],
      ['Tsondab Cold Haul|Walvis Bay|Johannesburg|superlink reefer|2026-11-09', 44900, FISH.rate, '44,900'],
      ['Ombuga Haulage|Walvis Bay|Johannesburg|superlink reefer|2026-11-09', 47250, FISH.rate, '47,250'],
      ['Swakoprand Reefers|Walvis Bay|Windhoek|8 t rigid reefer|2026-11-09', 9800, FISH.rate, '9,800'],
      ['Ombuga Haulage|Walvis Bay|Windhoek|8 t rigid reefer|2026-11-09', 9250, FISH.rate, '9,250'],
      ['Swakoprand Reefers|Lüderitz|Cape Town|superlink reefer|2026-11-09', 31400, FISH.rate, '31,400'],
      ['Tsondab Cold Haul|Lüderitz|Cape Town|superlink reefer|2026-11-09', { ask: 'The sheet says 29,800; a mail says the carrier gave 32,100 by phone, nothing in writing.' }, FISH.rate, '29,800'],
      ['Swakoprand Reefers|Walvis Bay|Lusaka|superlink reefer|2027-01-04', 58700, FISH.rate, '58,700'],
      ['Tsondab Cold Haul|Walvis Bay|Lusaka|superlink reefer|2027-01-04', 61200, FISH.rate, '61,200'],
      ['Ombuga Haulage|Walvis Bay|Lusaka|superlink reefer|2027-01-04', 60000, FISH.rate, '60,000'],
    ],
    orders: [
      ['KO-4471', 18500, FISH.ord, '18 500 kg'],
      ['KO-4473', 12800, FISH.ord, '9.6 t'],
      ['KO-4476', { ask: 'No unit is written beside 24 000, and the sheet mixes units.' }, FISH.ord, '24 000'],
      ['KO-4480', 5400, FISH.ord, '5.4 t'],
    ],
    shipments: [
      ['KC-7701', '2026-12-31', FISH.ship, 'Thu 31 Dec 2026'],
      ['KC-7702', '2026-12-30', FISH.ship, 'Wed 30 Dec 2026'],
      ['KC-7703', { ask: 'The day and the date do not agree: 9 January 2027 is a Saturday, Friday is the 8th.' }, FISH.ship, 'Fri 9 Jan 2027'],
      ['KC-7704', '2027-01-15', FISH.ship, 'Fri 15 Jan 2027'],
      ['KC-7705', '2027-02-04', FISH.ship, 'Thu 4 Feb 2027'],
    ],
    sites: ['Kuisebmond factory', 'Lüderitz landing quay', 'Windhoek cold store', 'City Deep hub'].map((s): Row => [s, s, FISH.site, s]),
    handling: [
      ['run the unit until', 'text', FISH.care, 'Run the unit until the box shows minus 20. No pallet goes in before that.'],
      ["hand's width under the roof", 'text', FISH.care, "Leave a hand's width under the roof."],
      ['never switched off', 'text', FISH.care, 'The reefer unit is never switched off, not at the border and not at lunch.'],
      ['break the seal only', 'text', FISH.care, 'Break the seal only with the receiver standing next to you.'],
      ['stops receiving at', '13:30', FISH.care, 'Windhoek cold store stops receiving at half past one in the afternoon.'],
      ['turns away whatever comes later', '22:00', FISH.care, 'City Deep will take you up to 22:00 and turns away whatever comes later.'],
    ],
    traps: [
      { phrase: '3 November 2026', file: FISH.agr, why: 'The date of the letter, not the start.' },
      { phrase: 'around 14 000 tonnes in a good year', file: FISH.agr, why: 'The catch, not an order weight.' },
      { phrase: '380 people work the line in season', file: FISH.agr, why: 'Headcount.' },
      { phrase: 'Our cargo cover is N$6 million', file: FISH.agr, why: 'Insurance cover, not a cap on penalties.' },
      { phrase: 'It is worth nothing at minus 10', file: FISH.care, why: 'A remark, not an instruction.' },
      { phrase: 'queues have been known to last 9 hours', file: FISH.care, why: 'A remark, not a time limit.' },
      { phrase: 'Standing time at a border post is N$2,600 a day', file: FISH.rate, why: 'A waiting charge, not a lane price and not the penalty per day.' },
      { phrase: 'no quote', file: FISH.rate, why: 'No price: Tsondab to Windhoek and Ombuga to Cape Town.' },
      { phrase: 'I matched 64 delivery notes', file: FISH.mail, why: 'Chat.' },
    ],
  });
}

export function blindPacks3(): Pack[] {
  return [tea(), led(), lathe(), fish()];
}
