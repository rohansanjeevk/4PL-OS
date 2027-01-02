// The Academy's glossary (#542): logistics terms in plain words. Lesson text links a term by writing it in double
// square brackets, `[[ETA]]`, or with other words shown, `[[the estimate|ETA]]`. `splitTerms` turns such text into
// plain parts and term parts for a screen to draw; `glossaryErrors` (and the lesson checks in academy.ts) refuse a
// link to a term that is not here.
import { OPS_TERMS } from './lessons/opsterms';
import { NEW_TERMS } from './lessons/newterms';
import { PROCESS_TERMS } from './lessons/processterms';

export interface Term {
  term: string;
  /** other ways people say it, matched when a lesson links one of them */
  aka?: string[];
  plain: string;
}

const ALL: Term[] = [
  { term: '3PL', aka: ['third-party logistics'], plain: 'A company that moves or stores goods for others with its own trucks, warehouses or staff.' },
  { term: '4PL', aka: ['fourth-party logistics'], plain: 'A company that runs the whole supply chain for a client and manages the carriers and 3PLs who do the moving. This app is built for a 4PL.' },
  { term: 'Acknowledge', plain: 'Saying "I have seen this and I am on it". It stops the first clock on an exception and tells the team who has it.' },
  { term: 'Abatement cost curve', plain: 'The ways to cut emissions lined up cheapest first: each lever\u2019s tonnes saved a year against what a tonne costs, so the cheap tonnes are taken before the dear ones.' },
  { term: 'AWB', aka: ['air waybill', 'MAWB', 'HAWB'], plain: 'The air waybill: the document and number that identify a shipment flying with an airline.' },
  { term: 'Backhaul', aka: ['return load'], plain: 'A load for a truck on its way back after a delivery, so it does not return empty. A suggested match is not a booking: the carrier must confirm the truck is free and fits.' },
  { term: 'Bill of lading', aka: ['BL', 'MBL', 'HBL'], plain: 'The document a shipping line issues for goods on a ship. It is a receipt, the contract of carriage and, often, proof of who owns the goods.' },
  { term: 'Carrier', plain: 'The company that actually moves the goods: a trucking company, an airline or a shipping line.' },
  { term: 'Claim', aka: ['claims'], plain: 'Asking a carrier to pay for goods it damaged, lost or delivered very late. The carrier must be told within a set time, and the claim made before the time bar.' },
  { term: 'Client portal', aka: ['portal'], plain: 'The client’s own pages: their shipments, documents and quotes, with prices only and never the team’s costs.' },
  { term: 'CO2e', plain: 'Carbon dioxide equivalent: the greenhouse gas a journey releases, worked out from weight, distance and the type of transport. Always an estimate.' },
  { term: 'Connection watch', aka: ['missed connection'], plain: 'Hand-overs between two legs of a shipment still to come, tightest first, so a connection that will be missed is seen before it happens. Under 12 hours is called tight, an assumption and not a carrier’s minimum connect time. Advice only: nothing is rebooked by itself.' },
  { term: 'Consignee', plain: 'Whoever receives the goods at the end of the journey.' },
  { term: 'Credit exposure', aka: ['credit limit'], plain: 'What a client owes and is about to owe, set against a credit limit an admin set. No limit on record means not checked, never a guessed limit. Internal only: it is never shown to the client.' },
  { term: 'Customs clearance', aka: ['customs'], plain: 'Getting permission from the government to bring goods into, or send them out of, a country, after checking papers and paying any duty.' },
  { term: 'Cut-off watch', aka: ['cut-off', 'VGM cut-off', 'gate cut-off'], plain: 'Ocean and air legs leaving soon, against the document, VGM and gate cut-offs a person recorded for them, soonest first. A cut-off is never assumed: a leg with none recorded is not checked, not safe. Advice only: nothing is filed by itself.' },
  { term: 'Delay notice', plain: 'A message telling a client that a delivery will be late and when it is now expected. A person approves every one before it goes.' },
  { term: 'Demurrage', plain: 'A daily charge from the shipping line when a full container stays at the port beyond its free days.' },
  { term: 'Detention', plain: 'A daily charge when a container is kept outside the port, at a warehouse or factory, beyond its free days.' },
  { term: 'Drift', plain: 'How far the expected delivery has moved from the plan, in hours. Positive means later than planned.' },
  { term: 'E-way bill', plain: 'An Indian electronic permit needed to move goods worth more than a set amount by road. It has a validity that depends on the distance.' },
  { term: 'ETA', aka: ['estimated time of arrival'], plain: 'Estimated time of arrival: when the goods are now expected, which can differ from the plan.' },
  { term: 'Exception', plain: 'Something about a shipment that needs a person: it is running late, a step is overdue, a truck has gone quiet. Rules raise them; people acknowledge and resolve them.' },
  { term: 'Exception brief', plain: 'What the Tower lead hands to a person: the facts, where each was recorded and what to decide. Exceptions on one shipment, or late deliveries that lost time at the same step, share one brief.' },
  { term: 'False alarm', plain: 'An exception about something that did not go wrong, usually because an update never arrived. It is cleared only when a recorded fact contradicts it.' },
  { term: 'Free time', plain: 'The days a container can stay at the port or with the customer before demurrage or detention charges start.' },
  { term: 'Freight audit', plain: 'Checking each carrier invoice line against the agreed rates and what was actually moved before paying it.' },
  { term: 'FTL', aka: ['full truck load'], plain: 'Full truck load: one customer’s goods fill a truck that goes straight from pick-up to delivery.' },
  { term: 'GST', plain: 'Goods and services tax: India’s tax on the sale of goods and services, charged on freight invoices too.' },
  { term: 'IGST', aka: ['CGST', 'SGST'], plain: 'The GST on a sale from one Indian state to another. Inside one state the same tax is split in two halves, CGST for the centre and SGST for the state.' },
  { term: 'Incoterm', aka: ['incoterms'], plain: 'A standard three-letter term in a sale (such as FOB or DAP) that says where the seller’s responsibility for the goods ends and the buyer’s begins.' },
  { term: 'Kept page', plain: 'A page you saved for yourself from a question. It keeps the question and page parts, not their figures; it opens again with the current workspace data.' },
  { term: 'Page block', plain: 'One checked part of a page, such as a figure, table or map. A figure names a measure and filter; the log fills the value when the page opens.' },
  { term: 'Read as', plain: 'The filters the OS understood from a question. Check these and the words left out before relying on the page.' },
  { term: 'Lane', plain: 'A regular route between two places, for example Bhiwandi to Gurugram by road.' },
  { term: 'LCL', aka: ['less than container load'], plain: 'Less than container load: goods that share a container with other customers’ goods.' },
  { term: 'Leg', plain: 'One part of a journey with one carrier and one type of transport, for example the truck from the factory to the port.' },
  { term: 'Likely range', aka: ['range'], plain: 'Where the true figure probably lies, given how many shipments a rate or median is based on. Fewer shipments give a wider range.' },
  { term: 'LR', aka: ['lorry receipt'], plain: 'Lorry receipt: the document an Indian trucking company issues when it takes goods, with its own number.' },
  { term: 'Margin', plain: 'What the team earns on a shipment: what the client pays less what the carriers cost. Internal: never shown to a client.' },
  { term: 'Master data', plain: 'The lists everything else refers to: clients, carriers, places and lanes. Kept as records like everything else, with who added what.' },
  { term: 'Milestone', plain: 'A step in a journey that gets reported: picked up, departed, arrived, cleared customs, delivered.' },
  { term: 'Network design', plain: 'Working out where gateways and warehouses should be, and which route each flow should take, for the lowest cost within service and carbon limits.' },
  { term: 'Oversize', plain: 'A single package too large or heavy for the standard truck, so it needs a special vehicle, route, permits or escort. A flag is a suggestion for a person: it grants no permit and approves no route.' },
  { term: 'Own index', plain: 'A price index built from the prices carriers asked for and were paid on the team’s own lanes, so the team has a benchmark of its own.' },
  { term: 'PAN', aka: ['permanent account number'], plain: 'The tax number every Indian taxpayer has. Without a carrier’s PAN, more tax must be kept back from its payments.' },
  { term: 'Payment run', plain: 'A list of carrier invoices to pay on one day, drafted from what is due and approved by an admin before anyone is paid.' },
  { term: 'POD', aka: ['proof of delivery'], plain: 'Proof of delivery: the receiver’s signature or a photo showing the goods arrived, and in what condition.' },
  { term: 'Product master', aka: ['SKU', 'item master'], plain: 'The list of items clients ship, with each one’s size, weight and how it is packed. Load plans and labels use it.' },
  { term: 'Quote', plain: 'A price offered to a client for a shipment or a lane, approved by a person before the client sees it.' },
  { term: 'Rate card', plain: 'The prices agreed with a carrier for a lane, by weight, container or truck.' },
  { term: 'Recall trace', aka: ['lot trace'], plain: 'Where one recorded SKU lot went: confirmed lines beside same-SKU lines whose lot was not recorded, which cannot be ruled out. A lot is never guessed, and the trace holds, recalls and contacts nothing by itself.' },
  { term: 'Returnable packaging', aka: ['packaging balance'], plain: 'Pallets, crates and totes sent out with goods and expected back. The balance by holder rests on movements a person records, oldest outstanding first; a holder with no movement recorded is not checked, not zero held, and nothing is charged by itself.' },
  { term: 'Resolve', plain: 'Closing an exception once it is handled, with the reason, so the team and later reports know what happened.' },
  { term: 'Role', aka: ['roles'], plain: 'What a person may do in the OS: a viewer reads, a contributor runs the day, an admin also changes what the business has agreed.' },
  { term: 'Sandbox', plain: 'The practice workspace. Everything in it is simulated and kept apart from live work, so nothing you do there reaches a real client or carrier.' },
  { term: 'Science-based target', plain: 'A cut in emissions from a base year to a target year at a pace meant to match climate science, in the SBTi style: here, an absolute cut along a straight pathway, checked against 4.2% of the base year a year.' },
  { term: 'Scorecard', aka: ['carrier scorecard'], plain: 'A carrier’s marks on several things measured from the team’s own records, such as being on time and billing correctly, weighed into one score.' },
  { term: 'Shipper', plain: 'Whoever sends the goods. Often the client who pays the 4PL.' },
  { term: 'Should-cost', aka: ['should cost'], plain: 'An estimate of what a truck trip ought to cost, built from fuel, tolls, the driver, wear and a margin, to judge whether a price is fair.' },
  { term: 'SLA', aka: ['service level agreement'], plain: 'Service level agreement: the times agreed for doing something, such as acknowledging an exception within two hours.' },
  { term: 'Street turn', plain: 'Reusing an import container for an export load where it was unloaded, instead of returning the empty to a depot and releasing another. The shipping line must approve the reuse, and a suggested match is not a booking.' },
  { term: 'TDS', aka: ['tax deducted at source'], plain: 'Tax deducted at source: in India, part of a payment to a carrier that the payer keeps back and pays to the tax office for the carrier.' },
  { term: 'Tender', plain: 'Offering a load, or a lane for a period, to carriers so they can accept it or bid a price.' },
  { term: 'Time bar', plain: 'The last day a claim can be made. After it, the claim is lost, however good the evidence.' },
  { term: 'Timeline', plain: 'The list of a shipment’s steps with the planned, estimated and actual time of each.' },
  { term: 'Tonne-km', aka: ['tonne-kilometre'], plain: 'One tonne of goods moved one kilometre: the unit freight emissions are worked out in.' },
  { term: 'Tower lead', plain: 'The agent that sets priorities in the ops room and looks at every new exception: it clears false alarms with proof, prepares the routine step and hands the rest to a person with a brief.' },
  { term: 'Voucher', aka: ['vouchers'], plain: 'One entry in the accounts, such as a sale, a purchase or a payment, as accounting software like Tally expects it.' },
  { term: 'Warehouse twin', plain: 'A model of a warehouse that plays a day minute by minute, many times over, to show where people, docks or space run out.' },
  ...OPS_TERMS,
  ...NEW_TERMS,
  ...PROCESS_TERMS,
];

