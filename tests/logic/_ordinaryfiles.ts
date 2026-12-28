// Freight files as different companies keep them (#1628), each with the right answer worked out by hand before the
// audit was run on it. Every company, bill and amount is made up. The layouts and headings follow real ones, named beside
// each file; two published charges are used as facts (the terminal handling and seal rates of a public export tariff).
import type { FindingKind } from '../../src/kernel/prospect';

const t = (text: string) => text.trim().split('\n').map((l) => l.split('|').map((c) => c.trim()));
export interface Ordinary {
  name: string;
  layout: string;
  invoices: string[][];
  rates: string[][];
  /** the person has said the rate file lists every charge agreed */
  listsAll?: 'yes' | 'no' | 'unsure';
  answer: {
    /** rows left out with a reason: a register's own total */
    leftOut?: number;
    /** lines whose route was read from the description */
    routes?: number;
    /** lines read, tax lines included */
    lines: number;
    /** what can be claimed: invoice, kind and amount in the invoice's currency */
    found: [string, FindingKind, number][];
    /** what is only asked about: invoice and amount */
    asked?: [string, number][];
    /** lines not checked: the start of the reason, and how many */
    notChecked?: [string, number][];
    /** no recoverable figure is shown, for this cause */
    withheld?: RegExp;
    /** nothing is read, for this reason */
    refused?: RegExp;
  };
}

