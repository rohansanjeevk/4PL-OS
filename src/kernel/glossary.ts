// The Academy's glossary (#542): logistics terms in plain words. Lesson text links a term by writing it in double
// square brackets, `[[ETA]]`, or with other words shown, `[[the estimate|ETA]]`. `splitTerms` turns such text into
// plain parts and term parts for a screen to draw; `glossaryErrors` (and the lesson checks in academy.ts) refuse a
// link to a term that is not here.
import { OPS_TERMS } from './lessons/opsterms';

export interface Term {
  term: string;
  /** other ways people say it, matched when a lesson links one of them */
  aka?: string[];
  plain: string;
}

export const GLOSSARY: Term[] = [
  { term: '3PL', aka: ['third-party logistics'], plain: 'A company that moves or stores goods for others with its own trucks, warehouses or staff.' },
  { term: '4PL', aka: ['fourth-party logistics'], plain: 'A company that runs the whole supply chain for a client and manages the carriers and 3PLs who do the moving. This app is built for a 4PL.' },
  { term: 'Acknowledge', plain: 'Saying "I have seen this and I am on it". It stops the first clock on an exception and tells the team who has it.' },
  { term: 'AWB', aka: ['air waybill', 'MAWB', 'HAWB'], plain: 'The air waybill: the document and number that identify a shipment flying with an airline.' },
  { term: 'Bill of lading', aka: ['BL', 'MBL', 'HBL'], plain: 'The document a shipping line issues for goods on a ship. It is a receipt, the contract of carriage and, often, proof of who owns the goods.' },
  { term: 'Carrier', plain: 'The company that actually moves the goods: a trucking company, an airline or a shipping line.' },
  { term: 'CO2e', plain: 'Carbon dioxide equivalent: the greenhouse gas a journey releases, worked out from weight, distance and the type of transport. Always an estimate.' },
  { term: 'Consignee', plain: 'Whoever receives the goods at the end of the journey.' },
  { term: 'Customs clearance', aka: ['customs'], plain: 'Getting permission from the government to bring goods into, or send them out of, a country, after checking papers and paying any duty.' },
  { term: 'Delay notice', plain: 'A message telling a client that a delivery will be late and when it is now expected. A person approves every one before it goes.' },
  { term: 'Demurrage', plain: 'A daily charge from the shipping line when a full container stays at the port beyond its free days.' },
  { term: 'Detention', plain: 'A daily charge when a container is kept outside the port, at a warehouse or factory, beyond its free days.' },
  { term: 'Drift', plain: 'How far the expected delivery has moved from the plan, in hours. Positive means later than planned.' },
  { term: 'ETA', aka: ['estimated time of arrival'], plain: 'Estimated time of arrival: when the goods are now expected, which can differ from the plan.' },
  { term: 'E-way bill', plain: 'An Indian electronic permit needed to move goods worth more than a set amount by road. It has a validity that depends on the distance.' },
  { term: 'Exception', plain: 'Something about a shipment that needs a person: it is running late, a step is overdue, a truck has gone quiet. Rules raise them; people acknowledge and resolve them.' },
  { term: 'Free time', plain: 'The days a container can stay at the port or with the customer before demurrage or detention charges start.' },
  { term: 'Freight audit', plain: 'Checking each carrier invoice line against the agreed rates and what was actually moved before paying it.' },
  { term: 'FTL', aka: ['full truck load'], plain: 'Full truck load: one customer’s goods fill a truck that goes straight from pick-up to delivery.' },
  { term: 'GST', plain: 'Goods and services tax: India’s tax on the sale of goods and services, charged on freight invoices too.' },
  { term: 'Incoterm', aka: ['incoterms'], plain: 'A standard three-letter term in a sale (such as FOB or DAP) that says where the seller’s responsibility for the goods ends and the buyer’s begins.' },
  { term: 'Lane', plain: 'A regular route between two places, for example Bhiwandi to Gurugram by road.' },
  { term: 'LCL', aka: ['less than container load'], plain: 'Less than container load: goods that share a container with other customers’ goods.' },
  { term: 'Leg', plain: 'One part of a journey with one carrier and one type of transport, for example the truck from the factory to the port.' },
  { term: 'LR', aka: ['lorry receipt'], plain: 'Lorry receipt: the document an Indian trucking company issues when it takes goods, with its own number.' },
  { term: 'Milestone', plain: 'A step in a journey that gets reported: picked up, departed, arrived, cleared customs, delivered.' },
  { term: 'POD', aka: ['proof of delivery'], plain: 'Proof of delivery: the receiver’s signature or a photo showing the goods arrived, and in what condition.' },
  { term: 'Rate card', plain: 'The prices agreed with a carrier for a lane, by weight, container or truck.' },
  { term: 'Resolve', plain: 'Closing an exception once it is handled, with the reason, so the team and later reports know what happened.' },
  { term: 'Sandbox', plain: 'The practice workspace. Everything in it is simulated and kept apart from live work, so nothing you do there reaches a real client or carrier.' },
  { term: 'Shipper', plain: 'Whoever sends the goods. Often the client who pays the 4PL.' },
  { term: 'SLA', aka: ['service level agreement'], plain: 'Service level agreement: the times agreed for doing something, such as acknowledging an exception within two hours.' },
  { term: 'TDS', aka: ['tax deducted at source'], plain: 'Tax deducted at source: in India, part of a payment to a carrier that the payer keeps back and pays to the tax office for the carrier.' },
  { term: 'Tender', plain: 'Offering a load, or a lane for a period, to carriers so they can accept it or bid a price.' },
  { term: 'Timeline', plain: 'The list of a shipment’s steps with the planned, estimated and actual time of each.' },
  ...OPS_TERMS,
].sort((a, b) => a.term.localeCompare(b.term, 'en', { sensitivity: 'base' }));

const norm = (s: string) => s.trim().toLowerCase();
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
