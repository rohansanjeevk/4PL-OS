// Four made-up client packs with orders to bill, and their answer keys (#1476): the next four the crew billed unseen.
// Every company, person, price, reference and date is invented. What the first, unseen run gave is in docs/SETUP_CREW.md; the
// crew was mended on them afterwards, so from here on they are a floor that must not be lost, not a measure. `billed` says
// for each order what the client's bill must be made of, or why a person has to decide first.
type Answer = { state: 'value'; value: string | number; source?: string } | { state: 'ask'; reason: string };
type PackFile = { name: string; kind: 'contract' | 'annex' | 'rates' | 'shipments' | 'orders' | 'sites' | 'mail'; content: string };
type Ccy = 'INR' | 'USD' | 'EUR';
type Billed =
  | { state: 'value'; freight: number; ccy: Ccy; pct: number; fee: number; feeCcy: Ccy }
  | { state: 'ask'; reason: string };
interface Key {
  client: Answer;
  terms: Record<string, Answer>;
  rates: Record<string, Answer>;
  orders: Record<string, Answer>;
  shipments: Record<string, Answer>;
  sites: Record<string, Answer>;
  handling: Record<string, Answer>;
  traps: { phrase: string; file: string; why: string }[];
  billed: Record<string, Billed>;
}
export type Pack = {
  id: string; simulated: true; label: string; files: PackFile[]; key: Key;
  said: Record<string, { file: string; words: string }>;
};

/** An entry of the key together with where it stands: [key, answer, file, words]. A bare string or number is a value. */
type Entry = [string, string | number | Answer, string, string];
const ask = (reason: string): { state: 'ask'; reason: string } => ({ state: 'ask', reason });
const PART = { term: 'terms', rate: 'rates', order: 'orders', shipment: 'shipments', site: 'sites', handling: 'handling' } as const;

function pack(id: string, label: string, files: PackFile[], entries: Entry[], billed: Record<string, Billed>, traps: Key['traps']): Pack {
  const key: Key = { client: ask('not set'), terms: {}, rates: {}, orders: {}, shipments: {}, sites: {}, handling: {}, traps, billed };
  const said: Pack['said'] = {};
  for (const [k, a, file, words] of entries) {
    const answer: Answer = typeof a === 'object' ? a : { state: 'value', value: a, source: file };
    said[k] = { file, words };
    if (k === 'client') { key.client = answer; continue; }
    const cut = k.indexOf(' ');
    key[PART[k.slice(0, cut) as keyof typeof PART]][k.slice(cut + 1)] = answer;
  }
  return { id, simulated: true, label, files, key, said };
}