export const ORDINARY: Ordinary[] = [
  {
    // 48,500 + 1,500 + 8% fuel 3,880 = 53,880; GST 18% 9,698.40; TDS 2% of 53,880 = 1,077.60.
    // R-02 bills 52,500 where 49,500 is agreed; its fuel 3,960 is 8% of the agreed rate. R-03 is R-01 again with the same number.
    // R-04 has two days' detention at 2,000, which the rate file, that does list other charges, does not have.
    name: 'road register, a column for each charge',
    layout: 'a transport register: LR No, Vehicle No, Basic Freight, Loading, Detention, FSC, CGST, SGST, Bill Amount, TDS',
    invoices: t(`
Bill No|Bill Date|Transporter|LR No|Vehicle No|From|To|Vehicle Type|Basic Freight|Loading|Detention|FSC|CGST|SGST|Bill Amount|TDS|Net Payable
R-01|02/11/2026|Tamarind Roadlines|LR70011|MH12QX4471|Pune|Chennai|32 FT MXL|48500|1500||3880|4849.20|4849.20|63578.40|1077.60|62500.80
R-02|05/11/2026|Copperpod Transport|LR70012|MH14KL0932|Pune|Chennai|32 FT MXL|52500|1500||3960|5216.40|5216.40|68392.80|1159.20|67233.60
R-01|02/11/2026|Tamarind Roadlines|LR70011|MH12QX4471|Pune|Chennai|32 FT MXL|48500|1500||3880|4849.20|4849.20|63578.40|1077.60|62500.80
R-04|11/11/2026|Tamarind Roadlines|LR70019|MH12QX8820|Pune|Nashik|20 FT|18500|1000|2000|1480|2068.20|2068.20|27116.40|459.60|26656.80`),
    rates: t(`
Transporter|From|To|Vehicle|Rate per trip|Loading|Fuel %
Tamarind Roadlines|Pune|Chennai|32 FT MXL|48500|1500|8
Tamarind Roadlines|Pune|Nashik|20 FT|18500|1000|8
Copperpod Transport|Pune|Chennai|32 FT MXL|49500|1500|8`),
    answer: { lines: 21, found: [['R-02', 'rate', 3000], ['R-01', 'duplicate', 48500], ['R-01', 'duplicate', 1500], ['R-01', 'duplicate', 3880], ['R-04', 'nobasis', 2000]] },
  },
  {
    // a correct file: freight as agreed; the rate file never mentions loading, which is not the same as not agreed.
    // 21,000 + 900 = 21,900, GST 5% = 1,095. 34,000 + 1,200 = 35,200, GST 5% = 1,760.
    name: 'one Route column, advance and balance, rates for freight only',
    layout: 'busy.in: Consignor, Vehicle number, Route, Freight, Loading or unloading, GST, Total; Advance Paid and Balance Payable',
    invoices: t(`
Invoice No|Date|Transporter|Consignor|Vehicle number|LR No|Route|Freight|Loading or unloading|GST|Total|Advance Paid|Balance Payable
BT/118|03-11-2026|Banyan Carriers|Ottertail Home Textiles|TN09BC1177|4401|Coimbatore to Bengaluru|21000|900|1095|22995|10000|12995
BT/121|09-11-2026|Banyan Carriers|Ottertail Home Textiles|TN09BC2204|4417|Coimbatore - Hyderabad|34000|1200|1760|36960|15000|21960`),
    rates: t(`
Transporter|Route|Rate
Banyan Carriers|Coimbatore to Bengaluru|21000
Banyan Carriers|Coimbatore to Hyderabad|34000`),
    answer: { lines: 6, found: [], notChecked: [['Your rate file doesn’t mention unloading', 2]] },
  },
  {
    // the same file when the person has said the list is complete: 900 and 1,200 have no basis. 2,100 of 57,100 is 3.7%.
    name: 'rates for freight only, said to be complete',
    layout: 'as above',
    listsAll: 'yes',
    invoices: t(`
Invoice No|Date|Transporter|LR No|Route|Freight|Loading or unloading|GST|Total
BT/118|03-11-2026|Banyan Carriers|4401|Coimbatore to Bengaluru|21000|900|1095|22995
BT/121|09-11-2026|Banyan Carriers|4417|Coimbatore - Hyderabad|34000|1200|1760|36960`),
    rates: t(`
Transporter|Route|Rate
Banyan Carriers|Coimbatore to Bengaluru|21000
Banyan Carriers|Coimbatore to Hyderabad|34000`),
    answer: { lines: 6, found: [['BT/118', 'nobasis', 900], ['BT/121', 'nobasis', 1200]] },
  },
  {
    // SH/77 is one freight amount for three LRs, so it cannot be held to a rate a trip. SH/78 is as agreed.
    // 91,000 + 2,500 = 93,500, IGST 18% = 16,830. 31,000 + 800 = 31,800, IGST 18% = 5,724.
    name: 'several LRs on one bill',
    layout: 'sharvaaquax.com blank bill: LR number(s), From / To, Freight, Taxable value, IGST, GST payable by, Invoice total',
    invoices: t(`
Invoice No|Invoice Date|Transporter|LR number(s)|From / To|Freight|Loading charges|Taxable value|IGST|GST payable by|Invoice total
SH/77|04-Nov-2026|Saltpan Logistics|LR9001, LR9002, LR9003|Vizag / Raipur|91000|2500|93500|16830|Transporter|110330
SH/78|06-Nov-2026|Saltpan Logistics|LR9010|Vizag / Raipur|31000|800|31800|5724|Transporter|37524`),
    rates: t(`
Transporter|From|To|Rate per trip|Loading charges
Saltpan Logistics|Vizag|Raipur|31000|800`),
    answer: { lines: 6, found: [], notChecked: [['One amount covers 3 references', 2]] },
  },
  {
    // reverse charge: no tax on the bill. 2,150 a tonne: 21.4 t = 46,010; 18 t = 38,700, billed 41,400 (2,300 a tonne), 2,700 over.
    name: 'a rate per tonne, reverse charge, no tax',
    layout: 'fleetbooks.in: LR number, date, from, to, vehicle number, weight, freight',
    invoices: t(`
Bill No|Date|Transporter|LR number|From|To|Vehicle number|Weight (MT)|Freight
K/301|05-11-2026|Kestrel Bulk Movers|88120|Bhilai|Nagpur|CG07AS1200|21.4|46010
K/302|07-11-2026|Kestrel Bulk Movers|88131|Bhilai|Nagpur|CG07AS4411|18|41400`),
    rates: t(`
Transporter|From|To|Rate per MT|Reverse charge
Kestrel Bulk Movers|Bhilai|Nagpur|2150|Yes`),
    answer: { lines: 2, found: [['K/302', 'rate', 2700]] },
  },
  {
    // a line for each charge with its tax inside it: the Total column is the line's, not the invoice's, and holds the tax.
    // 40,000 at 18% = 7,200; 1,500 at 18% = 270. Toll of 950 at 18% = 171 is not in the agreement, which lists loading.
    name: 'tax inside each line',
    layout: 'gstinvoices.in: #, Item & Description, HSN, Qty, Rate, IGST, Total',
    invoices: t(`
#|Invoice No|Invoice Date|Vendor|LR No|From|To|Item & Description|HSN|Qty|Rate|IGST|Total
1|GI-55|10-Nov-2026|Larkspur Freight|LX3310|Indore|Mundra|Road freight|996511|1|40000|7200|47200
2|GI-55|10-Nov-2026|Larkspur Freight|LX3310|Indore|Mundra|Loading|996511|1|1500|270|1770
1|GI-58|14-Nov-2026|Larkspur Freight|LX3324|Indore|Mundra|Road freight|996511|1|40000|7200|47200
2|GI-58|14-Nov-2026|Larkspur Freight|LX3324|Indore|Mundra|Toll|996511|1|950|171|1121`),
    rates: t(`
Vendor|From|To|Charge|Rate
Larkspur Freight|Indore|Mundra|Freight|40000
Larkspur Freight|Indore|Mundra|Loading|1500`),
    answer: { lines: 8, found: [['GI-58', 'nobasis', 950]] },
  },
  {
    // the amount already holds the tax: 27,000 + 2 x 2,430 = 31,860. 600 + 2 x 54 = 708. A correct bill.
    name: 'an amount that already holds the tax',
    layout: 'gstbillmaker.com: Item Description, HSN/SAC, Qty, Rate, GST %, CGST, SGST, Amount',
    invoices: t(`
Bill No|Bill Date|Transporter|LR No|From|To|Item Description|HSN/SAC|Qty|Rate|GST %|CGST|SGST|Amount
2611-04|12-11-2026|Mistral Haulage|MH2201|Vapi|Bhiwandi|Transport charges|996511|1|27000|18|2430|2430|31860
2611-04|12-11-2026|Mistral Haulage|MH2201|Vapi|Bhiwandi|Hamali|996511|1|600|18|54|54|708`),
    rates: t(`
Transporter|From|To|Particulars|Rate
Mistral Haulage|Vapi|Bhiwandi|Freight|27000
Mistral Haulage|Vapi|Bhiwandi|Hamali|600`),
    answer: { lines: 6, found: [] },
  },
  {
    // Ocean freight at 5% and local charges at 18% on one invoice. 1,42,000 at 5% = 7,100.
    // Local: 17,800 + 170 + 425 + 4,500 = 22,895 at 18% = 4,121.10. Tax 11,221.10: correct.
    // MB-902 bills the seal at 1,425 where 425 is agreed: local 23,895 at 18% = 4,301.10, tax 11,401.10; 1,000 over.
    // Two containers on MB-903: freight and terminal handling twice, documentation once a bill of lading.
    name: 'sea export, two GST rates on one invoice',
    layout: 'a public export local charges tariff (Nhava Sheva, 20 July 2026): Charge Name, Currency, Tariff per, 20 and 40 ft columns; per container, per seal and per B/L side by side',
    invoices: t(`
Invoice No|Invoice Date|Shipping Line|Container No|POL|POD|Container Type|Ocean Freight|THC|Mandatory User Charge|Seal Fee|Documentation Fee|GST 5%|GST 18%|Total Amount
MB-901|06-Nov-2026|Marrowby Line|MRBU4403861|Nhava Sheva|Rotterdam|40HC|142000|17800|170|425|4500|7100|4121.10|176116.10
MB-902|13-Nov-2026|Marrowby Line|MRBU7129054|Nhava Sheva|Rotterdam|40HC|142000|17800|170|1425|4500|7100|4301.10|177296.10`),
    rates: t(`
Shipping Line|POL|POD|Charge Name|Currency|Tariff per|20' GP|40' GP/HC
Marrowby Line|Nhava Sheva|Rotterdam|Ocean Freight|INR|container|98000|142000
Marrowby Line|Nhava Sheva|Rotterdam|Terminal Handling Charge|INR|container|11150|17800
Marrowby Line|Nhava Sheva|Rotterdam|Mandatory User Charge|INR|container|170|170
Marrowby Line|Nhava Sheva|Rotterdam|Seal Fee|INR|seal|425|425
Marrowby Line|Nhava Sheva|Rotterdam|Documentation|INR|B/L|4500|4500`),
    answer: { lines: 14, found: [['MB-902', 'surcharge', 1000]] },
  },
  {
    // Freight in dollars by lane, local charges in rupees by port, both in one file. THC 11,150 x 2 on one B/L.
    // CL/21: freight 2 x 1,150 = US$2,300 on its own dollar rows; rupee rows THC 22,300 and documentation 4,500 at 18% = 4,824.
    // CL/22: THC billed at 12,650 for one 20 ft box: 1,500 over. 12,650 + 4,500 = 17,150 at 18% = 3,087.
    name: 'sea tariff by port, dollars and rupees in one file',
    layout: 'RCL and similar: a row for each charge, 20\'GP and 40\'GP/HC as two rate columns, INR and USD mixed',
    invoices: t(`
Invoice No|Invoice Date|Carrier|B/L No|POL|POD|Container Type|No of containers|Particulars|Currency|Amount
CL/21|08-Nov-2026|Calloway Shipping|CWY330118|Nhava Sheva|Jebel Ali|20GP|2|Ocean freight|USD|2300
CL/21|08-Nov-2026|Calloway Shipping|CWY330118|Nhava Sheva|Jebel Ali|20GP|2|THC|INR|22300
CL/21|08-Nov-2026|Calloway Shipping|CWY330118|Nhava Sheva|Jebel Ali|20GP|2|Documentation fee|INR|4500
CL/21|08-Nov-2026|Calloway Shipping|CWY330118|Nhava Sheva|Jebel Ali|20GP|2|IGST 18%|INR|4824
CL/22|15-Nov-2026|Calloway Shipping|CWY330127|Nhava Sheva|Jebel Ali|20GP|1|Ocean freight|USD|1150
CL/22|15-Nov-2026|Calloway Shipping|CWY330127|Nhava Sheva|Jebel Ali|20GP|1|THC|INR|12650
CL/22|15-Nov-2026|Calloway Shipping|CWY330127|Nhava Sheva|Jebel Ali|20GP|1|Documentation fee|INR|4500
CL/22|15-Nov-2026|Calloway Shipping|CWY330127|Nhava Sheva|Jebel Ali|20GP|1|IGST 18%|INR|3087`),
    rates: t(`
Carrier|Port|Destination|Charge Name|Currency|Tariff per|20'GP|40'GP/HC
Calloway Shipping|Nhava Sheva|Jebel Ali|Ocean freight|USD|container|1150|1900
Calloway Shipping|Nhava Sheva||THC|INR|container|11150|17800
Calloway Shipping|Nhava Sheva||Documentation|INR|B/L|4500|4500`),
    answer: { lines: 8, found: [['CL/22', 'surcharge', 1500]] },
  },
  {
    // 640 kg x 118 = 75,520; fuel 640 x 14 = 8,960; security 640 x 11 = 7,040; AWB fee 350: 91,870 at 18% = 16,536.60.
    // The second: 210 kg x 118 = 24,780, billed at 131 a kg = 27,510, 2,730 over; 2,940; 2,310; 350: 33,110 at 18% = 5,959.80.
    name: 'air, by the chargeable kg',
    layout: 'an air freight register: AWB No, Chargeable Wt, Air Freight, FSC, SSC, AWB Fee, GST, Invoice Value',
    invoices: t(`
Invoice No|Invoice Date|Airline / Agent|AWB No|Origin|Destination|Chargeable Weight|Air Freight|FSC|SSC|AWB Fee|GST|Invoice Value
AQ-7001|03-Nov-2026|Aquila Air Cargo|176-20044871|Mumbai airport|Frankfurt airport|640|75520|8960|7040|350|16536.60|108406.60
AQ-7014|17-Nov-2026|Aquila Air Cargo|176-20045022|Mumbai airport|Frankfurt airport|210|27510|2940|2310|350|5959.80|39069.80`),
    rates: t(`
Airline|Origin|Destination|Charge|Rate|Per
Aquila Air Cargo|Mumbai airport|Frankfurt airport|Air freight|118|kg
Aquila Air Cargo|Mumbai airport|Frankfurt airport|FSC|14|kg
Aquila Air Cargo|Mumbai airport|Frankfurt airport|SSC|11|kg
Aquila Air Cargo|Mumbai airport|Frankfurt airport|AWB fee|350|AWB`),
    answer: { lines: 10, found: [['AQ-7014', 'rate', 2730]] },
  },
  {
    // a contract by the tonne and km cannot be worked out: every freight line is not checked, with the unit named, and none is accused.
    // The same bill twice still shows.
    name: 'a contract per tonne per km',
    layout: 'a transport tender: rate per metric ton per km, by truck; detention a day after free time',
    invoices: t(`
Bill No|Bill Date|Transporter|LR No|From|To|Weight MT|Distance km|Freight|IGST|Bill Amount
HV-9|04/11/2026|Halyard Heavy Haul|HH551|Trichy|Haridwar|24|2480|208320|37497.60|245817.60
HV-9|04/11/2026|Halyard Heavy Haul|HH551|Trichy|Haridwar|24|2480|208320|37497.60|245817.60
HV-12|18/11/2026|Halyard Heavy Haul|HH560|Trichy|Jhansi|21|1900|139650|25137|164787`),
    rates: t(`
Transporter|From|To|Rate per MT per km
Halyard Heavy Haul|Trichy|Haridwar|3.50
Halyard Heavy Haul|Trichy|Jhansi|3.50`),
    answer: { lines: 6, found: [['HV-9', 'duplicate', 208320]], notChecked: [['The agreement prices this per tonne per km', 2]] },
  },
  {
    // no vehicle on the bills. One rate for Pune to Chennai: 52,500 against 49,500 is a question of 3,000, not a claim.
    // Two rates for Pune to Nashik: the vehicle is asked for.
    name: 'no vehicle on the bill',
    layout: 'a register without a vehicle type',
    invoices: t(`
Bill No|Bill Date|Transporter|LR No|From|To|Particulars|Amount
Q-1|05/11/2026|Copperpod Transport|LR81|Pune|Chennai|Freight|52500
Q-2|06/11/2026|Copperpod Transport|LR82|Pune|Chennai|Freight|49500
Q-3|07/11/2026|Copperpod Transport|LR83|Pune|Nashik|Freight|18500`),
    rates: t(`
Transporter|From|To|Vehicle Type|Rate
Copperpod Transport|Pune|Chennai|32 FT MXL|49500
Copperpod Transport|Pune|Nashik|20 FT|18500
Copperpod Transport|Pune|Nashik|32 FT MXL|24500`),
    answer: { lines: 3, found: [], asked: [['Q-1', 3000]], notChecked: [['The bill doesn’t say which vehicle or container', 1]] },
  },
  {
    // one amount a bill: only bills sent twice can be checked. P-11 is P-10 again under the same LR and amount: asked about.
    name: 'only a bill amount',
    layout: 'an accounts export: bill number, party, LR, amount',
    invoices: t(`
Bill No|Bill Date|Party|LR No|From|To|Bill Amount
P-10|02/11/2026|Pinecrest Roadways|PR1|Surat|Jaipur|38940
P-11|20/11/2026|Pinecrest Roadways|PR1|Surat|Jaipur|38940
P-12|21/11/2026|Pinecrest Roadways|PR2|Surat|Jaipur|38940`),
    rates: t(`
Party|From|To|Rate
Pinecrest Roadways|Surat|Jaipur|33000`),
    answer: { lines: 3, found: [], asked: [['P-11', 38940]], notChecked: [['The file gives one amount for the bill', 3]] },
  },
  {
    // the "Kata" column (the weighbridge) is not one we know. 30,000 + 400 = 30,400 at 5% = 1,520, total 31,920: the columns read
    // come 400 short on every bill, and that column is the difference. Rates are right, so nothing else is wrong.
    name: 'a charge column we do not know',
    layout: 'a register with a local word for the weighbridge',
    invoices: t(`
Bill No|Bill Date|Transporter|LR No|From|To|Freight|Kata|GST|Total
W-1|03/11/2026|Willowbend Cargo|W501|Kanpur|Delhi|30000|400|1520|31920
W-2|08/11/2026|Willowbend Cargo|W502|Kanpur|Delhi|30000|400|1520|31920
W-3|12/11/2026|Willowbend Cargo|W503|Kanpur|Delhi|34000|400|1720|36120`),
    rates: t(`
Transporter|From|To|Rate
Willowbend Cargo|Kanpur|Delhi|30000`),
    answer: { lines: 6, found: [], withheld: /Is “Kata” a charge\?/ },
  },
  {
    // dollar rates in a file with no currency, against rupee bills: 1,150 read as ₹1,150. Nothing may be claimed.
    name: 'dollar rates with no currency',
    layout: 'a rate file that leaves the currency out',
    invoices: t(`
Invoice No|Invoice Date|Carrier|Container No|From|To|Equipment|Particulars|Amount
D-1|03-Nov-2026|Calloway Shipping|CWYU1000017|Nhava Sheva|Jebel Ali|20GP|Ocean freight|97175
D-2|05-Nov-2026|Calloway Shipping|CWYU1000022|Nhava Sheva|Jebel Ali|20GP|Ocean freight|97175
D-3|09-Nov-2026|Calloway Shipping|CWYU1000038|Nhava Sheva|Jebel Ali|20GP|Ocean freight|97175`),
    rates: t(`
Carrier|From|To|Equipment|Rate|Per
Calloway Shipping|Nhava Sheva|Jebel Ali|20GP|1150|container`),
    answer: { lines: 3, found: [], withheld: /times the agreed rate/ },
  },
  {
    // the same mistake the other way round: dollar bills with no currency, against rupee rates. It must not pass as "all fine".
    name: 'dollar bills with no currency',
    layout: 'a bill file that leaves the currency out',
    invoices: t(`
Invoice No|Invoice Date|Carrier|Container No|From|To|Equipment|Particulars|Amount
E-1|03-Nov-2026|Calloway Shipping|CWYU1000017|Nhava Sheva|Jebel Ali|20GP|Ocean freight|1150
E-2|05-Nov-2026|Calloway Shipping|CWYU1000022|Nhava Sheva|Jebel Ali|20GP|Ocean freight|1150`),
    rates: t(`
Carrier|From|To|Equipment|Rate|Per
Calloway Shipping|Nhava Sheva|Jebel Ali|20GP|97000|container`),
    answer: { lines: 2, found: [], withheld: /half the agreed rate or less/ },
  },
  {
    // GST at 12% ended for goods transport agencies on 22 September 2025. T-1 is before it; T-2 is after, so it is asked about.
    // 20,000 at 12% = 2,400. The usual rate nearest below is 5%: 1,000, a difference of 1,400.
    name: 'GST at 12% before and after it ended',
    layout: 'a register that crosses the change of rate',
    invoices: t(`
Bill No|Bill Date|Transporter|LR No|From|To|Freight|GST|Total
T-1|01/08/2025|Tamarind Roadlines|LR1|Pune|Nashik|20000|2400|22400
T-2|03/11/2026|Tamarind Roadlines|LR2|Pune|Nashik|20000|2400|22400`),
    rates: t(`
Transporter|From|To|Rate
Tamarind Roadlines|Pune|Nashik|20000`),
    answer: { lines: 4, found: [], asked: [['T-2', 1400]] },
  },
  // ---- from the accounts side: no shipment, no route, often no charge (#1636) ----
  {
    // BC-401 is in the register twice, on two dates: the whole second bill, 20,000 and its tax. CGST and SGST at 9% each are one 18% tax;
    // K-77 has 5% IGST. There is no route, so neither freight is held to a rate. The voucher number is the company's own.
    name: 'a purchase register from Tally',
    layout: 'Tally purchase register, columnar: Date, Particulars, Voucher Type, Voucher No., Supplier Invoice No., Gross Total, a column for each ledger; title lines above, a Grand Total below',
    invoices: t(`
Ottertail Home Textiles
Purchase Register
1-Nov-26 to 30-Nov-26
Date|Particulars|Voucher Type|Voucher No.|Supplier Invoice No.|Gross Total|Freight Inward|Input CGST|Input SGST|Input IGST
1-Nov-26|Banyan Carriers|Purchase|PV/201|BC-401|23600|20000|1800|1800|
4-Nov-26|Kestrel Freight Movers|Purchase|PV/202|K-77|52500|50000|||2500
9-Nov-26|Banyan Carriers|Purchase|PV/209|BC-401|23600|20000|1800|1800|
|Grand Total||||99700|90000|3600|3600|2500`),
    rates: t(`
Transporter|From|To|Rate
Banyan Carriers|Coimbatore|Bengaluru|19000`),
    answer: { leftOut: 1, lines: 8, found: [['BC-401', 'duplicate', 20000], ['BC-401', 'duplicate', 1800], ['BC-401', 'duplicate', 1800]], notChecked: [['The file has no route', 2]] },
  },
  {
    // 77 names a lane that is in the rates: 12,000 against 11,000. Surat is not in the rates, so 78 and 79 are left alone; they are
    // the same day and total, which two equal trips would be, so they are worth a look with no amount. 80: 14,000 + 2,520 = 16,520, said 17,020.
    name: 'an accounts register with the route in the description',
    layout: 'an accounts export: Vendor, Invoice No, Invoice Date, Description, Basic, CGST 9%, SGST 9%, Invoice Value',
    invoices: t(`
Vendor|Invoice No|Invoice Date|Description|Basic|CGST 9%|SGST 9%|Invoice Value
A1 Movers|77|1-Nov-26|Freight Bhiwandi to Nashik|12000|1080|1080|14160
A1 Movers|78|3-Nov-26|Freight Bhiwandi to Surat|15000|1350|1350|17700
A1 Movers|79|3-Nov-26|Freight Bhiwandi to Surat|15000|1350|1350|17700
A1 Movers|80|5-Nov-26|Freight Bhiwandi to Nashik Road|14000|1260|1260|17020`),
    rates: t(`
Vendor|From|To|Rate
A1 Movers|Bhiwandi|Nashik|11000`),
    answer: { lines: 12, routes: 1, found: [['77', 'rate', 1000], ['80', 'arithmetic', 500]], asked: [['79', 0]], notChecked: [['The file has no route', 3]] },
  },
  {
    // a vendor's items as SAP lists them: what is owed is negative, with the minus behind. LF-901 is there twice, on two dates. The credit
    // memo is a credit, the payment is no bill. One amount a bill with the tax in it, so no price is checked, whatever the text says.
    name: 'a vendor line item list from SAP',
    layout: 'SAP FBL1N: Vendor, Document Number, Document Type, Reference, Document Date, Amount in local currency, Text',
    invoices: t(`
Vendor|Vendor Name|Document Number|Document Type|Reference|Document Date|Posting Date|Amount in local currency|Local Currency|Text
100231|Larkspur Freight|5100000311|RE|LF-901|03.11.2026|05.11.2026|47,200.00-|INR|Freight Indore to Mundra
100231|Larkspur Freight|5100000312|RE|LF-902|10.11.2026|12.11.2026|47,200.00-|INR|Freight Indore to Mundra
100231|Larkspur Freight|5100000330|RE|LF-901|24.11.2026|25.11.2026|47,200.00-|INR|Freight Indore to Mundra
100231|Larkspur Freight|1700000012|KG|LF-CN7|26.11.2026|26.11.2026|5,900.00|INR|Credit short delivery
100231|Larkspur Freight|1500000101|KZ|PAY-88|28.11.2026|28.11.2026|94,400.00|INR|Payment run`),
    rates: t(`
Vendor|From|To|Rate
Larkspur Freight|Indore|Mundra|40000`),
    answer: { lines: 4, found: [['LF-901', 'duplicate', 47200]], notChecked: [['The file gives one amount for the bill', 2]] },
  },
  {
    // no LR, but a route. N-3 is 1,000 over. N-1 and N-2 are the same day and total under two numbers: a look, no amount.
    // N-4 is in the register twice, and every other bill has one row, so the second is a bill sent twice.
    name: 'a register with a route and no shipment reference',
    layout: 'a transport register without an LR column',
    invoices: t(`
Transporter|Bill No|Bill Date|From|To|Freight|GST|Total
Tamarind Roadlines|N-1|02/11/2026|Pune|Nashik|18500|925|19425
Tamarind Roadlines|N-2|02/11/2026|Pune|Nashik|18500|925|19425
Tamarind Roadlines|N-3|04/11/2026|Pune|Nashik|19500|975|20475
Tamarind Roadlines|N-4|06/11/2026|Pune|Nashik|18500|925|19425
Tamarind Roadlines|N-4|06/11/2026|Pune|Nashik|18500|925|19425`),
    rates: t(`
Transporter|From|To|Rate
Tamarind Roadlines|Pune|Nashik|18500`),
    answer: { lines: 10, found: [['N-3', 'rate', 1000], ['N-4', 'duplicate', 18500]], asked: [['N-2', 0]] },
  },
  {
    // two equal trips on one bill, a row each and no reference: ordinary, and never a bill sent twice. Rate right.
    name: 'two equal trips on one bill',
    layout: 'a bill with a row for each trip and no LR',
    invoices: t(`
Transporter|Bill No|Bill Date|From|To|Particulars|Amount
Willowbend Cargo|E-1|03/11/2026|Kanpur|Delhi|Freight|30000
Willowbend Cargo|E-1|03/11/2026|Kanpur|Delhi|Freight|30000
Willowbend Cargo|E-2|05/11/2026|Kanpur|Delhi|Freight|30000
Willowbend Cargo|E-2|05/11/2026|Kanpur|Delhi|Freight|30000`),
    rates: t(`
Transporter|From|To|Rate
Willowbend Cargo|Kanpur|Delhi|30000`),
    answer: { lines: 4, found: [] },
  },
  {
    // no tax anywhere in the file and the amount is the rate with 18% on it, to the rupee: 19,000 + 3,420. Asked, never claimed.
    name: 'an amount that may hold the tax',
    layout: 'an accounts export with one Amount column',
    invoices: t(`
Invoice No|Invoice Date|Carrier|LR No|From|To|Particulars|Amount
G-1|05/11/2026|Pinecrest Roadways|PR8|Surat|Jaipur|Freight|22420
G-2|09/11/2026|Pinecrest Roadways|PR9|Surat|Jaipur|Freight|19000`),
    rates: t(`
Carrier|From|To|Rate
Pinecrest Roadways|Surat|Jaipur|19000`),
    answer: { lines: 2, found: [], asked: [['G-1', 3420]] },
  },
  {
    // no charge and no route, but the tax is there: 28% on 10,000 is 1,000 above the most it can be.
    name: 'a taxable value and its tax, and nothing else',
    layout: 'a GST purchase list: Party, Bill No, Bill Date, Taxable Value, IGST, Invoice Value',
    invoices: t(`
Party|Bill No|Bill Date|Taxable Value|IGST|Invoice Value
Saltpan Logistics|T-1|02/11/2026|10000|1800|11800
Saltpan Logistics|T-2|08/11/2026|10000|2800|12800`),
    rates: t(`
Party|From|To|Rate
Saltpan Logistics|Vizag|Raipur|31000`),
    answer: { lines: 4, found: [['T-2', 'gst', 1000]], notChecked: [['The file gives one amount for the bill', 2]] },
  },
];
