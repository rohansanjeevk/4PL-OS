// Glossary terms for the lessons and tours on the features merged since 20 December (#699). They are added to the
// glossary in glossary.ts; keep each one short and in plain words.
import type { Term } from '../glossary';

export const NEW_TERMS: Term[] = [
  { term: 'Bill holder', aka: ['holder of the bill'], plain: 'Whoever has the bill of lading now. Only the holder can pass it on, or hand it to the carrier to release the goods.' },
  { term: 'CBAM', aka: ['carbon border adjustment mechanism', 'CBAM pack'], plain: 'The EU’s carbon border charge on imports of steel, aluminium, cement, fertilisers, hydrogen and electricity. The EU importer reports the emissions of producing the goods, so it asks the exporter, who asks the plant.' },
  { term: 'CN code', plain: 'The EU’s eight-digit customs code for goods. Its first six digits are the HS code.' },
  { term: 'Connector', aka: ['connectors'], plain: 'A link that reads orders or items from another system, such as a client’s ERP, through a field mapping, with the same checks as a spreadsheet import.' },
  { term: 'Customs tariff', aka: ['tariff'], plain: 'The government’s list of duty rates, one for each customs code. It changes with each budget, so every schedule keeps its date.' },
  { term: 'Data residency', plain: 'A rule that a client’s data must stay in one country. Here it means switching AI off for that client, because Claude runs outside India.' },
  { term: 'eFTI', aka: ['electronic freight transport information'], plain: 'The EU’s rules for showing freight papers to authorities as data, on certified platforms, for road, rail, barge and air. Authorities must accept it from 9 July 2027.' },
  { term: 'Electronic bill of lading', aka: ['eBL'], plain: 'A bill of lading that exists as data on a platform the carrier accepts, so it can change hands in minutes instead of by courier.' },
  { term: 'Embedded emissions', plain: 'The greenhouse gas released in making a product at the plant, per tonne or unit. It does not include transporting it.' },
  { term: 'ERP', aka: ['enterprise resource planning'], plain: 'The main business system a company keeps its orders, stock and accounts in, such as SAP or Oracle.' },
  { term: 'HS code', aka: ['HS codes', 'HSN', 'tariff code'], plain: 'The customs code for a kind of goods. Two digits name the chapter, four the heading, six the subheading (the same worldwide) and eight the tariff item (set by each country). The more digits, the more exact the duty.' },
  { term: 'Learned delay', aka: ['learned delays'], plain: 'How much longer legs took when a disruption hit them than similar legs that it missed, worked out from history and shown with its range beside the assumed delay.' },
  { term: 'Measured pace', plain: 'How long a warehouse step really takes at one site, from the time between one person’s scans, shown with its range beside the typical pace.' },
  { term: 'ML bench', plain: 'A screen in Analytics that trains a prediction on the team’s own history in five steps, and checks it against the past.' },
  { term: 'No-entry window', aka: ['no-entry hours', 'no-entry'], plain: 'Hours when trucks of some sizes may not enter a city, set by its traffic police. A truck arriving inside one waits at the edge.' },
  { term: 'Past check', aka: ['held-back test', 'back-test'], plain: 'Making a prediction again for weeks that have already happened, using only what was known before them, to see how far off it would have been.' },
  { term: 'Recovery finding', aka: ['finding', 'findings', 'recovery findings'], plain: 'Money a carrier probably owes back, found by a rule across invoices and trips, with its evidence. It becomes a claim only when a person opens a case.' },
  { term: 'Reverse charge', plain: 'When a business buys a service from another country, the buyer pays the VAT to its own tax office, so the invoice carries none.' },
  { term: 'Reweigh', aka: ['reweighs', 'weight correction'], plain: 'A carrier billing a higher weight than was shipped, after weighing again. A finding asks for the difference back when our records show less.' },
  { term: 'Sales tax', aka: ['US sales tax'], plain: 'The tax US states charge on sales. Most states do not tax freight charges.' },
  { term: 'Sea waybill', aka: ['SWB'], plain: 'A receipt and contract for sea freight that cannot change hands. The named consignee collects the goods without presenting it.' },
  { term: 'Security pack', plain: 'The document a client’s security reviewer asks for: what is stored where, who can read it, who processes it and the plan to certification.' },
  { term: 'Simple rule', aka: ['baseline', 'simple way'], plain: 'A plain way to answer without a trained model, such as the latest price or the average of the last 8 weeks. A model has to beat it to be worth using.' },
  { term: 'Spot load', aka: ['spot loads', 'spot pool'], plain: 'A load offered to several carriers at once, with a closing time, instead of to one carrier after another.' },
  { term: 'Surrender', aka: ['surrendered'], plain: 'Handing the bill of lading back to the carrier or its agent, so that the goods can be released at the port.' },
  { term: 'VAT', aka: ['value added tax'], plain: 'The tax on sales in the EU and UK, like GST in India.' },
  { term: 'Zero-rated', aka: ['zero rating', 'zero-rating'], plain: 'Taxed at 0%: international transport of goods carries no VAT, but the seller may still reclaim the VAT on its own costs.' },
];