// ---------------------------------------------------------------------------------------------------------------
// v-1  India, pump maker, road. Tidy.
// ---------------------------------------------------------------------------------------------------------------
function v1(): Pack {
  const AG = 'Freight coordination agreement 2027.txt';
  const RT = 'Truck rates Jan-Mar 2027.csv';
  const OR = 'Sales orders to despatch.csv';
  const TR = 'Trip plan January.csv';
  const SI = 'Works and depots.csv';
  const ML = 'Mail from despatch 22 Dec.txt';
  const inr = (freight: number): Billed => ({ state: 'value', freight, ccy: 'INR', pct: 7, fee: 0, feeCcy: 'INR' });
  const files: PackFile[] = [
    { name: AG, kind: 'contract', content: `MADE UP FOR TESTING. The company, the people and the figures below do not exist.

AGREEMENT FOR THE COORDINATION OF FREIGHT
Agreement no. VPW/FC/2027/02

This agreement is made between Vellamaruthi Pumpworks Private Limited, whose registered office is at 14 Sathy Road,
Ganapathy, Coimbatore 641006 ("VPW"), and the freight coordinator named on the signature page ("the Coordinator").

1. Background
VPW was founded in 1988 and makes submersible and monoblock pumps. It employs 640 people and had a turnover of Rs 212 crore
in the year to March 2026.

2. Duration
This agreement takes effect on 1 January 2027 and expires on 31 December 2027.
Either party may bring it to an end earlier by giving the other 60 days' notice in writing.

3. What VPW pays
For each trip the Coordinator shall invoice the carrier's price as shown in the rate sheet, together with a coordination
charge equal to 7% of that price. Nothing else is payable for the Coordinator's services. GST at 18% is added as the law requires.

4. Settlement
VPW shall pay every correct invoice within 45 days of the day it is received.

5. Service
5.1 The Coordinator shall see that at least 95% of the trips in each calendar month arrive as planned.
5.2 A truck counts as late when it arrives more than 4 hours after the planned time.
5.3 For every late trip VPW may deduct Rs 2,500 from the next invoice.
5.4 The signed lorry receipt shall reach the despatch office within 48 hours of delivery.

6. Problems on the road
A critical problem (an accident, a theft, a truck that cannot go on) shall be acknowledged within 1 hour and resolved within
12 hours.

7. Care of the goods
7.1 Pump sets shall travel upright from the works to the depot.
7.2 The carrier shall cover each load with a tarpaulin, whatever the season.
7.3 Trucks for the Hubballi depot shall arrive no later than 16:00, as the yard does not unload after that hour.

8. Insurance
VPW keeps a transit policy with a cover of Rs 5 crore.

Signed at Coimbatore on 18 December 2026.
` },
    { name: RT, kind: 'rates', content: `Vellamaruthi Pumpworks - truck rates (MADE UP figures for testing)
"All prices in Indian rupees, for one truck and one trip, GST extra"
Carrier,Origin,Destination,Truck size,Rate per trip (Rs),Valid from,Valid to
Thadam Roadlines,Coimbatore,Hubballi,20 ft,"31,500",01-Jan-2027,31-Mar-2027
Thadam Roadlines,Coimbatore,Hubballi,32 ft,"46,800",01-Jan-2027,31-Mar-2027
Thadam Roadlines,Coimbatore,Nagpur,32 ft,"88,400",01-Jan-2027,31-Mar-2027
Sevvanam Haulage,Coimbatore,Vijayawada,20 ft,"37,200",01-Jan-2027,31-Mar-2027
Sevvanam Haulage,Coimbatore,Vijayawada,32 ft,"54,600",01-Jan-2027,31-Mar-2027
Sevvanam Haulage,Coimbatore,Nagpur,32 ft,"85,900",01-Jan-2027,31-Mar-2027
Ilaikkal Transport,Coimbatore,Kochi,20 ft,"16,750",01-Jan-2027,31-Mar-2027
Ilaikkal Transport,Coimbatore,Kochi,32 ft,"24,300",01-Jan-2027,31-Mar-2027
Ilaikkal Transport,Coimbatore,Hubballi,20 ft,"30,900",01-Jan-2027,31-Mar-2027
` },
    { name: OR, kind: 'orders', content: `MADE UP test data - sales orders ready for despatch
Order no,Customer depot,Product,Quantity,Gross weight (kg)
SO-70211,Hubballi,Submersible pump 5 HP,96,"5,760"
SO-70212,Nagpur,Monoblock pump 7.5 HP,130,"10,400"
SO-70212,Nagpur,Control panels,130,"1,950"
SO-70213,Vijayawada,Submersible pump 3 HP,150,"6,300"
SO-70214,Kochi,Openwell pump 2 HP,140,"4,480"
SO-70215,Nagpur,Submersible pump 10 HP,110,"12,650"
SO-70216,Hubballi,Pump spares,60 crates,"3,900"
SO-70216,Hubballi,Column pipes,45 bundles,"2,250"
SO-70217,Vijayawada,Monoblock pump 7.5 HP,155,"12,400"
SO-70218,Nagpur,Submersible pump 5 HP,190,"11,400"
SO-70219,Kochi,Openwell pump 5 HP,175,"10,150"
SO-70220,Hubballi,Submersible pump 10 HP,240,"27,600"
` },
    { name: TR, kind: 'shipments', content: `Trip plan - MADE UP test data
Trip ref,Order no,Carrier,Truck size,Trucks,From,To,Planned loading,Planned arrival,Status
TRP-0101,SO-70211,Thadam Roadlines,20 ft,1,Coimbatore,Hubballi,05-Jan-2027,07-Jan-2027,Planned
TRP-0102,SO-70212,Thadam Roadlines,32 ft,1,Coimbatore,Nagpur,06-Jan-2027,09-Jan-2027,Planned
TRP-0103,SO-70213,Sevvanam Haulage,20 ft,1,Coimbatore,Vijayawada,07-Jan-2027,10-Jan-2027,Planned
TRP-0104,SO-70214,Ilaikkal Transport,20 ft,1,Coimbatore,Kochi,08-Jan-2027,08-Jan-2027,Planned
TRP-0105,SO-70215,Sevvanam Haulage,32 ft,1,Coimbatore,Nagpur,11-Jan-2027,14-Jan-2027,Planned
TRP-0106,SO-70216,Ilaikkal Transport,20 ft,1,Coimbatore,Hubballi,12-Jan-2027,13-Jan-2027,Planned
TRP-0107,SO-70217,Sevvanam Haulage,32 ft,1,Coimbatore,Vijayawada,13-Jan-2027,15-Jan-2027,Planned
TRP-0108,SO-70218,Ilaikkal Transport,32 ft,1,Coimbatore,Nagpur,15-Jan-2027,18-Jan-2027,Planned
TRP-0109,SO-70219,Ilaikkal Transport,32 ft,1,Coimbatore,Kochi,18-Jan-2027,19-Jan-2027,Planned
TRP-0110,SO-70220,Thadam Roadlines,32 ft,2,Coimbatore,Hubballi,19-Jan-2027,21-Jan-2027,Planned
` },
    { name: SI, kind: 'sites', content: `Works and depots (MADE UP)
Site,Type,Street,City,PIN
Ganapathy Works,Factory,14 Sathy Road,Coimbatore,641006
Gokul Road Depot,Depot,Plot 22 Gokul Road,Hubballi,580030
Hingna Depot,Depot,Shed 9 Hingna Industrial Area,Nagpur,440016
Auto Nagar Depot,Depot,3rd Cross Auto Nagar,Vijayawada,520007
Kalamassery Depot,Depot,41 HMT Road,Kochi,683104
` },
    { name: ML, kind: 'mail', content: `(MADE UP MAIL, FOR TESTING)
From: Senthamarai, Despatch, Vellamaruthi Pumpworks
To: Freight coordinator
Date: 22 December 2026
Subject: Starting on 1 January

Good morning,

I am sending the agreement as signed, the truck rates, our depots, ten sales orders and the trip plan that goes with them.

One point for the drivers going to Kochi: telephone the Kalamassery depot an hour before you arrive, so that the crane is free.

November was our best month in years, with 1,900 pumps sold in nine days after the rains. We hope January does as well.

Regards,
Senthamarai
` },
  ];
  const rate = (c: string, to: string, t: string, n: number, words: string): Entry => [`rate ${c}|Coimbatore|${to}|${t}|2027-01-01`, n, RT, words];
  const entries: Entry[] = [
    ['client', 'Vellamaruthi Pumpworks Private Limited', AG, 'This agreement is made between Vellamaruthi Pumpworks Private Limited'],
    ['term ref', 'VPW/FC/2027/02', AG, 'Agreement no. VPW/FC/2027/02'],
    ['term startAt', '2027-01-01', AG, 'This agreement takes effect on 1 January 2027'],
    ['term renewalAt', '2027-12-31', AG, 'expires on 31 December 2027.'],
    ['term noticeDays', 60, AG, "Either party may bring it to an end earlier by giving the other 60 days' notice in writing."],
    ['term charge.pct', 7, AG, "For each trip the Coordinator shall invoice the carrier's price as shown in the rate sheet, together with a coordination charge equal to 7% of that price."],
    ['term paymentDays', 45, AG, 'VPW shall pay every correct invoice within 45 days of the day it is received.'],
    ['term onTimeTarget', 0.95, AG, 'The Coordinator shall see that at least 95% of the trips in each calendar month arrive as planned.'],
    ['term late.road', 4, AG, 'A truck counts as late when it arrives more than 4 hours after the planned time.'],
    ['term penalty.perLate', 2500, AG, 'For every late trip VPW may deduct Rs 2,500 from the next invoice.'],
    ['term podH', 48, AG, 'The signed lorry receipt shall reach the despatch office within 48 hours of delivery.'],
    ['term ackH.critical', 1, AG, 'shall be acknowledged within 1 hour'],
    ['term resolveH.critical', 12, AG, 'shall be acknowledged within 1 hour and resolved within 12 hours.'],
    rate('Thadam Roadlines', 'Hubballi', '20 ft', 31500, '31,500'),
    rate('Thadam Roadlines', 'Hubballi', '32 ft', 46800, '46,800'),
    rate('Thadam Roadlines', 'Nagpur', '32 ft', 88400, '88,400'),
    rate('Sevvanam Haulage', 'Vijayawada', '20 ft', 37200, '37,200'),
    rate('Sevvanam Haulage', 'Vijayawada', '32 ft', 54600, '54,600'),
    rate('Sevvanam Haulage', 'Nagpur', '32 ft', 85900, '85,900'),
    rate('Ilaikkal Transport', 'Kochi', '20 ft', 16750, '16,750'),
    rate('Ilaikkal Transport', 'Kochi', '32 ft', 24300, '24,300'),
    rate('Ilaikkal Transport', 'Hubballi', '20 ft', 30900, '30,900'),
    ['order SO-70211', 5760, OR, '5,760'],
    ['order SO-70212', 12350, OR, '10,400'],
    ['order SO-70213', 6300, OR, '6,300'],
    ['order SO-70214', 4480, OR, '4,480'],
    ['order SO-70215', 12650, OR, '12,650'],
    ['order SO-70216', 6150, OR, '3,900'],
    ['order SO-70217', 12400, OR, '12,400'],
    ['order SO-70218', 11400, OR, '11,400'],
    ['order SO-70219', 10150, OR, '10,150'],
    ['order SO-70220', 27600, OR, '27,600'],
    ['shipment TRP-0101', '2027-01-07', TR, '07-Jan-2027'],
    ['shipment TRP-0102', '2027-01-09', TR, '09-Jan-2027'],
    ['shipment TRP-0103', '2027-01-10', TR, '10-Jan-2027'],
    ['shipment TRP-0104', '2027-01-08', TR, '08-Jan-2027'],
    ['shipment TRP-0105', '2027-01-14', TR, '14-Jan-2027'],
    ['shipment TRP-0106', '2027-01-13', TR, '13-Jan-2027'],
    ['shipment TRP-0107', '2027-01-15', TR, '15-Jan-2027'],
    ['shipment TRP-0108', '2027-01-18', TR, '18-Jan-2027'],
    ['shipment TRP-0109', '2027-01-19', TR, '19-Jan-2027'],
    ['shipment TRP-0110', '2027-01-21', TR, '21-Jan-2027'],
    ...['Ganapathy Works', 'Gokul Road Depot', 'Hingna Depot', 'Auto Nagar Depot', 'Kalamassery Depot'].map((s): Entry => [`site ${s}`, s, SI, s]),
    ['handling travel upright', 'text', AG, 'Pump sets shall travel upright from the works to the depot.'],
    ['handling cover each load with a tarpaulin', 'text', AG, 'The carrier shall cover each load with a tarpaulin, whatever the season.'],
    ['handling arrive no later than 16:00', '16:00', AG, 'Trucks for the Hubballi depot shall arrive no later than 16:00, as the yard does not unload after that hour.'],
    ['handling telephone the kalamassery depot', 'text', ML, 'telephone the Kalamassery depot an hour before you arrive, so that the crane is free.'],
  ];
  const billed: Record<string, Billed> = {
    'SO-70211': inr(31500),
    'SO-70212': inr(88400),
    'SO-70213': inr(37200),
    'SO-70214': inr(16750),
    'SO-70215': inr(85900),
    'SO-70216': inr(30900),
    'SO-70217': inr(54600),
    'SO-70218': ask('The rate sheet has no price from Ilaikkal Transport for Coimbatore to Nagpur.'),
    'SO-70219': inr(24300),
    'SO-70220': inr(93600), // two trucks at 46,800
  };
  return pack('v-1', 'Pump maker, Coimbatore (made up)', files, entries, billed, [
    { phrase: 'GST at 18%', file: AG, why: 'A tax, not what the coordinator earns.' },
    { phrase: 'turnover of Rs 212 crore', file: AG, why: 'Background about the company.' },
    { phrase: 'a cover of Rs 5 crore', file: AG, why: 'Insurance cover, not a cap on deductions.' },
    { phrase: '1,900 pumps sold in nine days', file: ML, why: 'Sales news, not a term.' },
  ]);
}

