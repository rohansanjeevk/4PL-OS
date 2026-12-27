// Glossary terms the Control tower, Road operations and Ocean and air tracks link to (#543, part A). They are added
// to the glossary in glossary.ts; keep each one short and in plain words.
import type { Term } from '../glossary';

export const OPS_TERMS: Term[] = [
  { term: 'Container', aka: ['box', 'containers'], plain: 'A steel box of a standard size (20 or 40 feet long) that goods travel in by ship, train and truck without being unpacked. Each has its own number: four letters and seven digits.' },
  { term: 'Delivery challan', aka: ['challan'], plain: 'An Indian document listing the goods sent with a truck, used when goods move without a sale invoice, for example between a client’s own sites.' },
  { term: 'Digital twin', aka: ['twin'], plain: 'A computer copy of the shipments in flight that can run many possible futures, with and without a disruption, to show what would probably happen. It never changes the real shipments.' },
  { term: 'Discharge', aka: ['discharged'], plain: 'Unloading a container from the ship at the port. The free days at the port count from this moment.' },
  { term: 'Duty', aka: ['customs duty', 'duties'], plain: 'Tax the government charges when goods are brought into the country, worked out from the goods’ value and their customs code.' },
  { term: 'Escalation', plain: 'A firm, written message to a carrier or partner about a problem that needs their action, with the facts and what is needed by when.' },
  { term: 'Landed cost', plain: 'What goods really cost once they arrive: the price of the goods plus freight, insurance, and duties and taxes at import.' },
  { term: 'Load', plain: 'One or more orders planned to travel together in one truck or container, before carriers are asked to move it.' },
  { term: 'Load securing', aka: ['securing'], plain: 'Straps, bags, battens and blocking that stop goods moving in a truck or container when it brakes, turns or rolls at sea.' },
  { term: 'Ops room', plain: 'A team of assistants in the OS that works one disruption together and proposes a plan of recovery moves, which a person approves.' },
  { term: 'Practice year', plain: 'A made-up company run for a month or more by the agents, by plain rules with a person and by nobody, against made-up carriers and clients who are late, wrong or dishonest, to see what the agents would have done. Everything in it is simulated.' },
  { term: 'Packing list', plain: 'A document listing every package in a shipment with what is in it, its size and weight.' },
  { term: 'PO', aka: ['purchase order'], plain: 'Purchase order: the client’s order for goods, with its own number, saying what is needed, where and by when.' },
  { term: 'Radar', plain: 'The part of the OS that learns what normal looks like for each port, road and carrier and warns when one starts to slip, before anyone announces it.' },
  { term: 'Severity', plain: 'How serious an exception is: low, medium, high or critical. It depends on how far a shipment is behind and what is at stake, and it sets how fast the exception must be handled.' },
  { term: 'Trip', aka: ['trip planning'], plain: 'One truck’s run from a site to one or more stops, with the orders it carries and the order of the stops.' },
  { term: 'Vessel', aka: ['ship'], plain: 'The ship a container travels on, named with its voyage number on the booking.' },
  { term: 'Weather warning', plain: 'A warning of fog, heavy rain, flood, cyclone or heat over an area for some days, from a weather office, a port or a carrier, entered so the OS can show which shipments are due through it.' },
];