const norm = (s: string) => s.trim().toLowerCase();

/** One entry per term: the first one listed is kept, with the others' other names. Two pull requests that add the same term each pass alone, so a
 *  second entry must not break `main` once both have merged (#879). */
export function uniqueTerms(terms: Term[]): Term[] {
  const out = new Map<string, Term>();
  for (const t of terms) {
    const first = out.get(norm(t.term));
    if (!first) out.set(norm(t.term), t);
    else if (t.aka) out.set(norm(t.term), { ...first, aka: [...new Set([...(first.aka ?? []), ...t.aka])] });
  }
  return [...out.values()];
}

export const GLOSSARY: Term[] = uniqueTerms(ALL).sort((a, b) => a.term.localeCompare(b.term, 'en', { sensitivity: 'base' }));

const INDEX = new Map<string, Term>();
for (const t of GLOSSARY) for (const n of [t.term, ...(t.aka ?? [])]) INDEX.set(norm(n), t);

/** The glossary entry for a term or one of its other names. */
export const termFor = (name: string): Term | undefined => INDEX.get(norm(name));

export type TextPart = { text: string; term?: Term };

/** Text with `[[term]]` or `[[shown words|term]]` links, as plain parts and term parts. An unknown term stays plain text. */
export function splitTerms(text: string): TextPart[] {
  const out: TextPart[] = [];
  const re = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    const shown = m[1];
    const term = termFor(m[2] ?? m[1]);
    out.push(term ? { text: shown, term } : { text: shown });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** The terms a text links that the glossary does not have. */
export function glossaryErrors(text: string): string[] {
  const out: string[] = [];
  const re = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
  for (let m = re.exec(text); m; m = re.exec(text)) if (!termFor(m[2] ?? m[1])) out.push(m[2] ?? m[1]);
  return out;
}

/** The text without its link brackets, for a title or a test. */
export const plainText = (text: string) => splitTerms(text).map((p) => p.text).join('');