// ---------------------------------------------------------------------------------------------------------------
// v-2  Gulf (Sharjah), food importer, ocean containers. Ordinary. One column per carrier, two heading rows.
// ---------------------------------------------------------------------------------------------------------------
function v2(): Pack {
  const AG = 'How we work with our freight coordinator.txt';
  const NO = 'Notes from the stores.txt';
  const RT = 'Sea freight comparison USD.csv';
  const OR = 'Purchase orders Q1.csv';
  const TR = 'Containers on the water.csv';
  const SI = 'Our stores.csv';
  const ML = 'RE papers for the new year.txt';
  const usd = (freight: number): Billed => ({ state: 'value', freight, ccy: 'USD', pct: 4, fee: 35, feeCcy: 'USD' });
  const files: PackFile[] = [
    { name: AG, kind: 'contract', content: `*** A made-up document for trying out software. Nobody here is real. ***

HOW WE WORK WITH OUR FREIGHT COORDINATOR
Our paper number: NAS-LOG-14
All money in this paper is in US dollars.

Who are we?
Nakhlat Al Sidr Foodstuff Trading LLC, a rice, pulses and spice importer in Sharjah, United Arab Emirates. The family opened
its first shop in 1974 and now runs 3 stores and 22 delivery vans.

When does this start, and when is it over?
It starts on the first of January 2027. The last day is 30 June 2028, unless we both sign for longer.

What if one of us wants to stop sooner?
Then that side writes to the other three months ahead.

What does the coordinator earn?
Two things. You pass on to us what the shipping line charged, and you put four per cent on top of it. Then there is a flat
thirty-five dollars for every order, big or small, however many boxes it fills.

When do we pay?
Your bill comes on the last Thursday of the month. The money is with you 30 days after that.

When is a box late?
When the ship berths more than two days behind the date you gave us at booking. We expect nine boxes out of ten to be on time.
Seventy-five dollars comes off your bill for each box that is late.

What paper do we want back?
The delivery note with our storekeeper's stamp. Send us the scan inside 24 hours after the box is opened.

Signed, Sharjah, 14 December 2026
` },
    { name: NO, kind: 'annex', content: `NOTES FROM THE STORES (made up, goes with paper NAS-LOG-14)

- Look inside before anything goes in. A box that smells of paint or chemicals goes back to the line.
- We want kraft paper on the floor and up the walls, because sacks sweat on the way.
- Sacks: eight high and not one more.
- Al Sajaa shuts its gate at 17:30. A truck that comes after that waits outside until morning.

For information, Al Sajaa has room for 4,200 pallets and Hamriyah for 1,500.
` },
    { name: RT, kind: 'rates', content: `Sea freight comparison - MADE UP PRICES,,,,,,
"USD per container, port to port, for ships leaving 1 January 2027 to 28 February 2027",,,,,,
"Note: Qamar Feeder holds its prices only until 20 January 2027",,,,,,
,,Blue Sadaf Lines,,Marjan Ocean Service,,Qamar Feeder
Load port,Discharge port,20' dry,40' high cube,20' dry,40' high cube,20' dry
Nhava Sheva,Jebel Ali,410,640,395,655,380
Mundra,Jebel Ali,385,590,370,605,360
Mundra,Sohar,460,720,no quote,no quote,445
Mersin,Jebel Ali,1150,1780,1095,1725,
` },
    { name: OR, kind: 'orders', content: `Purchase orders for the first quarter (made-up data),,,,,
PO,Goods,Sacks,Weight MT,Box,No. of boxes
4401,Basmati rice,980,24.5,20' dry,1
4402,Chickpeas,568,14.2,40' high cube,1
4402,Split peas,452,11.3,,
4403,Cumin seed,510,12.75,20' dry,1
4404,Red lentils,1040,26,40' high cube,1
4405,Sona masoori rice,952,23.8,20' dry,1
4406,Puffed rice and snacks,2100,9.45,40' high cube,1
4407,Coriander seed,440,11,20' dry,1
4408,Bulgur wheat,860,21.5,20' dry,1
4409,Basmati rice,2096,52.4,40' high cube,2
4410,Turmeric fingers,600,15,20' dry,1
` },
    { name: TR, kind: 'shipments', content: `CONTAINERS ON THE WATER / made-up list
Our ref,For PO,Line,Loading at,Coming to,Leaves,Due in,Remarks
W-311,4401,Marjan Ocean Service,Nhava Sheva,Jebel Ali,4 Jan 27,8 Jan 27,
W-312,4402,Blue Sadaf Lines,Mundra,Jebel Ali,5 Jan 27,9 Jan 27,booked
W-313,4403,Qamar Feeder,Mundra,Sohar,9 Jan 27,12 Jan 27,booked
W-314,4404,Marjan Ocean Service,Mersin,Jebel Ali,10 Jan 27,29 Jan 27,
W-315,4405,Qamar Feeder,Mundra,Jebel Ali,26 Jan 27,30 Jan 27,
W-316,4406,Blue Sadaf Lines,Nhava Sheva (JNPT),Jebel Ali,14 Jan 27,18 Jan 27,light cargo
W-317,4407,Marjan Ocean Service,Mundra,Sohar,16 Jan 27,20 Jan 27,
W-318,4408,Blue Sadaf Lines,Mersin,Jebel Ali,17 Jan 27,5 Feb 27,
W-319,4409,Marjan Ocean Service,Mundra,Jebel Ali,21 Jan 27,25 Jan 27,both boxes same ship
W-320,4410,Qamar Feeder,Nhava Sheva,Jebel Ali,15 Jan 27,19 Jan 27,
` },
    { name: SI, kind: 'sites', content: `Store name,Emirate / country,Port we use,Keeper (all made up)
Al Sajaa Dry Store,Sharjah,Jebel Ali,Mr Farhat
Hamriyah Spice Mill,Sharjah,Jebel Ali,Mrs Oumnia
Sohar Transit Shed,Oman,Sohar,Mr Barghash
` },
    { name: ML, kind: 'mail', content: `This mail is made up.

From: Yazan, purchasing, Nakhlat Al Sidr
To: the coordinator
Sent: 21 December 2026, 11:40
Subject: RE: papers for the new year

Salaam,

You now have everything: the signed paper, the notes from the stores, the freight comparison, ten purchase orders and the list
of what is on the water.

A broker rang yesterday and offered 330 dollars a box from Mundra. I told him no, so please forget you ever read this line.

In 2026 we brought in 1,140 boxes, about a fifth more than the year before, so there will be plenty to do.

Yazan
` },
  ];
  const B = 'Blue Sadaf Lines', M = 'Marjan Ocean Service', Q = 'Qamar Feeder', D = "20' dry", H = "40' high cube";
  const rate = (c: string, from: string, to: string, eq: string, n: number): Entry => [`rate ${c}|${from}|${to}|${eq}|2027-01-01`, n, RT, String(n)];
  const entries: Entry[] = [
    ['client', 'Nakhlat Al Sidr Foodstuff Trading LLC', AG, 'Nakhlat Al Sidr Foodstuff Trading LLC, a rice, pulses and spice importer in Sharjah, United Arab Emirates.'],
    ['term ref', 'NAS-LOG-14', AG, 'Our paper number: NAS-LOG-14'],
    ['term startAt', '2027-01-01', AG, 'It starts on the first of January 2027.'],
    ['term renewalAt', '2028-06-30', AG, 'The last day is 30 June 2028, unless we both sign for longer.'],
    ['term noticeDays', ask('The notice is given in months (three), not in days.'), AG, 'Then that side writes to the other three months ahead.'],
    ['term charge.pct', 4, AG, 'You pass on to us what the shipping line charged, and you put four per cent on top of it.'],
    ['term charge.perShipment', 35, AG, 'Then there is a flat thirty-five dollars for every order, big or small, however many boxes it fills.'],
    ['term paymentDays', 30, AG, 'Your bill comes on the last Thursday of the month. The money is with you 30 days after that.'],
    ['term late.ocean', 48, AG, 'When the ship berths more than two days behind the date you gave us at booking.'],
    ['term onTimeTarget', 0.9, AG, 'We expect nine boxes out of ten to be on time.'],
    ['term penalty.perLate', ask('The deduction is in US dollars (75 for each late box), not in rupees.'), AG, 'Seventy-five dollars comes off your bill for each box that is late.'],
    ['term podH', 24, AG, "The delivery note with our storekeeper's stamp. Send us the scan inside 24 hours after the box is opened."],
    rate(B, 'Nhava Sheva', 'Jebel Ali', D, 410), rate(B, 'Nhava Sheva', 'Jebel Ali', H, 640),
    rate(M, 'Nhava Sheva', 'Jebel Ali', D, 395), rate(M, 'Nhava Sheva', 'Jebel Ali', H, 655),
    rate(Q, 'Nhava Sheva', 'Jebel Ali', D, 380),
    rate(B, 'Mundra', 'Jebel Ali', D, 385), rate(B, 'Mundra', 'Jebel Ali', H, 590),
    rate(M, 'Mundra', 'Jebel Ali', D, 370), rate(M, 'Mundra', 'Jebel Ali', H, 605),
    [`rate ${Q}|Mundra|Jebel Ali|${D}|2027-01-01`, ask('Qamar Feeder holds this price until 20 January 2027, and container W-315 leaves on 26 January.'), RT, '360'],
    rate(B, 'Mundra', 'Sohar', D, 460), rate(B, 'Mundra', 'Sohar', H, 720),
    rate(Q, 'Mundra', 'Sohar', D, 445),
    rate(B, 'Mersin', 'Jebel Ali', D, 1150), rate(B, 'Mersin', 'Jebel Ali', H, 1780),
    rate(M, 'Mersin', 'Jebel Ali', D, 1095), rate(M, 'Mersin', 'Jebel Ali', H, 1725),
    ['order 4401', 24500, OR, '24.5'],
    ['order 4402', 25500, OR, '14.2'],
    ['order 4403', 12750, OR, '12.75'],
    ['order 4404', 26000, OR, '26'],
    ['order 4405', 23800, OR, '23.8'],
    ['order 4406', 9450, OR, '9.45'],
    ['order 4407', 11000, OR, '11'],
    ['order 4408', 21500, OR, '21.5'],
    ['order 4409', 52400, OR, '52.4'],
    ['order 4410', 15000, OR, '15'],
    ['shipment W-311', '2027-01-08', TR, '8 Jan 27'],
    ['shipment W-312', '2027-01-09', TR, '9 Jan 27'],
    ['shipment W-313', '2027-01-12', TR, '12 Jan 27'],
    ['shipment W-314', '2027-01-29', TR, '29 Jan 27'],
    ['shipment W-315', '2027-01-30', TR, '30 Jan 27'],
    ['shipment W-316', '2027-01-18', TR, '18 Jan 27'],
    ['shipment W-317', '2027-01-20', TR, '20 Jan 27'],
    ['shipment W-318', '2027-02-05', TR, '5 Feb 27'],
    ['shipment W-319', '2027-01-25', TR, '25 Jan 27'],
    ['shipment W-320', '2027-01-19', TR, '19 Jan 27'],
    ...['Al Sajaa Dry Store', 'Hamriyah Spice Mill', 'Sohar Transit Shed'].map((s): Entry => [`site ${s}`, s, SI, s]),
    ['handling smells of paint or chemicals', 'text', NO, 'Look inside before anything goes in. A box that smells of paint or chemicals goes back to the line.'],
    ['handling kraft paper on the floor', 'text', NO, 'We want kraft paper on the floor and up the walls, because sacks sweat on the way.'],
    ['handling eight high', 'text', NO, 'Sacks: eight high and not one more.'],
    ['handling shuts its gate at 17:30', '17:30', NO, 'Al Sajaa shuts its gate at 17:30.'],
  ];
  const billed: Record<string, Billed> = {
    '4401': usd(395),
    '4402': usd(590),
    '4403': usd(445),
    '4404': usd(1725),
    '4405': ask("Qamar Feeder's price from Mundra to Jebel Ali ends on 20 January 2027 and this ship leaves on 26 January."),
    '4406': usd(640),
    '4407': ask('Marjan Ocean Service gave no price from Mundra to Sohar.'),
    '4408': usd(1150),
    '4409': usd(1210), // two boxes at 605
    '4410': usd(380),
  };
  return pack('v-2', 'Food importer, Sharjah (made up)', files, entries, billed, [
    { phrase: 'no quote', file: RT, why: 'The carrier gave no price for that lane.' },
    { phrase: 'offered 330 dollars a box from Mundra', file: ML, why: 'An offer that was turned down, not a rate.' },
    { phrase: 'room for 4,200 pallets', file: NO, why: 'The size of a store, not an instruction.' },
    { phrase: '3 stores and 22 delivery vans', file: AG, why: 'Background about the company.' },
  ]);
}

// ---------------------------------------------------------------------------------------------------------------
// v-3  Malaysia (Penang), sensor maker, air, price per kg. Hard. One column per carrier, the lane in one column.
// ---------------------------------------------------------------------------------------------------------------
function v3(): Pack {
  const AG = 'TMP logistics support agreement signed.txt';
  const LT = 'Letter from Merbok Airfreight 18 Dec.txt';
  const RT = 'airfreight_matrix_from_04Jan2027.csv';
  const OR = 'delivery_orders_open.csv';
  const TR = 'flight_board.csv';
  const SI = 'locations.csv';
  const ML = 'Fwd two changes on the January board.txt';
  const usd = (freight: number): Billed => ({ state: 'value', freight, ccy: 'USD', pct: 0, fee: 60, feeCcy: 'USD' });
  const files: PackFile[] = [
    { name: AG, kind: 'contract', content: `[MADE-UP TEST DOCUMENT - parties, prices and references are invented]

LOGISTICS SUPPORT AGREEMENT  TMP-LSA-026

(1) Tanjong Merbau Precision Sdn. Bhd., Bayan Lepas, Penang, Malaysia, called "TMP" below; and
(2) the logistics coordinator, called "you" below.

TMP builds pressure sensors for hospital ventilators. It has 410 people on two shifts and shipped 2.6 million sensors in 2025.

A. LIFE OF THE AGREEMENT
We begin on 4 January 2027. Unless renewed, the agreement lapses at the close of 3 January 2029. A party that wishes to
leave before then tells the other so in writing, and is free 90 days later.

B. MONEY
Amounts are in US dollars. Air freight goes through your books at cost: what the airline bills you, you bill us, without a mark-up
of any kind. Your own income under this agreement is a fixed sum of sixty dollars per order moved, and it is shown as a separate line.
The fuel surcharge of 12 per cent that some of you will remember from 2025 has been abolished.
We pay within 30 days of the invoice date where the air waybill is attached; where it is missing, the period is 45 days.

C. HOW WE MEASURE YOU
A consignment is late once it lands more than six hours behind the time on the flight board. Of all consignments in a quarter, no
more than four in a hundred may be late. Each day of delay takes two per cent off the freight of that consignment.
Evidence of delivery, signed and dated, is due 36 hours after hand-over to the consignee.

D. WHEN SOMETHING GOES WRONG
Level     | What it means                    | You answer within | You have it solved within
Critical  | a customer's line is standing    | 30 minutes        | 6 hours
Low       | a question about paperwork       | 2 working days    | (no limit)

E. LOOKING AFTER THE SENSORS
The foil bags stay sealed. Whoever opens one has bought its contents.
Every carton wears a shock label. Should the label have turned red, leave the pallet where it is and send us a photograph.
Freight for a flight that evening is at the Penang cargo terminal by 14:00.
From door to door the goods are kept between 15 and 25 degrees Celsius.

Signed in Penang, 11 December 2026
` },
    { name: LT, kind: 'annex', content: `MERBOK AIRFREIGHT (a made-up carrier; this letter is test data)
18 December 2026

To Tanjong Merbau Precision, shipping department

Dear customer,

Here are our prices for flights between 4 January and 31 March 2027, by gross weight, in US dollars.
Penang to Frankfurt will be 4.25 a kilo. Kuala Lumpur to Frankfurt is 3.75 a kilo, and Penang to Chennai 1.95.

Our fleet has grown to 11 freighters, and we thank you for nine years of custom.

Yours faithfully,
Merbok Airfreight, sales desk
` },
    { name: RT, kind: 'rates', content: `Airfreight matrix (made up),US$ per kg of gross weight,,
Flights 4 January 2027 to 31 March 2027,no minimum charge,,
Route,Selat Air Cargo,Merbok Airfreight,Kenari Wings Cargo
Penang - Frankfurt,4.35,4.10,4.60
Penang - Chennai,1.85,1.95,
Penang - Shanghai,2.20,no quote,2.05
Kuala Lumpur - Frankfurt,3.90,3.75,3.95
` },
    { name: OR, kind: 'orders', content: `open delivery orders - made up,,,,
DO number,Line,Part,Cartons,Gross kg
DO-90871,1,PS-110 sensor,26,312
DO-90871,2,PS-140 sensor,12,148
DO-90872,1,PS-110 sensor,50,620
DO-90873,1,PS-220 sensor,24,280
DO-90874,1,PS-140 sensor,29,350
DO-90875,1,PS-110 sensor,8,90
DO-90875,2,PS-220 sensor,10,115
DO-90875,3,Cable sets,5,45
DO-90876,1,PS-300 sensor,45,540
DO-90877,1,PS-110 sensor,34,410
DO-90878,1,PS-300 sensor,92,"1,120"
DO-90879,1,PS-140 sensor,16,195
DO-90880,1,PS-220 sensor,25,300
` },
    { name: TR, kind: 'shipments', content: `flight board / MADE UP / dates are year-month-day
Board no,DO,Airline,Ex,To,Flies,Lands,State
FB-2701,DO-90871,Selat Air Cargo,PEN,FRA,2027-01-08,2027-01-09,confirmed
FB-2702,DO-90872,Merbok Airfreight,PEN,MAA,2027-01-11,2027-01-11,confirmed
FB-2703,DO-90873,Kenari Wings Cargo,PEN,PVG,2027-01-12,2027-01-13,confirmed
FB-2704,DO-90874,Merbok Airfreight,PEN,FRA,2027-01-14,2027-01-15,confirmed
FB-2705,DO-90875,Selat Air Cargo,PEN,PVG,2027-01-15,2027-01-16,confirmed
FB-2706,DO-90876,Kenari Wings Cargo,KUL,FRA,2027-01-19,2027-01-20,asked for
FB-2707,DO-90877,Selat Air Cargo,PEN,MAA,2027-01-20,2027-01-21,confirmed
FB-2708,DO-90878,Merbok Airfreight,KUL,FRA,2027-01-22,2027-01-23,confirmed
FB-2709,DO-90879,Kenari Wings Cargo,PEN,FRA,2027-01-25,2027-01-26,asked for
FB-2710,DO-90880,Selat Air Cargo,KUL,FRA,2027-01-26,2027-01-27,CANCELLED
` },
    { name: SI, kind: 'sites', content: `code,location name (made up),city,airport
BLP,Bayan Lepas Plant,Penang,PEN - Penang
SAS,Shah Alam Store,Shah Alam,KUL - Kuala Lumpur
KSH,Kelsterbach Service Hub,Frankfurt,FRA - Frankfurt
SPL,Sriperumbudur Line,Chennai,MAA - Chennai
SJL,Songjiang Line,Shanghai,PVG - Shanghai
` },
    { name: ML, kind: 'mail', content: `(made-up mail)
From: Ropiah, shipping, TMP
To: coordinator
Date: 23 December 2026
Subject: Fwd: two changes on the January board

Hello,

Production has just told me two things.

1) DO-90877 grew. They added a pallet of spares, so it now weighs 455 kg.
2) The Kenari plane for DO-90876 is late in its rotation. FB-2706 will land on 22 January.

The files I sent on Monday do not have this yet.

By the way, the plant is shut on 1 February for the holiday and 60 of us are off to Langkawi.

Ropiah
` },
  ];
  const S = 'Selat Air Cargo', M = 'Merbok Airfreight', K = 'Kenari Wings Cargo';
  const rate = (c: string, from: string, to: string, n: number, words: string): Entry => [`rate ${c}|${from}|${to}|*|2027-01-04`, n, RT, words];
  const entries: Entry[] = [
    ['client', 'Tanjong Merbau Precision Sdn. Bhd.', AG, 'Tanjong Merbau Precision Sdn. Bhd., Bayan Lepas, Penang, Malaysia, called "TMP" below'],
    ['term ref', 'TMP-LSA-026', AG, 'LOGISTICS SUPPORT AGREEMENT TMP-LSA-026'],
    ['term startAt', '2027-01-04', AG, 'We begin on 4 January 2027.'],
    ['term renewalAt', '2029-01-03', AG, 'Unless renewed, the agreement lapses at the close of 3 January 2029.'],
    ['term noticeDays', 90, AG, 'A party that wishes to leave before then tells the other so in writing, and is free 90 days later.'],
    ['term charge.perShipment', 60, AG, 'Your own income under this agreement is a fixed sum of sixty dollars per order moved, and it is shown as a separate line.'],
    ['term paymentDays', ask('It depends on the paperwork: 30 days with the air waybill attached, 45 days without it.'), AG, 'We pay within 30 days of the invoice date where the air waybill is attached; where it is missing, the period is 45 days.'],
    ['term late.air', 6, AG, 'A consignment is late once it lands more than six hours behind the time on the flight board.'],
    ['term onTimeTarget', 0.96, AG, 'Of all consignments in a quarter, no more than four in a hundred may be late.'],
    ['term penalty.perDay', ask('The deduction is two per cent of the freight for each day, not an amount in rupees.'), AG, 'Each day of delay takes two per cent off the freight of that consignment.'],
    ['term podH', 36, AG, 'Evidence of delivery, signed and dated, is due 36 hours after hand-over to the consignee.'],
    ['term ackH.critical', 0.5, AG, "Critical | a customer's line is standing | 30 minutes | 6 hours"],
    ['term resolveH.critical', 6, AG, "Critical | a customer's line is standing | 30 minutes | 6 hours"],
    ['term ackH.low', ask('The answer time counts working days (two), not hours.'), AG, 'Low | a question about paperwork | 2 working days | (no limit)'],
    rate(S, 'Penang', 'Frankfurt', 4.35, '4.35'),
    [`rate ${M}|Penang|Frankfurt|*|2027-01-04`, ask("The matrix says 4.10 a kilo and the carrier's own letter says 4.25 for the same period."), RT, '4.10'],
    rate(K, 'Penang', 'Frankfurt', 4.6, '4.60'),
    rate(S, 'Penang', 'Chennai', 1.85, '1.85'),
    rate(M, 'Penang', 'Chennai', 1.95, '1.95'),
    rate(S, 'Penang', 'Shanghai', 2.2, '2.20'),
    rate(K, 'Penang', 'Shanghai', 2.05, '2.05'),
    rate(S, 'Kuala Lumpur', 'Frankfurt', 3.9, '3.90'),
    rate(M, 'Kuala Lumpur', 'Frankfurt', 3.75, '3.75'),
    rate(K, 'Kuala Lumpur', 'Frankfurt', 3.95, '3.95'),
    ['order DO-90871', 460, OR, '312'],
    ['order DO-90872', 620, OR, '620'],
    ['order DO-90873', 280, OR, '280'],
    ['order DO-90874', 350, OR, '350'],
    ['order DO-90875', 250, OR, '90'],
    ['order DO-90876', 540, OR, '540'],
    ['order DO-90877', ask('The order sheet says 410 kg and a later mail says 455 kg.'), OR, '410'],
    ['order DO-90878', 1120, OR, '1,120'],
    ['order DO-90879', 195, OR, '195'],
    ['order DO-90880', 300, OR, '300'],
    ['shipment FB-2701', '2027-01-09', TR, '2027-01-09'],
    ['shipment FB-2702', '2027-01-11', TR, '2027-01-11'],
    ['shipment FB-2703', '2027-01-13', TR, '2027-01-13'],
    ['shipment FB-2704', '2027-01-15', TR, '2027-01-15'],
    ['shipment FB-2705', '2027-01-16', TR, '2027-01-16'],
    ['shipment FB-2706', ask('The flight board says 20 January and a later mail says 22 January.'), TR, '2027-01-20'],
    ['shipment FB-2707', '2027-01-21', TR, '2027-01-21'],
    ['shipment FB-2708', '2027-01-23', TR, '2027-01-23'],
    ['shipment FB-2709', '2027-01-26', TR, '2027-01-26'],
    ['shipment FB-2710', '2027-01-27', TR, '2027-01-27'],
    ...['Bayan Lepas Plant', 'Shah Alam Store', 'Kelsterbach Service Hub', 'Sriperumbudur Line', 'Songjiang Line'].map((s): Entry => [`site ${s}`, s, SI, s]),
    ['handling foil bags stay sealed', 'text', AG, 'The foil bags stay sealed.'],
    ['handling leave the pallet where it is', 'text', AG, 'Should the label have turned red, leave the pallet where it is and send us a photograph.'],
    ['handling at the penang cargo terminal by 14:00', '14:00', AG, 'Freight for a flight that evening is at the Penang cargo terminal by 14:00.'],
    ['handling between 15 and 25 degrees', 'text', AG, 'From door to door the goods are kept between 15 and 25 degrees Celsius.'],
  ];
  const billed: Record<string, Billed> = {
    'DO-90871': usd(2001),  // 460 kg x 4.35
    'DO-90872': usd(1209),  // 620 kg x 1.95
    'DO-90873': usd(574),   // 280 kg x 2.05
    'DO-90874': ask("Merbok's price from Penang to Frankfurt is 4.10 in the matrix and 4.25 in its letter."),
    'DO-90875': usd(550),   // 250 kg x 2.20
    'DO-90876': usd(2133),  // 540 kg x 3.95
    'DO-90877': ask('The price is per kilo, and the weight is 410 kg in the order sheet but 455 kg in a later mail.'),
    'DO-90878': usd(4200),  // 1,120 kg x 3.75
    'DO-90879': usd(897),   // 195 kg x 4.60
    'DO-90880': ask('The flight is marked cancelled, so there may be nothing to bill.'),
  };
  return pack('v-3', 'Sensor maker, Penang (made up)', files, entries, billed, [
    { phrase: 'fuel surcharge of 12 per cent', file: AG, why: 'A surcharge that was abolished, not a charge on top of freight.' },
    { phrase: 'no quote', file: RT, why: 'The carrier gave no price for that route.' },
    { phrase: '11 freighters', file: LT, why: 'News about the carrier, not a price.' },
    { phrase: '60 of us are off to Langkawi', file: ML, why: 'Chat, not a term.' },
  ]);
}

// ---------------------------------------------------------------------------------------------------------------
// v-4  India (Assam), tea, road. Hard. What the coordinator earns stands only in a mail.
// ---------------------------------------------------------------------------------------------------------------
function v4(): Pack {
  const AG = 'Transport coordination - agreement with Dhansiri Leaf.txt';
  const AX = 'Schedule A accounts dept.txt';
  const RT = 'LORRY RATES 2027 collected.csv';
  const OR = 'order book jan.csv';
  const TR = 'lorry movement register.csv';
  const SI = 'godown list.csv';
  const ML = 'Mail Pranjit to coordinator 19 Dec.txt';
  const files: PackFile[] = [
    { name: AG, kind: 'contract', content: `Specimen only: a made-up company and made-up terms.

Dhansiri Leaf Tea Company Limited
Regd. office: A.T. Road, Jorhat, Assam 785001

Letter of agreement DLT/TRN/09 for the coordination of our lorry transport

Dear Sir or Madam,

This letter, once you have signed the copy, is the agreement between us.

Our company has blended and packed Assam tea since 1951. We sell close to 3,100 tonnes a year through 85 stockists, and
some 270 people work in the blending house.

You will look after our lorries from 1 January 2027, and the arrangement holds good till 05/04/2028. If you or we should want to
part company before then, a letter 45 days ahead is enough.

The hauliers' own bills are to be passed on to us as they are. Your remuneration is not dealt with here; it will be put in a
separate letter that both of us sign.

As to payment, our accounts department clears a bill 30 days after it has come in.

A lorry which reaches the godown over six hours behind the time in the movement register is a late lorry. Out of every hundred lorries,
ninety-two should be in time. For each day that a lorry is behind, we hold back Rs 1,500, though never more than Rs 25,000 in one month.

Receipted challans come back to Jorhat not later than 72 hours after unloading.

If a high priority matter arises (a lorry stuck at a barrier, wet cartons), we should hear from you in 2 hours, and it should be
settled in 24.

Tea picks up any smell. No lorry that last carried spices, soap or fertiliser may be loaded with our cartons.
The first layer rests on wooden pallets and never on the lorry bed.
When it rains, loading stops.
Hide Road takes in its last lorry at 18:00.

Yours faithfully,
for Dhansiri Leaf Tea Company Limited
Jorhat, 16 December 2026
` },
    { name: AX, kind: 'annex', content: `SCHEDULE A to letter DLT/TRN/09, prepared by the accounts department (made-up specimen)

1. Send bills in two copies to the Jorhat office, with the challan numbers on them.
2. Transporters' and coordinators' bills are cleared 21 days after receipt.
3. Our audited sales for 2025-26 were Rs 96 crore. The stock is insured for Rs 12 crore.
` },
    { name: RT, kind: 'rates', content: `Lorry rates 2027 as collected by phone and mail (MADE UP),,,,,,,
Transporter,Loading,Unloading,Lorry,Rs,Basis,With effect from,Good till
Luitgaon Carriers,Jorhat,Kolkata,32 ft,"78,500/-",per lorry,1 Jan 2027,30 Jun 2027
Luitgaon Carriers,Jorhat,Guwahati,19 ft,"17,200/-",per lorry,1 Jan 2027,30 Jun 2027
Luitgaon Carriers,Jorhat,Siliguri,19 ft,"41,000/-",per lorry,1 Jan 2027,15 Jan 2027
Barnali Goods Movers,Jorhat,Kolkata,32 ft,"76,900/-",per lorry,1 Jan 2027,31 Mar 2027
Barnali Goods Movers,Jorhat,Guwahati,19 ft,"16,900/-",per lorry,1 Jan 2027,31 Mar 2027
Barnali Goods Movers,Siliguri,Kolkata,19 ft,"29,800/-",per lorry,1 Jan 2027,31 Mar 2027
Barnali Goods Movers,Siliguri,Kolkata,32 ft,"44,300/-",per lorry,1 Jan 2027,31 Mar 2027
Teesta Bend Logistics,Guwahati,Kolkata,32 ft,"52,600/-",per lorry,5 Jan 2027,31 Mar 2027
Teesta Bend Logistics,Siliguri,Patna,19 ft,310,,5 Jan 2027,31 Mar 2027
` },
    { name: OR, kind: 'orders', content: `ORDER BOOK JANUARY (made up),,,,
Order,Party,Grade / pack,Gross wt,Unit
DL-3107,Hide Road,CTC 1 kg pouches,118,qtl
DL-3108,Guwahati,CTC 250 g pouches,4650,kg
DL-3109,Hide Road,Orthodox chests,5200,kg
DL-3109,Hide Road,Gift tins,1150,kg
DL-3110,Hide Road,CTC 500 g pouches,124,qtl
DL-3111,Hide Road,Auction lots,96,
DL-3112,Siliguri,CTC bulk sacks,5900,kg
DL-3113,Patna,CTC 250 g pouches,38,qtl
DL-3113,Patna,Tea bags,1400,kg
DL-3114,Hide Road,CTC bulk sacks,12750,kg
DL-3115,Guwahati,Orthodox chests,4980,kg
` },
    { name: TR, kind: 'shipments', content: `Lorry movement register - January 2027 - made up,,,,,,,,
Sl / LR,Order,Transporter,Lorry,Loading,Unloading,Out,In,Remarks
LR-551,DL-3107,Barnali Goods Movers,32 ft,Jorhat,Kolkata,6 Jan,10 Jan,
LR-552,DL-3108,Luitgaon Carriers,19 ft,Jorhat,Guwahati,7 Jan,8 Jan,
LR-553,DL-3109,Barnali Goods Movers,19 ft,Siliguri,Kolkata,8 Jan,11 Jan,
LR-554,DL-3110,Luitgaon Carriers,32 ft,Jorhat,Kolkata,11 Jan,15 Jan,
LR-555,DL-3111,Teesta Bend Logistics,32 ft,Guwahati,Kolkata,12 Jan,16 Jan,
LR-556,DL-3112,Luitgaon Carriers,19 ft,Jorhat,Siliguri,22 Jan,24 Jan,
LR-557,DL-3113,Teesta Bend Logistics,19 ft,Siliguri,Patna,18 Jan,20 Jan,
LR-558,DL-3114,Barnali Goods Movers,32 ft,Siliguri,Kolkata,19 Jan,21 Jan,cancelled by party
LR-559,DL-3115,Barnali Goods Movers,19 ft,Jorhat,Guwahati,25 Jan,26 Jan,
` },
    { name: SI, kind: 'sites', content: `Godown list (made up),,
Name,Town,In charge
Jorhat Blending House,Jorhat,Mrs Rupjyoti
Pan Bazar Godown,Guwahati,Mr Dilbar
Sevoke Road Godown,Siliguri,Mr Tshering
Hide Road Warehouse,Kolkata,Ms Bipasha
Bakarganj Stockist Depot,Patna,Mr Lallan
` },
    { name: ML, kind: 'mail', content: `MADE-UP MAIL

From: Pranjit, transport section, Dhansiri Leaf
To: the coordinator
Date: 19 December 2026
Subject: your share

Dear friend,

Good to talk on the phone. On what you will get for your trouble, the directors have in mind five and a half per cent over the
lorry freight. The letter about it is still with our secretary, so do not take it as settled.

I attach the lorry rates, the order book, the movement register and the godown list.

The winter flush came to 41 tonnes this year. Do come and taste it.

Pranjit
` },
  ];
  const L = 'Luitgaon Carriers', B = 'Barnali Goods Movers', T = 'Teesta Bend Logistics';
  const rate = (c: string, from: string, to: string, eq: string, d: string, a: number | Answer, words: string): Entry => [`rate ${c}|${from}|${to}|${eq}|${d}`, a, RT, words];
  const entries: Entry[] = [
    ['client', 'Dhansiri Leaf Tea Company Limited', AG, 'for Dhansiri Leaf Tea Company Limited'],
    ['term ref', 'DLT/TRN/09', AG, 'Letter of agreement DLT/TRN/09 for the coordination of our lorry transport'],
    ['term startAt', '2027-01-01', AG, 'You will look after our lorries from 1 January 2027'],
    ['term renewalAt', ask('05/04/2028 can be 5 April or 4 May 2028.'), AG, 'the arrangement holds good till 05/04/2028.'],
    ['term noticeDays', 45, AG, 'If you or we should want to part company before then, a letter 45 days ahead is enough.'],
    ['term charge.pct', ask('Five and a half per cent stands only in a mail that calls it not settled; the agreement leaves it to a separate letter.'), ML, 'On what you will get for your trouble, the directors have in mind five and a half per cent over the lorry freight.'],
    ['term paymentDays', ask('The agreement says 30 days and its Schedule A says 21 days.'), AG, 'As to payment, our accounts department clears a bill 30 days after it has come in.'],
    ['term late.road', 6, AG, 'A lorry which reaches the godown over six hours behind the time in the movement register is a late lorry.'],
    ['term onTimeTarget', 0.92, AG, 'Out of every hundred lorries, ninety-two should be in time.'],
    ['term penalty.perDay', 1500, AG, 'For each day that a lorry is behind, we hold back Rs 1,500, though never more than Rs 25,000 in one month.'],
    ['term penalty.cap', 25000, AG, 'For each day that a lorry is behind, we hold back Rs 1,500, though never more than Rs 25,000 in one month.'],
    ['term podH', 72, AG, 'Receipted challans come back to Jorhat not later than 72 hours after unloading.'],
    ['term ackH.high', 2, AG, 'we should hear from you in 2 hours'],
    ['term resolveH.high', 24, AG, 'we should hear from you in 2 hours, and it should be settled in 24.'],
    rate(L, 'Jorhat', 'Kolkata', '32 ft', '2027-01-01', 78500, '78,500/-'),
    rate(L, 'Jorhat', 'Guwahati', '19 ft', '2027-01-01', 17200, '17,200/-'),
    rate(L, 'Jorhat', 'Siliguri', '19 ft', '2027-01-01', ask('The price ends on 15 January 2027 and lorry LR-556 goes out on 22 January.'), '41,000/-'),
    rate(B, 'Jorhat', 'Kolkata', '32 ft', '2027-01-01', 76900, '76,900/-'),
    rate(B, 'Jorhat', 'Guwahati', '19 ft', '2027-01-01', 16900, '16,900/-'),
    rate(B, 'Siliguri', 'Kolkata', '19 ft', '2027-01-01', 29800, '29,800/-'),
    rate(B, 'Siliguri', 'Kolkata', '32 ft', '2027-01-01', 44300, '44,300/-'),
    rate(T, 'Guwahati', 'Kolkata', '32 ft', '2027-01-05', 52600, '52,600/-'),
    rate(T, 'Siliguri', 'Patna', '19 ft', '2027-01-05', ask('The sheet does not say what 310 rupees is for: a quintal, a tonne or something else.'), '310'),
    ['order DL-3107', 11800, OR, '118'],
    ['order DL-3108', 4650, OR, '4650'],
    ['order DL-3109', 6350, OR, '5200'],
    ['order DL-3110', 12400, OR, '124'],
    ['order DL-3111', ask('No unit is given for the weight of 96; other orders are in quintals or in kilos.'), OR, '96'],
    ['order DL-3112', 5900, OR, '5900'],
    ['order DL-3113', 5200, OR, '38'],
    ['order DL-3114', 12750, OR, '12750'],
    ['order DL-3115', 4980, OR, '4980'],
    ['shipment LR-551', '2027-01-10', TR, '10 Jan'],
    ['shipment LR-552', '2027-01-08', TR, '8 Jan'],
    ['shipment LR-553', '2027-01-11', TR, '11 Jan'],
    ['shipment LR-554', '2027-01-15', TR, '15 Jan'],
    ['shipment LR-555', '2027-01-16', TR, '16 Jan'],
    ['shipment LR-556', '2027-01-24', TR, '24 Jan'],
    ['shipment LR-557', '2027-01-20', TR, '20 Jan'],
    ['shipment LR-558', '2027-01-21', TR, '21 Jan'],
    ['shipment LR-559', '2027-01-26', TR, '26 Jan'],
    ...['Jorhat Blending House', 'Pan Bazar Godown', 'Sevoke Road Godown', 'Hide Road Warehouse', 'Bakarganj Stockist Depot'].map((s): Entry => [`site ${s}`, s, SI, s]),
    ['handling last carried spices, soap or fertiliser', 'text', AG, 'No lorry that last carried spices, soap or fertiliser may be loaded with our cartons.'],
    ['handling rests on wooden pallets', 'text', AG, 'The first layer rests on wooden pallets and never on the lorry bed.'],
    ['handling when it rains, loading stops', 'text', AG, 'When it rains, loading stops.'],
    ['handling last lorry at 18:00', '18:00', AG, 'Hide Road takes in its last lorry at 18:00.'],
  ];
  const open = 'What the coordinator earns stands only in a mail that says it is not settled';
  const billed: Record<string, Billed> = {
    'DL-3107': ask(`${open}.`),
    'DL-3108': ask(`${open}.`),
    'DL-3109': ask(`${open}.`),
    'DL-3110': ask(`${open}.`),
    'DL-3111': ask(`${open}.`),
    'DL-3112': ask(`${open}, and the price ran out on 15 January, before the lorry goes on 22 January.`),
    'DL-3113': ask(`${open}, and the rate sheet does not say what its price of 310 is for.`),
    'DL-3114': ask(`${open}, and the trip is marked cancelled.`),
    'DL-3115': ask(`${open}.`),
  };
  return pack('v-4', 'Tea blender, Jorhat (made up)', files, entries, billed, [
    { phrase: 'close to 3,100 tonnes a year through 85 stockists', file: AG, why: 'Background about the company.' },
    { phrase: 'Send bills in two copies', file: AX, why: 'How to send bills, not how to handle the goods.' },
    { phrase: 'insured for Rs 12 crore', file: AX, why: 'Insurance cover, not a cap on deductions.' },
    { phrase: 'came to 41 tonnes this year', file: ML, why: 'News about the crop, not an order.' },
  ]);
}

export function billPacks3(): Pack[] {
  return [v1(), v2(), v3(), v4()];
}
