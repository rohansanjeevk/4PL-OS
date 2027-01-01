// Spreadsheets in and out (#317).
//
// In: rate cards, client order files and carrier scorecards from Excel (or CSV). A person maps the file's
// columns to the fields below (the OS guesses from the header names), every row is checked, and the rows that
// pass are written through the paths that already exist:
//   orders      -> createOrders(…, 'csv')          ORDER_CREATED, as the CSV import did
//   rate cards  -> publishCards(…)                  RATECARD_PUBLISHED, as the contract reader and tenders do
//   scorecards  -> CARRIER_SCORECARD_IMPORTED      the carrier's own figures, kept beside the OS's computed
//                                                  score and never blended into it (carrierscore.ts)
// Nothing here touches the store: the screen does the writing.
//
// Out: any table as a workbook. Numbers stay numbers (with a number format), so a workbook reopens with the
// same figures. The top rows say what the figures are and whether they are simulated. For a client, columns
// marked internal, and any column about margin, revenue or cost, are dropped here, whatever the caller passes.
//
// The SheetJS module is passed in (the screens load it on demand, the tests import it), so this file stays
// pure and does not pull SheetJS into the first screen.
import type * as XLSXNS from 'xlsx';
import type { Order, Ccy } from './orders';
import { clientByText } from './orders';
import type { CardState, RateCard } from './audit';
import { CLIENT, LOC, PARTIES, type Party } from './ref';
import { lanesFor } from './lanes';
import { locationProblem, parseWhen, resolveLocation } from './intake';
import { dateStyle, isAmbiguous, readDate, type DateStyle } from './sheetclean';
import { hash } from './ids';
import { wilson } from './stats';
import { gstSplit, SAC_LABEL, stateName } from './gst';
import { marketNote, type InvoiceTax } from './taxmarkets';
import type { ClientInvoice, CreditNote } from './billing';
import type { Mode } from './types';
import type { FamilyId } from './eventfamily';

const D = 24 * 3600_000;
// clients, parties and sites are the team's reference data (#371); readers in refsheets.ts
export type SheetKind = 'orders' | 'rates' | 'scores' | 'clients' | 'parties' | 'sites' | 'lanes' | 'diesel' | 'market' | 'weather' | 'tolls' | 'products' | 'tariff';
export interface Field {
  key: string;
  label: string;
  required?: boolean;
  /** other header names that mean this field (compared without case, spaces or punctuation) */
  aliases: string[];
  hint?: string;
}
export const SHEET_KINDS: Record<SheetKind, { label: string; fields: Field[] }> = {
  orders: {
    label: 'Client orders',
    fields: [
      { key: 'po', label: 'PO', required: true, aliases: ['po', 'po number', 'purchase order', 'order', 'order ref', 'order number', 'po no', 'po ref', 'order no', 'purchase order no'] },
      { key: 'client', label: 'Client', required: true, aliases: ['client', 'customer', 'shipper', 'client name', 'customer name'] },
      { key: 'origin', label: 'Origin', required: true, aliases: ['origin', 'from', 'pickup', 'ship from', 'pol', 'pick up from', 'pickup from', 'pickup location', 'origin site', 'dispatch from'] },
      { key: 'destination', label: 'Destination', required: true, aliases: ['destination', 'to', 'deliver to', 'ship to', 'pod', 'delivery location', 'destination site', 'drop location'] },
      { key: 'ready', label: 'Ready', required: true, aliases: ['ready', 'ready date', 'cargo ready', 'pickup date', 'cargo ready date', 'ready by', 'ready on', 'crd'] },
      { key: 'required', label: 'Required', required: true, aliases: ['required', 'required by', 'due', 'due date', 'delivery date', 'need by', 'required date', 'need by date', 'deliver by', 'rdd', 'delivery deadline', 'deadline'] },
      { key: 'incoterm', label: 'Incoterm', aliases: ['incoterm', 'incoterms', 'terms'] },
      { key: 'sku', label: 'SKU', aliases: ['sku', 'item', 'item code', 'part', 'part number'] },
      { key: 'description', label: 'Description', aliases: ['description', 'goods', 'item description', 'product', 'desc'] },
      { key: 'qty', label: 'Qty', aliases: ['qty', 'quantity', 'units', 'pieces', 'pcs', 'no of units', 'qty units'] },
      { key: 'weight', label: 'Weight kg', required: true, aliases: ['weight kg', 'weight', 'gross weight', 'kg', 'gross weight kg', 'gross wt', 'gross wt kg', 'wt kg', 'weight kgs', 'gross weight kgs', 'gross wt kgs'] },
      { key: 'volume', label: 'Volume cbm', required: true, aliases: ['volume cbm', 'volume', 'cbm', 'm3', 'vol', 'vol cbm', 'cubic metres', 'cubic meters', 'volume m3'] },
    ],
  },
  rates: {
    label: 'Rate cards',
    fields: [
      { key: 'carrier', label: 'Carrier', required: true, aliases: ['carrier', 'provider', 'vendor', 'scac', 'party', 'transporter', 'carrier name', 'transporter name'] },
      { key: 'origin', label: 'Origin', required: true, aliases: ['origin', 'from', 'pol', 'lane from', 'origin location', 'loading point', 'orig', 'origin port', 'fromloc', 'origin station', 'origin gateway'] },
      { key: 'destination', label: 'Destination', required: true, aliases: ['destination', 'to', 'pod', 'lane to', 'destination location', 'unloading point', 'destn', 'dest', 'destination port', 'dest port', 'toloc', 'destination station', 'destination gateway'] },
      { key: 'rate', label: 'Rate', required: true, aliases: ['rate', 'base rate', 'price', 'amount', 'freight', 'freight rate', 'rate inr', 'rate per trip', 'trip rate', 'all in rate', 'freight charge', 'rate amount', 'quoted rate'] },
      { key: 'mode', label: 'Mode', aliases: ['mode', 'transport mode'], hint: 'ocean, air or road; taken from the carrier when left out' },
      { key: 'currency', label: 'Currency', aliases: ['currency', 'ccy', 'cur', 'curr', 'currency code'], hint: 'INR, USD or EUR; INR when left out' },
      { key: 'basis', label: 'Charged per', aliases: ['basis', 'per', 'charged per', 'unit', 'uom', 'rate basis', 'per unit', 'charge basis'], hint: 'container, kg or trip' },
      { key: 'equipment', label: 'Equipment', aliases: ['equipment', 'container', 'container type', 'vehicle', 'truck', 'truck type', 'vehicle type', 'veh type', 'equipment type', 'equip type'], hint: 'any when left out' },
      { key: 'validFrom', label: 'Valid from', aliases: ['valid from', 'effective', 'effective from', 'start', 'effective date', 'wef', 'valid from date'] },
      { key: 'validTo', label: 'Valid to', aliases: ['valid to', 'valid until', 'expiry', 'expires', 'end', 'valid till', 'valid to date', 'expiry date'] },
    ],
  },
  scores: {
    label: 'Carrier scorecards',
    fields: [
      { key: 'carrier', label: 'Carrier', required: true, aliases: ['carrier', 'provider', 'vendor', 'scac', 'party', 'carrier name', 'carrier id', 'logistics partner'] },
      { key: 'from', label: 'Period from', required: true, aliases: ['period from', 'from', 'start', 'period start', 'from period', 'start date', 'from date'] },
      { key: 'to', label: 'Period to', required: true, aliases: ['period to', 'to', 'end', 'period end', 'to period', 'end date', 'to date'] },
      { key: 'onTime', label: 'On time %', aliases: ['on time %', 'on time', 'otd', 'otp', 'on time delivery', 'on time performance', 'ot %', 'on time delivery %', 'on time performance %', 'punctuality', 'timeliness'] },
      { key: 'invoices', label: 'Invoice accuracy %', aliases: ['invoice accuracy %', 'invoice accuracy', 'billing accuracy', 'billing accuracy %', 'inv acc %', 'inv accuracy %', 'invoice correctness'] },
      { key: 'tenders', label: 'Tender acceptance %', aliases: ['tender acceptance %', 'tender acceptance', 'acceptance', 'tender response', 'tender %', 'tender win rate', 'acceptance %'] },
      { key: 'shipments', label: 'Shipments', aliases: ['shipments', 'loads', 'legs', 'volume', 'count', 'total shipments', 'shipment count', 'no of shipments', 'shipments sent'] },
    ],
  },
  clients: {
    label: 'Clients',
    fields: [
      { key: 'id', label: 'Id', aliases: ['client id', 'customer id', 'account', 'account id', 'client ref', 'primary client id'], hint: 'kept from an export; left blank, the OS matches by name or makes one' },
      { key: 'name', label: 'Client name', required: true, aliases: ['name', 'client', 'customer', 'customer name', 'registered name', 'company'] },
      { key: 'short', label: 'Short name', aliases: ['short', 'short name', 'display name', 'alias', 'short label'], hint: 'the first word of the name when left out' },
      { key: 'sla', label: 'Service level', aliases: ['service level', 'sla', 'tier', 'service', 'sla tier', 'sla level'], hint: 'standard or premium; standard when left out' },
      { key: 'gstin', label: 'GSTIN', aliases: ['gstin', 'gst number', 'gst no', 'gstin no', 'gst registration', 'gstin uin', 'gst id'], hint: 'optional; checked offline' },
      { key: 'state', label: 'GST state', aliases: ['gst state', 'state', 'state code', 'gst state code', 'gst state name', 'state name'], hint: 'a state name or GST state code; taken from the GSTIN when left out' },
      { key: 'reverseCharge', label: 'Reverse charge', aliases: ['reverse charge', 'rcm', 'gta reverse charge', 'reverse charge mechanism', 'reverse charge y/n', 'reverse charge yes/no', 'rc flag', 'rc applicable', 'rc y/n'], hint: 'yes or no' },
    ],
  },
  parties: {
    label: 'Carriers and warehouses',
    fields: [
      { key: 'id', label: 'Id', aliases: ['carrier id', 'party id', 'partner id', 'vendor id'], hint: 'kept from an export; left blank, the OS matches by code or name' },
      { key: 'name', label: 'Name', required: true, aliases: ['carrier', 'carrier name', 'partner', 'partner name', 'company', 'vendor', 'party name', 'vendor name', 'supplier name', 'trading name', 'legal entity name'] },
      { key: 'kind', label: 'Type', required: true, aliases: ['type', 'kind', 'mode', 'partner type', 'carrier type', 'service mode'], hint: 'ocean, air, road or warehouse. Suppliers go on the Sites sheet' },
      { key: 'code', label: 'Code', aliases: ['code', 'scac', 'iata prefix', 'carrier code', 'short code', 'party code'], hint: 'SCAC, IATA prefix or your own' },
      { key: 'feed', label: 'Status data arrives as', aliases: ['status data arrives as', 'feed', 'status feed', 'status data', 'feed status', 'status feed mode', 'update source', 'source channel', 'data feed', 'data feed source', 'update channel', 'feed type'], hint: '"Manual / email" when left out' },
      { key: 'gstin', label: 'GSTIN', aliases: ['gstin', 'gst number', 'gst no', 'gstin no', 'gst registration', 'gstin uin', 'gst id'], hint: 'optional; checked offline' },
      { key: 'state', label: 'GST state', aliases: ['gst state', 'state', 'state code', 'gst state code', 'gst state name', 'state name'], hint: 'a state name or GST state code; taken from the GSTIN when left out' },
      { key: 'reverseCharge', label: 'Reverse charge', aliases: ['reverse charge', 'rcm', 'gta reverse charge', 'reverse charge mechanism', 'reverse charge y/n', 'reverse charge yes/no', 'rc flag', 'rc applicable', 'rc y/n'], hint: 'yes or no; road hauliers that bill no GST' },
    ],
  },
  sites: {
    label: 'Sites and suppliers',
    fields: [
      { key: 'id', label: 'Id', aliases: ['site id', 'site number', 'location id', 'place id', 'legacy id', 'old id'], hint: 'kept from an export; left blank, the OS matches by code or name' },
      { key: 'name', label: 'Name', required: true, aliases: ['site', 'site name', 'place', 'location', 'location name', 'supplier', 'plant name', 'vendor name', 'supplier name'] },
      { key: 'kind', label: 'Type', required: true, aliases: ['type', 'kind', 'site type', 'location type', 'facility type', 'site category', 'site kind', 'node type', 'location kind'], hint: 'port, airport, distribution centre, plant or customer site; a supplier is a plant' },
      { key: 'code', label: 'Code', aliases: ['code', 'locode', 'un locode', 'iata', 'site code', 'location code'], hint: 'UN/LOCODE, IATA or your own' },
      { key: 'country', label: 'Country', required: true, aliases: ['country', 'country code', 'iso country', 'ctry', 'cntry', 'nation'], hint: 'two letters, e.g. IN' },
      { key: 'lat', label: 'Latitude', required: true, aliases: ['latitude', 'lat'] },
      { key: 'lon', label: 'Longitude', required: true, aliases: ['longitude', 'lon', 'lng', 'long'] },
      { key: 'tz', label: 'Time zone', aliases: ['time zone', 'timezone', 'tz', 'iana time zone'], hint: 'e.g. Asia/Kolkata; taken from the country when it has one zone' },
    ],
  },
  lanes: {
    label: 'Lanes',
    fields: [
      { key: 'laneId', label: 'Lane id', required: true, aliases: ['lane', 'lane code', 'route id', 'route', 'route code'], hint: 'one row per leg; rows with the same lane id make one lane' },
      { key: 'label', label: 'Lane name', required: true, aliases: ['lane name', 'route name', 'name', 'description'] },
      { key: 'seq', label: 'Leg', aliases: ['leg', 'leg no', 'leg number', 'sequence', 'seq', 'order', 'step'], hint: 'the order of the legs; the order of the rows when left out' },
      { key: 'mode', label: 'Mode', required: true, aliases: ['mode', 'transport mode', 'leg mode'], hint: 'ocean, air, road or warehouse' },
      { key: 'from', label: 'From', required: true, aliases: ['from', 'origin', 'leg from', 'start', 'pol', 'from site', 'departure point', 'origin location', 'origin place', 'from place'], hint: 'a place id, code or name; a site on the sites sheet of the same workbook counts' },
      { key: 'to', label: 'To', required: true, aliases: ['to', 'destination', 'leg to', 'end', 'pod', 'to site', 'arrival point', 'destination location', 'destination place', 'to place'] },
      { key: 'transitH', label: 'Transit hours', aliases: ['transit hours', 'transit h', 'transit', 'transit time', 'transit time hours', 'transit hrs', 'transit time hrs', 'transit duration', 'transit duration hours'], hint: 'for ocean, air and road legs' },
      { key: 'dwellH', label: 'Dwell hours', aliases: ['dwell hours', 'dwell', 'stay hours', 'warehouse hours', 'dwell hrs', 'dwell h', 'dwell time hrs', 'dwell time hours'], hint: 'for a warehouse stay' },
      { key: 'customs', label: 'Customs', aliases: ['customs', 'customs clearance', 'clearance', 'customs y/n', 'customs yes/no', 'customs clearance y/n', 'clears customs'], hint: 'yes when goods clear customs at the end of the leg' },
      { key: 'clients', label: 'Clients', aliases: ['clients', 'client', 'customers', 'customer', 'client names', 'client list', 'client ids'], hint: 'ids or names, separated by ; — any client when left out' },
    ],
  },
  // weekly diesel prices for the fuel clauses on rate cards (#387); reader in surcharges.ts
  diesel: {
    label: 'Diesel prices',
    fields: [
      { key: 'week', label: 'Week', required: true, aliases: ['week', 'week of', 'week starting', 'date', 'from', 'effective', 'effective date', 'week commencing', 'week start'], hint: 'any date in the week; a week starts on Monday' },
      { key: 'price', label: 'Diesel ₹ per litre', required: true, aliases: ['diesel', 'price', 'diesel price', 'rate', 'inr per litre', 'rs per litre', 'diesel inr', 'hsd', 'diesel rate', 'diesel cost', 'fuel price', 'diesel per litre', 'diesel rate per litre'] },
      { key: 'place', label: 'Place', aliases: ['place', 'site', 'city', 'location', 'region', 'depot'], hint: 'optional (#407): a place’s own price for the should-cost estimate; leave out for the price the fuel clauses use' },
    ],
  },
  // tolls per lane and truck for the should-cost estimate (#407); reader in shouldcost.ts
  tolls: {
    label: 'Tolls',
    fields: [
      { key: 'from', label: 'From', required: true, aliases: ['from', 'origin', 'start', 'pickup'] },
      { key: 'to', label: 'To', required: true, aliases: ['to', 'destination', 'end', 'delivery'] },
      { key: 'truck', label: 'Truck', required: true, aliases: ['truck', 'truck type', 'vehicle', 'vehicle type', 'class', 'vehicle class', 'equipment'], hint: 'Tata 407, 20 ft SXL or 32 ft MXL' },
      { key: 'toll', label: 'Toll ₹ a trip', required: true, aliases: ['toll', 'tolls', 'toll inr', 'toll a trip', 'toll per trip', 'total toll', 'amount', 'toll cost', 'trip toll', 'toll fee', 'toll charge per trip'] },
      { key: 'plazas', label: 'Plazas', aliases: ['plazas', 'toll plazas', 'number of plazas', 'plaza count'] },
      { key: 'checked', label: 'Checked on', required: true, aliases: ['checked', 'checked on', 'date', 'as of', 'date checked', 'effective', 'rate checked on', 'checked date', 'lookup date', 'date verified', 'last verified on'], hint: 'the day the fees were looked up' },
    ],
  },
  // market rate figures and trend indices (#398); reader in market.ts
  market: {
    label: 'Market rates',
    fields: [
      { key: 'source', label: 'Source', required: true, aliases: ['source', 'index name', 'publisher', 'benchmark', 'source name', 'src', 'publication', 'rate source', 'source publication', 'data source', 'index publisher'], hint: 'the index or publication the figure is from' },
      { key: 'origin', label: 'Origin', required: true, aliases: ['origin', 'from', 'pol', 'origin city', 'lane from', 'loading', 'origin code', 'origin id', 'from port', 'from airport'], hint: 'a place id, code or name; * for a trend index over every lane' },
      { key: 'destination', label: 'Destination', required: true, aliases: ['destination', 'to', 'pod', 'destination city', 'lane to', 'unloading', 'dest', 'to port', 'to airport'] },
      { key: 'unit', label: 'Unit', required: true, aliases: ['unit', 'per', 'basis', 'uom', 'rate per', 'unit of measure'], hint: '40ft container, 20ft container, kg, trip, tonne, or index for a trend index' },
      { key: 'value', label: 'Value', required: true, aliases: ['value', 'rate', 'price', 'amount', 'market rate', 'index value', 'spot rate', 'val', 'index val', 'freight rate', 'quoted rate', 'rate amount'] },
      { key: 'date', label: 'Date', required: true, aliases: ['date', 'as of', 'asof', 'week', 'for', 'period', 'effective', 'effective date', 'month', 'rate date', 'date of rate'], hint: 'the date the figure is for' },
      { key: 'currency', label: 'Currency', aliases: ['currency', 'ccy', 'cur', 'curr', 'currency code'], hint: 'INR, USD or EUR; INR when left out' },
      { key: 'truck', label: 'Truck type', aliases: ['truck', 'truck type', 'vehicle', 'vehicle type', 'vehicle size', 'truck configuration'], hint: 'for road: 20 ft SXL, 32 ft MXL open, and so on' },
      { key: 'mode', label: 'Mode', aliases: ['mode', 'transport mode', 'mode of transport'], hint: 'ocean, air or road; read from the unit when left out, needed for a trend index' },
      { key: 'indexLane', label: 'Their lane name', aliases: ['index lane', 'their lane', 'lane name', 'route', 'lane'] },
      { key: 'basePeriod', label: 'Base period', aliases: ['base', 'base period', 'base year', 'base month'], hint: 'for a trend index: the period it is measured against' },
    ],
  },
  // the product master (#462): real package sizes per item; reader in product.ts
  products: {
    label: 'Items (product master)',
    fields: [
      { key: 'sku', label: 'SKU', required: true, aliases: ['sku', 'item', 'item code', 'part', 'part number', 'article', 'material'] },
      { key: 'client', label: 'Client', aliases: ['client', 'customer', 'owner', 'shipper'] },
      { key: 'description', label: 'Description', aliases: ['description', 'item description', 'product', 'name', 'product description', 'goods description', 'item desc', 'goods desc'] },
      { key: 'category', label: 'Type of goods', aliases: ['type of goods', 'category', 'goods type', 'commodity', 'product group', 'goods category', 'commodity type', 'product type', 'goods class', 'cargo type'], hint: 'used for the guess while the size is missing' },
      { key: 'pack', label: 'Package type', aliases: ['package type', 'package', 'packaging', 'pack type', 'handling unit'], hint: 'carton, pallet, drum pallet, rack or crate' },
      { key: 'l', label: 'Length', aliases: ['length m', 'length', 'length cm', 'length mm', 'l'], hint: 'metres; a column headed cm or mm is read in those' },
      { key: 'w', label: 'Width', aliases: ['width m', 'width', 'width cm', 'width mm', 'w'] },
      { key: 'h', label: 'Height', aliases: ['height m', 'height', 'height cm', 'height mm', 'h'] },
      { key: 'kg', label: 'Gross weight kg', aliases: ['gross weight kg', 'gross weight', 'weight kg', 'weight', 'kg', 'gross kg', 'gross wt kg', 'wt kg', 'mass kg', 'gross weight per pack'], hint: 'one package' },
      { key: 'units', label: 'Units per package', aliases: ['units per package', 'units', 'qty per package', 'pack size', 'units per carton', 'units per pallet', 'units per pack', 'units pack', 'units pkg', 'units per pkg', 'pcs pack'] },
      { key: 'stackable', label: 'Stackable', aliases: ['stackable', 'can stack', 'stacking', 'stack'], hint: 'yes or no' },
      { key: 'maxStack', label: 'Stack height', aliases: ['stack height', 'max stack', 'layers', 'stack layers', 'how high', 'max layers', 'max stack layers', 'max stacking layers', 'max stack height'], hint: 'layers, counting the bottom one' },
      { key: 'up', label: 'This side up', aliases: ['this side up', 'side up', 'upright', 'orientation', 'this way up'], hint: 'yes or no' },
      { key: 'fragile', label: 'Fragile', aliases: ['fragile', 'handle with care', 'breakable'], hint: 'yes or no' },
    ],
  },
  // the Indian customs tariff at eight digits (#460); reader in tariff.ts
  tariff: {
    label: 'Customs tariff',
    fields: [
      { key: 'code', label: 'Tariff item', required: true, aliases: ['tariff item', 'tariff code', 'cth', 'cti', 'hs code', 'hs', 'hsn', 'itc hs', 'ritc', 'code', 'heading', 'tariff item no', 'customs tariff code', 'item tariff code'], hint: '8 digits; a 4 or 6 digit heading is kept only when it has its own rate' },
      { key: 'description', label: 'Description', aliases: ['description', 'description of goods', 'goods', 'item description', 'goods description', 'product description', 'item desc', 'desc'] },
      { key: 'unit', label: 'Unit', aliases: ['unit', 'unit of quantity', 'uqc', 'uom', 'unit of measure', 'qty unit', 'units'] },
      { key: 'bcd', label: 'Basic duty', required: true, aliases: ['basic duty', 'bcd', 'bcd %', 'basic customs duty', 'rate of duty', 'standard', 'standard rate', 'rate of duty standard', 'duty rate', 'rate'], hint: 'a percentage, or Free; a specific duty per unit is refused' },
      { key: 'igst', label: 'IGST', required: true, aliases: ['igst', 'igst %', 'igst rate', 'gst', 'gst rate', 'integrated tax'], hint: 'a percentage' },
      { key: 'swsApplies', label: 'SWS applies', aliases: ['sws applies', 'sws applicable', 'social welfare surcharge applies', 'sws', 'sws y/n', 'sws yes/no', 'sws applicable y/n', 'sws apply'], hint: 'yes or no; yes when left out' },
      { key: 'sws', label: 'SWS %', aliases: ['sws %', 'sws rate', 'sws pct', 'social welfare surcharge %'], hint: 'share of the basic duty; 10% when left out' },
    ],
  },
  // weather warnings on road and port lanes (#418); reader in weathersheet.ts
  weather: {
    label: 'Weather warnings',
    fields: [
      { key: 'region', label: 'Region', required: true, aliases: ['region', 'district', 'state', 'area', 'port', 'location'] },
      { key: 'places', label: 'Places', aliases: ['places', 'sites', 'place ids', 'covers', 'locations', 'site codes', 'location ids', 'place codes'], hint: 'ids, codes or names separated by ; — matched by the region\'s name when left out' },
      { key: 'kind', label: 'Kind', required: true, aliases: ['kind', 'type', 'hazard', 'phenomenon', 'weather', 'hazard type', 'weather event', 'event type'], hint: 'heavy rain, flood, cyclone, fog or heat' },
      { key: 'level', label: 'Level', required: true, aliases: ['level', 'severity', 'colour', 'color', 'colour code', 'warning level', 'lvl', 'severity tier', 'severity grade', 'alert colour', 'alert color', 'priority level'], hint: 'yellow, orange or red' },
      { key: 'from', label: 'Valid from', required: true, aliases: ['valid from', 'from', 'start', 'starts', 'begins'] },
      { key: 'to', label: 'Valid to', required: true, aliases: ['valid to', 'to', 'until', 'end', 'ends', 'valid until'], hint: 'a date with no time runs to the end of that day' },
      { key: 'source', label: 'Source', required: true, aliases: ['source', 'issued by', 'issuer', 'agency', 'from agency', 'src', 'provider', 'publisher', 'issuing body'] },
      { key: 'issued', label: 'Issued', aliases: ['issued', 'issued at', 'issue time', 'issued on', 'bulletin time'], hint: 'now when left out' },
      { key: 'lat', label: 'Centre latitude', aliases: ['lat', 'latitude', 'centre lat', 'center lat'] },
      { key: 'lon', label: 'Centre longitude', aliases: ['lon', 'lng', 'longitude', 'centre lon', 'center lon'] },
      { key: 'km', label: 'Radius km', aliases: ['km', 'radius', 'radius km'] },
    ],
  },
};

export const normHeader = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]/g, '').replace(/%/g, 'pct');
// Words a bracketed note may hold when it only names a unit or a choice, e.g. "(₹/kg)" or "(dd-mm-yyyy)".
const UNIT_NOTE_WORDS = ['₹', 'rs', 'inr', 'usd', 'eur', 'kg', 'kgs', 'l', 'litre', 'litres', 'trip', 'tonne', 'container', '20ft', '40ft', 'index', 'publisher', 'pub', 'ocean', 'sea', 'air', 'road', '8digits', '8digit', 'yes', 'no', 'y', 'n', 'date', 'yyyy', 'mm', 'dd', 'cm', 'm', 'ft', 'unit', 'per', 'value'];
/** True when a part is made only of unit words run together (e.g. "yyyymmdd"), checked in linear passes, with no backtracking regular expression. */
const unitWordsOnly = (part: string) => {
  const ok = [true];
  for (let i = 0; i < part.length; i++) if (ok[i]) for (const w of UNIT_NOTE_WORDS) if (part.startsWith(w, i)) ok[i + w.length] = true;
  return !!ok[part.length];
};
/** True when a bracketed note only names units or choices, so the heading means the same without it. */
const unitOnlyNote = (note: string) => {
  const t = note.trim().toLowerCase().replace(/8[\s-]*digits?/g, ' 8digits ').trim();
  if (!t || /^[\s/.,-]/.test(t)) return false;
  const parts = t.split(/[\s/.,-]+/).filter(Boolean);
  return parts.length > 0 && parts.every(unitWordsOnly);
};
/** Header matching alone drops recognised units or choices; raw values retain their meaning. */
const matchKeys = new Map<string, string>(); // the same headings are matched many times over while a file is read
export const headerMatchKey = (s: string) => {
  const known = matchKeys.get(s);
  if (known != null) return known;
  const heading = /^(?:length|width|height)\s*\((?:cm|mm|m)\)\s*$/i.test(s.trim()) ? s : s.replace(/\s*\(([^()]*)\)\s*$/, (all, note: string) => (unitOnlyNote(note) ? '' : all));
  const key = normHeader(heading.replace(/#/g, ' number '));
  if (matchKeys.size > 2000) matchKeys.clear();
  matchKeys.set(s, key);
  return key;
};
/** Field key -> the file's header name ('' when not mapped). Same shape as intake's GenericMapping. */
export type SheetMapping = Record<string, string>;

/** A short heading can name more than one field; use it only when the other headings settle its meaning. */
export function ambiguousSheetHeader(header: string, field: Field, fields: Field[], headers: string[]): boolean {
  const n = headerMatchKey(header), keys = new Set(fields.map(f => f.key)), present = new Set(headers.map(headerMatchKey));
  const named = (key: string) => {
    const f = fields.find(x => x.key === key);
    return !!f && [f.label, ...f.aliases].map(headerMatchKey).some(name => present.has(name));
  };
  const rates = keys.has('origin') && keys.has('destination') && keys.has('validFrom') && keys.has('validTo');
  const lanes = keys.has('laneId') && keys.has('label');
  const products = keys.has('category') && keys.has('description') && keys.has('sku');
  const market = keys.has('indexLane') && keys.has('source') && keys.has('unit') && keys.has('value');
  return (rates && (n === 'from' || n === 'to') && ['origin','destination','validFrom','validTo'].includes(field.key) && !(named('validFrom') && named('validTo')))
    || (lanes && ['laneId','label'].includes(field.key) && (n === 'lane' || n === 'route') && !named('label'))
    || (products && ['category','description'].includes(field.key) && n === 'commodity' && !named('description'))
    || (market && ['source','unit','value'].includes(field.key) && n === 'index');
}

/** The OS's first guess at the mapping: each field takes the first unused header whose name is one of its aliases. */
export function guessMapping(headers: string[], kind: SheetKind | Field[]): SheetMapping {
  const used = new Set<string>();
  const out: SheetMapping = {};
  const fields = fieldsOf(kind);
  for (const f of fields) {
    const names = new Set([f.label, ...f.aliases].map(headerMatchKey));
    const h = headers.find((x) => !!x && !used.has(x) && names.has(headerMatchKey(x)) && !ambiguousSheetHeader(x, f, fields, headers));
    out[f.key] = h ?? '';
    if (h) used.add(h);
  }
  return out;
}
export const missingFields = (m: SheetMapping, kind: SheetKind | Field[]) => fieldsOf(kind).filter((f) => f.required && !m[f.key]).map((f) => f.label);
/** A kind's fields, or a field list of a reader that is not a sheet kind (the prospect audit's files, #486). */
const fieldsOf = (kind: SheetKind | Field[]) => (Array.isArray(kind) ? kind : SHEET_KINDS[kind].fields);

/**
 * A worksheet as rows of text, from the cells' values rather than what their number format shows, so a rate of
 * 3.215 shown as 3.22 imports as 3.215. Dates (read with cellDates) become "dd-mm-yyyy hh:mm" as the sheet shows
 * them; a number formatted with leading zeros (a PO shown as 000123) keeps its shown text.
 */
export function sheetRows(X: typeof XLSXNS, ws: XLSXNS.WorkSheet, opts: { iso?: boolean } = {}): string[][] {
  if (!ws?.['!ref']) return [];
  const r = X.utils.decode_range(ws['!ref']);
  const p2 = (n: number) => String(n).padStart(2, '0');
  const out: string[][] = [];
  // from A1, so a row's index is its spreadsheet row number less one, wherever the sheet's data starts
  for (let i = 0; i <= r.e.r; i++) {
    const row: string[] = [];
    for (let j = 0; j <= r.e.c; j++) {
      const c = ws[X.utils.encode_cell({ r: i, c: j })] as XLSXNS.CellObject | undefined;
      let t = '';
      if (!c || c.v == null) t = c?.w ?? '';
      else if (c.t === 'd' && c.v instanceof Date) {
        // SheetJS 0.20 gives a date cell as the sheet's wall-clock time in UTC, whatever the browser's time zone
        const d = c.v;
        // `iso` writes yyyy-mm-dd, so a real date cell is told apart from a date typed as text (#1204)
        t = `${opts.iso ? d.toISOString().slice(0, 10) : `${p2(d.getUTCDate())}-${p2(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`}${d.getUTCHours() || d.getUTCMinutes() ? ` ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` : ''}`;
      } else if (c.t === 'n') t = c.w && /^0\d+$/.test(c.w) ? c.w : String(c.v);
      else if (c.t === 'b') t = c.v ? 'TRUE' : 'FALSE';
      else if (c.t === 'e') t = '';
      else t = String(c.v);
      row.push(t.trim());
    }
    out.push(row);
  }
  return out;
}

/** Rows of cells (first row the header) to records keyed by header; blank rows are dropped but keep their numbers. */
export function toRecords(rows: string[][], headerRow?: number): { headers: string[]; records: { row: number; r: Record<string, string> }[] } {
  // The header is the first row with two or more cells filled, so the note lines on top of a workbook this OS
  // exported (a title, what it is, whether it is simulated) are skipped and the file imports again as it is.
  const filled = (cells: string[] | undefined) => (cells ?? []).filter((c) => String(c ?? '').trim()).length;
  const found = rows.slice(0, 10).findIndex((r) => filled(r) >= 2);
  const at = headerRow ?? (found < 0 ? 0 : found);
  const headers = (rows[at] ?? []).map((h) => String(h ?? '').trim());
  const records: { row: number; r: Record<string, string> }[] = [];
  rows.slice(at + 1).forEach((cells, i) => {
    if (!filled(cells)) return;
    const r: Record<string, string> = {};
    headers.forEach((h, j) => h && (r[h] = String(cells[j] ?? '').trim()));
    records.push({ row: at + i + 2, r });
  });
  return { headers, records };
}

export interface RowError {
  row: number; // the spreadsheet's own row number (the header is row 1)
  msg: string;
  /** the sheet the row is on, when a whole workbook is read (#371) */
  sheet?: string;
}
/** Source-specific place aliases are exact, explicitly taught text; unknown or removed targets are ignored. */
export const placeAliasKey = (raw: string) => `place-alias:${raw.trim().toLowerCase()}`;
export function applyPlaceAliases(rows: string[][], headers: string[], records: { row: number; r: Record<string, string> }[], mapping: SheetMapping, fields: string[], answers: Record<string, string>): string[][] {
  const out = rows.map(row => [...row]);
  for (const { row, r } of records) for (const field of fields) {
    const column = mapping[field], j = headers.indexOf(column), raw = column && r[column], id = raw && answers[placeAliasKey(raw)];
    if (j >= 0 && id && LOC[id]) out[row - 1][j] = id;
  }
  return out;
}
/** A number as a sheet holds it: thousands separators, spaces and a currency sign or code are ignored, a trailing /- (exactly that many rupees, no paise, as Indian invoices write it) is part of the number, and a number in parentheses is negative, as accounting exports write a credit; NaN when unreadable. */
export const sheetNum = (s: string | undefined) => num(s);
const num = (s: string | undefined) => {
  if (s == null) return NaN;
  const t = s.replace(/[,\s₹$€]/g, '').replace(/(inr|usd|eur)$/i, '').replace(/(\d)\/-$/, '$1').replace(/(\d)\/-(\))$/, '$1$2');
  const credit = /^\((\d+(?:\.\d+)?)\)$/.exec(t);
  if (credit) return -Number(credit[1]);
  return t === '' ? NaN : Number(t);
};
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** A date as people type it, plus the "18 Dec 2026" and "18-Dec-26" forms spreadsheets show; undefined when unreadable. */
export function checkedSheetDate(raw: string, tz?: string, style?: DateStyle): number | undefined {
  const s = raw.trim();
  if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/.test(s)) {
    const value = readDate(s, style);
    return value.iso ? parseWhen(value.iso, tz) : undefined;
  }
  return sheetDate(s, tz);
}
export function sheetDate(raw: string, tz?: string): number | undefined {
  const s = raw.trim();
  const m = /^(\d{1,2})[ \-/]([A-Za-z]{3})[A-Za-z]*\.?[ \-/,]+(\d{2}|\d{4})(?:[ T]+(\d{1,2}):(\d{2}))?$/.exec(s);
  if (m && MON.includes(m[2].toLowerCase())) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    const mm = String(MON.indexOf(m[2].toLowerCase()) + 1).padStart(2, '0');
    return parseWhen(`${m[1].padStart(2, '0')}-${mm}-${y}${m[4] ? ` ${m[4].padStart(2, '0')}:${m[5]}` : ''}`, tz);
  }
  return parseWhen(s, tz);
}
const get = (rec: Record<string, string>, m: SheetMapping, key: string) => (m[key] ? (rec[m[key]] ?? '') : '');

// ---------------- orders ----------------
// Locate order headings below report titles or group headings without assigning unknown columns.
export function orderTable(rows: string[][]) {
  const fields = SHEET_KINDS.orders.fields;
  const required = fields.filter(f => f.required).length;
  const scored = rows.slice(0, 10).map((r, i) => ({ i, missing: missingFields(guessMapping(r, fields), fields).length }));
  const complete = scored.filter(c => c.missing === 0);
  const candidates = complete.length ? complete : required >= 3 ? scored.filter(c => c.missing === 1) : [];
  return { ...toRecords(rows, candidates.length === 1 ? candidates[0].i : undefined), ambiguous: candidates.length > 1 };
}

/**
 * Order lines to orders: rows with the same PO become one order. A PO whose first row has a problem is not
 * imported, and each problem names its row. `existing` holds order ids already on record.
 */
export function readOrders(rows: string[][], m: SheetMapping, existing: { has: (id: string) => boolean }, preferredDateStyle?: DateStyle): { orders: Order[]; errors: RowError[]; rows: number } {
  const { records, ambiguous } = orderTable(rows);
  if (ambiguous) return { orders: [], errors: [{ row: 1, msg: 'More than one row could be the column headings. Leave one heading row in the file and try again.' }], rows: records.length };
  const miss = missingFields(m, 'orders');
  if (miss.length) return { orders: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}. Choose matching columns or add these headings to the file.` }], rows: records.length };
  // A comma decimal must not be silently read as thousands in an order.
  const badGrouping = (raw: string) => {
    const value = raw.replace(/[^0-9.,]/g, '');
    if (!value.includes(',')) return false;
    const [integer, ...decimals] = value.split('.');
    return decimals.length > 1 || decimals.some(d => !/^\d+$/.test(d)) || !/^(?:\d{1,3}(?:,\d{3})+|\d{1,3}(?:,\d{2})*,\d{3})$/.test(integer);
  };
  // The general date reader accepts prefixes; order dates must use the whole cell.
  const orderDate = (raw: string, tz: string, style?: DateStyle) => {
    const value = raw.trim();
    const numeric = /^\d+(?:\.\d+)?$/;
    const iso = /^\d{4}-\d{2}-\d{2}(?:[ T](?:\d{1,2}:\d{2}|\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:[zZ]|[+-]\d{2}:?\d{2})))?$/;
    const dayFirst = /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}(?:[ T,]+\d{1,2}[:.]\d{2})?$/;
    const monthName = /^\d{1,2}[ \-/][A-Za-z]{3,}\.?[ \-/,]+(?:\d{2}|\d{4})(?:[ T,]+\d{1,2}[:.]\d{2})?$/;
    const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (parts) {
      const [year, month, day] = parts.slice(1).map(Number), check = new Date(Date.UTC(year, month - 1, day));
      if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return undefined;
    }
    return value && (numeric.test(value) || iso.test(value) || dayFirst.test(value) || monthName.test(value)) ? checkedSheetDate(value, tz, style) : undefined;
  };
  const styleFor = (key: string) => {
    const found = dateStyle(records.map(({ row, r }) => ({ row, v: get(r, m, key) })));
    return preferredDateStyle ?? (found.state === 'known' ? found.style : undefined);
  };
  const readyStyle = styleFor('ready'), requiredStyle = styleFor('required');
  const by = new Map<string, { o: Order; row: number; err: RowError[] }>();
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => get(r, m, k);
    const po = g('po').trim();
    if (!po) {
      errors.push({ row, msg: 'no PO' });
      continue;
    }
    const clientId = clientByText(g('client'));
    const origin = resolveLocation(g('origin'));
    const destination = resolveLocation(g('destination'));
    const readyAt = origin ? orderDate(g('ready'), LOC[origin].tz, readyStyle) : undefined;
    const requiredAt = destination ? orderDate(g('required'), LOC[destination].tz, requiredStyle) : undefined;
    const w = num(g('weight')),
      v = num(g('volume')),
      q = num(g('qty'));
    const lineErr: RowError[] = [];
    for (const [key, label] of [['weight', 'Weight in kg'], ['volume', 'Volume in cubic metres'], ['qty', 'Quantity']] as const) {
      if (badGrouping(g(key))) lineErr.push({ row, msg: `${label} "${g(key)}" has unclear commas or decimal points. Use a decimal point and complete thousands groups in this row.` });
    }
    if (!badGrouping(g('weight')) && !(Number.isFinite(w) && w >= 0)) lineErr.push({ row, msg: `Weight "${g('weight')}" must be a number of kg of zero or more. Enter a valid weight in this row.` });
    if (!badGrouping(g('volume')) && !(Number.isFinite(v) && v >= 0)) lineErr.push({ row, msg: `Volume "${g('volume')}" must be a number of cubic metres of zero or more. Enter a valid volume in this row.` });
    if (!badGrouping(g('qty')) && g('qty').trim() && !(Number.isFinite(q) && q > 0)) lineErr.push({ row, msg: `Quantity "${g('qty')}" must be a number above zero. Enter a valid quantity in this row.` });
    const line = { sku: g('sku'), description: g('description'), qty: q > 0 ? q : 1, weightKg: w || 0, volumeCbm: v || 0 };
    const ex = by.get(po);
    if (ex) {
      // A repeated PO is another line of the same order, not permission to ignore its order-level fields.
      const repeatProblem = (msg: string) => lineErr.push({ row, msg });
      if (!clientId) repeatProblem(`Client "${g('client')}" is missing or unknown. Enter the same known client as row ${ex.row}.`);
      else if (clientId !== ex.o.clientId) repeatProblem(`Client differs from row ${ex.row}. Enter the same client for every line of this PO.`);
      if (!origin) repeatProblem(`Origin "${g('origin')}" is missing or unknown. Enter the same origin as row ${ex.row}.`);
      else if (origin !== ex.o.origin) repeatProblem(`Origin differs from row ${ex.row}. Enter the same origin for every line of this PO.`);
      if (!destination) repeatProblem(`Destination "${g('destination')}" is missing or unknown. Enter the same destination as row ${ex.row}.`);
      else if (destination !== ex.o.destination) repeatProblem(`Destination differs from row ${ex.row}. Enter the same destination for every line of this PO.`);
      if (!readyAt) repeatProblem(`Ready date "${g('ready')}" is missing or unreadable. Enter the same valid date as row ${ex.row}.`);
      else if (readyAt !== ex.o.readyAt) repeatProblem(`Ready date differs from row ${ex.row}. Enter the same ready date for every line of this PO.`);
      if (!requiredAt) repeatProblem(`Required date "${g('required')}" is missing or unreadable. Enter the same valid date as row ${ex.row}.`);
      else if (requiredAt + 18 * 3600_000 !== ex.o.requiredAt) repeatProblem(`Required date differs from row ${ex.row}. Enter the same required date for every line of this PO.`);
      if (g('incoterm').trim() && g('incoterm').trim().toUpperCase() !== ex.o.incoterm.trim().toUpperCase()) repeatProblem(`Incoterm differs from row ${ex.row}. Enter the same incoterm for every line of this PO.`);
      ex.err.push(...lineErr);
      ex.o.lines.push(line);
      ex.o.weightKg += line.weightKg;
      ex.o.volumeCbm = +(ex.o.volumeCbm + line.volumeCbm).toFixed(1);
      continue;
    }
    const err = lineErr;
    if (!clientId) err.push({ row, msg: `unknown client "${g('client')}"` });
    if (!origin) err.push({ row, msg: locationProblem(g('origin')) });
    if (!destination) err.push({ row, msg: locationProblem(g('destination')) });
    if (origin && destination && !lanesFor(origin, destination, clientId).length) err.push({ row, msg: `no lane ${LOC[origin].name} → ${LOC[destination].name}` });
    if (origin && !readyAt) err.push({ row, msg: isAmbiguous(g('ready')) && !readyStyle ? `Ready date "${g('ready')}" could be day first or month first. Choose the date order.` : `Ready date "${g('ready')}" is missing or unreadable. Enter a valid date in this row, such as 05 Jan 2027.` });
    if (destination && !requiredAt) err.push({ row, msg: isAmbiguous(g('required')) && !requiredStyle ? `Required date "${g('required')}" could be day first or month first. Choose the date order.` : `Required date "${g('required')}" is missing or unreadable. Enter a valid date in this row, such as 30 Jan 2027.` });
    by.set(po, {
      row,
      err,
      o: { id: `O${hash(`csv:${po}`).slice(0, 9).toUpperCase()}`, ref: po, clientId: clientId ?? '', origin: origin ?? '', destination: destination ?? '', readyAt: readyAt ?? 0, requiredAt: (requiredAt ?? 0) + 18 * 3600_000, incoterm: g('incoterm') || 'DAP', lines: [line], weightKg: line.weightKg, volumeCbm: line.volumeCbm },
    });
  }
  const orders: Order[] = [];
  for (const { o, row, err } of by.values()) {
    if (existing.has(o.id)) errors.push({ row, msg: `${o.ref} already exists` });
    else if (err.length) errors.push(...err);
    else orders.push(o);
  }
  return { orders, errors: errors.sort((a, b) => a.row - b.row), rows: records.length };
}

// ---------------- rate cards ----------------
export function partyByText(t: string): Party | undefined {
  const v = t.trim().toLowerCase();
  if (!v) return undefined;
  return PARTIES.find((p) => p.kind !== 'warehouse' && (p.id.toLowerCase() === v || p.code.toLowerCase() === v || p.name.toLowerCase() === v));
}
const MODES: Mode[] = ['ocean', 'air', 'road'];
const BASES: RateCard['basis'][] = ['container', 'kg', 'trip'];
const DEFAULT_BASIS: Record<string, RateCard['basis']> = { ocean: 'container', air: 'kg', road: 'trip' };
const CCYS: Ccy[] = ['INR', 'USD', 'EUR'];

/**
 * Rows of a rate sheet to rate cards, one per carrier and lane; rows for several equipment types on one lane
 * fill one card. Each card is the next version of the one on record, keeping its other charges and free time, and
 * the rates for equipment the file does not mention (listed in `kept`, so the screen can say so).
 */
export function readRateCards(rows: string[][], m: SheetMapping, cards: Map<string, CardState>, at: number, source: string): { cards: RateCard[]; errors: RowError[]; rows: number; kept: Record<string, string[]> } {
  const { records } = toRecords(rows);
  const styleFor = (key: string) => { const d = dateStyle(records.map(({ row, r }) => ({ row, v: get(r, m, key) }))); return d.state === 'known' ? d.style : undefined; };
  const fromStyle = styleFor('validFrom'), toStyle = styleFor('validTo');
  const miss = missingFields(m, 'rates');
  if (miss.length) return { cards: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length, kept: {} };
  const out = new Map<string, RateCard>();
  const inFile = new Map<string, Set<string>>();
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => get(r, m, k);
    const err: string[] = [];
    const party = partyByText(g('carrier'));
    if (!party) err.push(`unknown carrier "${g('carrier')}"`);
    const modeRaw = g('mode').trim().toLowerCase();
    const mode = (modeRaw ? MODES.find((x) => x === modeRaw) : (party?.kind as Mode | undefined)) ?? undefined;
    const from = resolveLocation(g('origin'), mode);
    const to = resolveLocation(g('destination'), mode);
    if (!from) err.push(locationProblem(g('origin')));
    if (!to) err.push(locationProblem(g('destination')));
    if (modeRaw && !mode) err.push(`mode "${g('mode')}" is not ocean, air or road`);
    if (party && mode && party.kind !== mode) err.push(`${party.name} does not run ${mode}`);
    const rate = num(g('rate'));
    if (!(rate > 0)) err.push(`rate "${g('rate')}" is not a number above zero`);
    const ccyRaw = g('currency').trim().toUpperCase();
    const ccy = (ccyRaw ? CCYS.find((x) => x === ccyRaw) : 'INR') as Ccy | undefined;
    if (!ccy) err.push(`currency "${g('currency')}" is not INR, USD or EUR`);
    const basisRaw = g('basis').trim().toLowerCase().replace(/^per\s+/, '');
    const basis = basisRaw ? BASES.find((x) => x === basisRaw) : mode ? DEFAULT_BASIS[mode] : undefined;
    if (basisRaw && !basis) err.push(`"${g('basis')}" is not container, kg or trip`);
    const vf = g('validFrom') ? checkedSheetDate(g('validFrom'), undefined, fromStyle) : at;
    const vt = g('validTo') ? checkedSheetDate(g('validTo'), undefined, toStyle) : at + 365 * D;
    if (vf == null) err.push(isAmbiguous(g('validFrom')) ? `date "${g('validFrom')}" could be day first or month first; choose the date order` : `unreadable date "${g('validFrom')}"`);
    if (vt == null) err.push(isAmbiguous(g('validTo')) ? `date "${g('validTo')}" could be day first or month first; choose the date order` : `unreadable date "${g('validTo')}"`);
    if (vf != null && vt != null && vt <= vf) err.push('valid to is not after valid from');
    if (err.length || !party || !from || !to || !mode || !ccy || !basis || vf == null || vt == null) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    const id = `rc:${party.id}:${from}:${to}`;
    const equipment = g('equipment').trim() || '*';
    const had = out.get(id);
    if (had) {
      if (had.ccy !== ccy || had.basis !== basis) {
        errors.push({ row, msg: `same lane as an earlier row with a different currency or basis` });
        continue;
      }
      if (inFile.get(id)!.has(equipment)) {
        errors.push({ row, msg: `a second rate for ${equipment === '*' ? 'any equipment' : equipment} on this lane` });
        continue;
      }
      had.base[equipment] = rate;
      inFile.get(id)!.add(equipment);
      continue;
    }
    const prev = cards.get(id);
    inFile.set(id, new Set([equipment]));
    out.set(id, {
      ...(prev ? { charges: prev.charges, demurrage: prev.demurrage, detention: prev.detention, storage: prev.storage, ...(prev.fuel ? { fuel: prev.fuel } : {}), ...(prev.extras ? { extras: prev.extras } : {}) } : { charges: [] }),
      id,
      version: (prev?.version ?? 0) + 1,
      partyId: party.id,
      from,
      to,
      mode,
      ccy,
      basis,
      base: { ...(prev && prev.ccy === ccy && prev.basis === basis ? prev.base : {}), [equipment]: rate },
      validFrom: vf,
      validTo: vt,
      source,
    });
  }
  const kept: Record<string, string[]> = {};
  for (const c of out.values()) {
    const k = Object.keys(c.base).filter((eq) => !inFile.get(c.id)!.has(eq));
    if (k.length) kept[c.id] = k;
  }
  return { cards: [...out.values()], errors, rows: records.length, kept };
}

// ---------------- carrier scorecards ----------------
export interface ReportedScore {
  id: string;
  partyId: string;
  from: number;
  to: number;
  onTimePct?: number;
  invoicePct?: number;
  tenderPct?: number;
  shipments?: number;
  /** the file it came from */
  source: string;
}
export type ScorecardEvent = { type: 'CARRIER_SCORECARD_IMPORTED'; score: ReportedScore };

/** Security-pack family of each ScorecardEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const SCORECARD_EVENT_FAMILY: Record<ScorecardEvent['type'], FamilyId> = {
  CARRIER_SCORECARD_IMPORTED: 'reference',
};

/** A share as a percentage: "93%", "93" and, in a column where every value is 1 or less, 0.93. */
function pcts(values: string[]): (number | null | undefined)[] {
  const parsed = values.map((s) => (s.trim() === '' ? undefined : num(s.replace('%', ''))));
  const fractions = parsed.every((v) => v == null || (v >= 0 && v <= 1)) && values.some((s) => s.trim() && !s.includes('%') && /\./.test(s));
  return parsed.map((v, i) => (v == null ? undefined : Number.isNaN(v) ? null : fractions && !values[i].includes('%') ? +(v * 100).toFixed(2) : v));
}

/** Rows of a carrier's scorecard to reported figures, one per carrier and period. */
export function readScorecards(rows: string[][], m: SheetMapping, source: string): { scores: ReportedScore[]; errors: RowError[]; rows: number } {
  const { records } = toRecords(rows);
  const styleFor = (key: string) => { const d = dateStyle(records.map(({ row, r }) => ({ row, v: get(r, m, key) }))); return d.state === 'known' ? d.style : undefined; };
  const fromStyle = styleFor('from'), toStyle = styleFor('to');
  const miss = missingFields(m, 'scores');
  if (miss.length) return { scores: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length };
  const col = (k: string) => pcts(records.map(({ r }) => get(r, m, k)));
  const on = col('onTime'),
    inv = col('invoices'),
    ten = col('tenders');
  const scores = new Map<string, ReportedScore>();
  const errors: RowError[] = [];
  records.forEach(({ row, r }, i) => {
    const g = (k: string) => get(r, m, k);
    const err: string[] = [];
    const party = partyByText(g('carrier'));
    if (!party) err.push(`unknown carrier "${g('carrier')}"`);
    const from = checkedSheetDate(g('from'), undefined, fromStyle);
    const to = checkedSheetDate(g('to'), undefined, toStyle);
    if (from == null) err.push(`unreadable date "${g('from')}"`);
    if (to == null) err.push(`unreadable date "${g('to')}"`);
    if (from != null && to != null && to <= from) err.push('period to is not after period from');
    const share = (v: number | null | undefined, label: string) => {
      if (v === null || (v != null && (v < 0 || v > 100))) err.push(`${label} is not a share between 0 and 100`);
      return v ?? undefined;
    };
    const onTimePct = share(on[i], 'on time');
    const invoicePct = share(inv[i], 'invoice accuracy');
    const tenderPct = share(ten[i], 'tender acceptance');
    const n = g('shipments') ? num(g('shipments')) : undefined;
    if (n != null && !(Number.isInteger(n) && n >= 0)) err.push(`shipments "${g('shipments')}" is not a whole number`);
    if (onTimePct == null && invoicePct == null && tenderPct == null) err.push('no figures on the row');
    if (err.length || !party || from == null || to == null) return void errors.push(...err.map((msg) => ({ row, msg })));
    const id = `rs:${party.id}:${new Date(from).toISOString().slice(0, 10)}:${new Date(to).toISOString().slice(0, 10)}`;
    if (scores.has(id)) return void errors.push({ row, msg: 'a second row for this carrier and period' });
    scores.set(id, { id, partyId: party.id, from, to, ...(onTimePct != null ? { onTimePct } : {}), ...(invoicePct != null ? { invoicePct } : {}), ...(tenderPct != null ? { tenderPct } : {}), ...(n != null ? { shipments: n } : {}), source });
  });
  return { scores: [...scores.values()], errors, rows: records.length };
}

/**
 * The range of a carrier's reported share (rule 9), from the count it gives: the Wilson interval on
 * k = share × n of n. Without a count there is no range, and the screen says so.
 */
export function reportedRange(pct: number | undefined, n: number | undefined): { lo: number; hi: number } | null {
  if (pct == null || !n) return null;
  const [lo, hi] = wilson(Math.round((pct / 100) * n), n);
  return { lo: +(lo * 100).toFixed(1), hi: +(hi * 100).toFixed(1) };
}

/** Reported figures on record, by carrier, newest period first; a later import of the same period replaces it. */
export function projectReported(events: Iterable<{ type: string }>): Map<string, ReportedScore[]> {
  const byId = new Map<string, ReportedScore>();
  for (const e of events) if (e.type === 'CARRIER_SCORECARD_IMPORTED') {
    const s = (e as unknown as ScorecardEvent).score;
    if (s?.id && s.partyId) byId.set(s.id, s);
  }
  const out = new Map<string, ReportedScore[]>();
  for (const s of byId.values()) out.set(s.partyId, [...(out.get(s.partyId) ?? []), s]);
  for (const l of out.values()) l.sort((a, b) => b.to - a.to);
  return out;
}

// ---------------- export ----------------
export type ColType = 'text' | 'number' | 'percent' | 'money' | 'date' | 'datetime';
export interface Col {
  key: string;
  label: string;
  type?: ColType;
  /** decimals for number and money columns (default 0); percent values are shares of 100 */
  dp?: number;
  /** a column only the team may see: dropped from a client's workbook */
  internal?: boolean;
}
export interface SheetSpec {
  title: string;
  columns: Col[];
  rows: Record<string, unknown>[];
  /** who will read it: a client's workbook never carries internal or money-made columns; a carrier's (#498) carries
   *  only that carrier's own figures, so it keeps rate columns but drops internal ones */
  audience: 'internal' | 'client' | 'carrier';
  /** true when the figures come from the practice workspace or the simulator */
  simulated: boolean;
  /** one line on what the figures are, e.g. "Carrier scores from delivered legs, 1 Oct to 30 Dec" */
  note?: string;
  /** where the figures come from, in place of "Live workspace data." when they are neither (a prospect's own files, #486) */
  dataLine?: string;
}
/** Words that mark a figure as the business's own money: never in a client's workbook (rule 11). */
export const INTERNAL_WORDS = /margin|revenue|profit|markup|mark-up|cost|buy rate|sell rate|spend|payable|accrual/i;
export const clientSafe = (c: Col) => !c.internal && !INTERNAL_WORDS.test(c.key) && !INTERNAL_WORDS.test(c.label);
export const exportColumns = (s: Pick<SheetSpec, 'columns' | 'audience'>) => (s.audience === 'client' ? s.columns.filter(clientSafe) : s.audience === 'carrier' ? s.columns.filter((c) => !c.internal) : s.columns);

const XL_EPOCH = Date.UTC(1899, 11, 30);
/** Milliseconds to an Excel date serial (UTC), and back. */
export const toSerial = (ms: number) => (ms - XL_EPOCH) / D;
export const fromSerial = (v: number) => Math.round(XL_EPOCH + v * D);
const FORMAT: Record<ColType, (dp: number) => string | undefined> = {
  text: () => undefined,
  number: (dp) => (dp ? `#,##0.${'0'.repeat(dp)}` : '#,##0'),
  money: (dp) => (dp ? `#,##0.${'0'.repeat(dp)}` : '#,##0'),
  percent: (dp) => (dp ? `0.${'0'.repeat(dp)}"%"` : '0"%"'),
  date: () => 'dd mmm yyyy',
  datetime: () => 'dd mmm yyyy hh:mm',
};
export const NOTE_ROWS = 4; // title, what it is, simulated or not, exported at; then a blank row, then the header

/** The lines above the table: what it is and whether it is simulated. */
export function noteLines(s: SheetSpec, now: number): string[] {
  return [
    s.title,
    s.note ?? '',
    s.simulated ? 'Simulated data: these figures come from the practice workspace, not real shipments.' : (s.dataLine ?? 'Live workspace data.'),
    `Exported ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} UTC. Dates and times are in UTC.${s.audience === 'internal' ? ' For internal use.' : ''}`,
  ];
}

/** A sheet name Excel accepts: 31 characters, none of : \ / ? * [ ]. */
export const sheetName = (t: string) => t.replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31) || 'Sheet1';
export const fileName = (t: string, now: number) => `${t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'export'}-${new Date(now).toISOString().slice(0, 10)}.xlsx`;

/** The workbook for a table: notes on top, then the header and one row per record, numbers as numbers. */
export function toWorkbook(X: typeof XLSXNS, s: SheetSpec, now: number): XLSXNS.WorkBook {
  const cols = exportColumns(s);
  const notes = noteLines(s, now);
  const aoa: unknown[][] = [...notes.map((n) => [n]), [], cols.map((c) => c.label)];
  const head = aoa.length - 1;
  for (const r of s.rows) aoa.push(cols.map((c) => r[c.key] ?? null));
  const ws = X.utils.aoa_to_sheet(aoa);
  s.rows.forEach((r, i) =>
    cols.forEach((c, j) => {
      const t = c.type ?? 'text';
      const v = r[c.key];
      const ref = X.utils.encode_cell({ r: head + 1 + i, c: j });
      const cell = ws[ref];
      if (!cell || v == null || v === '') return;
      if (t === 'text') {
        ws[ref] = { t: 's', v: String(v) };
        return;
      }
      const n = typeof v === 'number' ? v : Number(v);
      if (!Number.isFinite(n)) {
        ws[ref] = { t: 's', v: String(v) };
        return;
      }
      ws[ref] = { t: 'n', v: t === 'date' || t === 'datetime' ? toSerial(n) : n, z: FORMAT[t](c.dp ?? 0) };
    }),
  );
  ws["!cols"] = cols.map((c) => ({ wch: Math.min(48, Math.max(c.label.length, ...s.rows.slice(0, 200).map((r) => String(r[c.key] ?? '').length), c.type === 'datetime' ? 17 : c.type === 'date' ? 11 : 6) + 2) }));
  if (cols.length && s.rows.length) ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: head, c: 0 }, e: { r: head + s.rows.length, c: cols.length - 1 } }) };
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, sheetName(s.title));
  wb.Props = { Title: s.title, Subject: s.simulated ? 'Simulated data' : 'Live data', Comments: notes.filter(Boolean).join(' ') };
  return wb;
}

/** Reads back a workbook written by toWorkbook: the notes and the table (numbers as numbers, dates as ms). */
export function readBack(X: typeof XLSXNS, wb: XLSXNS.WorkBook, columns: Col[]): { notes: string[]; header: string[]; rows: Record<string, unknown>[] } {
  const ws = wb.Sheets[wb.SheetNames[0]];
  const aoa = X.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, blankrows: true, defval: null });
  const notes = aoa.slice(0, NOTE_ROWS).map((r) => String((r as unknown[])[0] ?? ''));
  const header = ((aoa[NOTE_ROWS + 1] as unknown[]) ?? []).map((x) => String(x ?? ''));
  const byLabel = new Map(columns.map((c) => [c.label, c]));
  const rows = aoa.slice(NOTE_ROWS + 2).map((r) => {
    const o: Record<string, unknown> = {};
    header.forEach((h, j) => {
      const c = byLabel.get(h);
      const v = (r as unknown[])[j];
      if (!c) return;
      o[c.key] = (c.type === 'date' || c.type === 'datetime') && typeof v === 'number' ? fromSerial(v) : v;
    });
    return o;
  });
  return { notes, header, rows };
}

// ---------------- sample files (practice workspace only) ----------------
/** A made-up rate sheet on lanes the simulator runs, to try the importer with. The screen offers it only in the sandbox. */
export function sampleRateRows(lanes: { partyId: string; from: string; to: string; mode: Mode }[], seed = 1): string[][] {
  const head = ['Carrier', 'Origin', 'Destination', 'Mode', 'Currency', 'Charged per', 'Equipment', 'Rate', 'Valid from', 'Valid to'];
  const out = [head];
  const seen = new Set<string>();
  lanes.filter((l) => !seen.has(`${l.partyId}:${l.from}:${l.to}`) && seen.add(`${l.partyId}:${l.from}:${l.to}`)).slice(0, 8).forEach((l, i) => {
    const party = PARTIES.find((p) => p.id === l.partyId)!;
    const f = 1 + (((seed + i * 7) % 9) - 4) / 50;
    const [ccy, basis, eq, rate] = l.mode === 'ocean' ? ['USD', 'container', '40HC', Math.round(1800 * f)] : l.mode === 'air' ? ['USD', 'kg', '', +(3.2 * f).toFixed(2)] : ['INR', 'trip', '32ft MXL', Math.round(42000 * f)];
    out.push([party.name, LOC[l.from].code, LOC[l.to].code, l.mode, ccy as string, basis as string, eq as string, String(rate), '01-01-2027', '31-12-2027']);
  });
  out.push(['Unknown Freight Co', 'INNSA', 'BHW', 'road', 'INR', 'trip', '', '40000', '01-01-2027', '31-12-2027']);
  return out;
}
/** A made-up carrier scorecard for the last quarter, with one bad row, for the sandbox. */
export function sampleScoreRows(partyIds: string[], now: number, seed = 1): string[][] {
  const d = (t: number) => new Date(t).toISOString().slice(0, 10);
  const out = [['Carrier', 'Period from', 'Period to', 'On time %', 'Invoice accuracy %', 'Tender acceptance %', 'Shipments']];
  partyIds.slice(0, 6).forEach((id, i) => {
    const p = PARTIES.find((x) => x.id === id)!;
    out.push([p.name, d(now - 91 * D), d(now - D), `${80 + ((seed + i * 5) % 17)}%`, `${88 + ((seed + i * 3) % 11)}%`, `${70 + ((seed + i * 11) % 25)}%`, String(20 + ((seed + i * 13) % 60))]);
  });
  out.push([PARTIES[0].name, d(now - 91 * D), d(now - D), '140%', '', '', '12']);
  return out;
}
/** Orders as the rows of a client's order file (one row per line), plus one row with an unknown client, for the sandbox. */
export function sampleOrderRows(orders: Order[]): string[][] {
  const when = (t: number, tz: string) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
  };
  const out = [['PO number', 'Customer', 'Ship from', 'Ship to', 'Cargo ready', 'Due date', 'Incoterm', 'SKU', 'Description', 'Quantity', 'Gross weight kg', 'CBM']];
  for (const o of orders) for (const l of o.lines) out.push([o.ref, CLIENT[o.clientId].short, LOC[o.origin].code, LOC[o.destination].code, when(o.readyAt, LOC[o.origin].tz), when(o.requiredAt, LOC[o.destination].tz).slice(0, 10), o.incoterm, l.sku, l.description, String(l.qty), String(l.weightKg), String(l.volumeCbm)]);
  const o = orders[0];
  if (o) out.push([`${o.ref}-X`, 'Nobody Ltd', LOC[o.origin].code, LOC[o.destination].code, when(o.readyAt, LOC[o.origin].tz), when(o.requiredAt, LOC[o.destination].tz).slice(0, 10), 'DAP', 'X1', 'Sample', '1', '100', '1']);
  return out;
}

/** An analytics feed table (feed.ts) as a sheet: datetimes become dates, units go into the column names. */
export function tableSheet(t: { columns: { name: string; type: 'text' | 'number' | 'boolean' | 'datetime'; unit?: string }[]; rows: Record<string, string | number | boolean | null>[] }, o: Omit<SheetSpec, 'columns' | 'rows'>): SheetSpec {
  const columns: Col[] = t.columns.map((c) => ({ key: c.name, label: `${c.name.replace(/_/g, ' ')}${c.unit ? ` (${c.unit})` : ''}`, type: c.type === 'datetime' ? 'datetime' : c.type === 'number' ? 'number' : 'text', dp: c.type === 'number' ? 2 : 0 }));
  const rows = t.rows.map((r) => {
    const o2: Record<string, unknown> = {};
    for (const c of t.columns) {
      const v = r[c.name];
      o2[c.name] = c.type === 'datetime' && typeof v === 'string' ? Date.parse(v) : typeof v === 'boolean' ? (v ? 'yes' : 'no') : v;
    }
    return o2;
  });
  return { ...o, columns, rows };
}

/** Rate cards as a workbook in the importer's own columns, so an exported sheet can be edited and imported again. */
export function rateCardSheet(cards: Iterable<RateCard & { version: number }>, simulated: boolean): SheetSpec {
  const rows: Record<string, unknown>[] = [];
  for (const c of cards)
    for (const [eq, rate] of Object.entries(c.base))
      rows.push({ carrier: PARTIES.find((p) => p.id === c.partyId)?.name ?? c.partyId, origin: LOC[c.from]?.code ?? c.from, destination: LOC[c.to]?.code ?? c.to, mode: c.mode, currency: c.ccy, basis: c.basis, equipment: eq === '*' ? '' : eq, rate, validFrom: c.validFrom, validTo: Number.isFinite(c.validTo) ? c.validTo : null, version: c.version, source: c.source ?? '' });
  return {
    title: 'Rate cards',
    note: 'Base rates per carrier and lane, one row per equipment type. Edit and import again through Intake to publish new versions.',
    audience: 'internal',
    simulated,
    columns: [
      { key: 'carrier', label: 'Carrier' },
      { key: 'origin', label: 'Origin' },
      { key: 'destination', label: 'Destination' },
      { key: 'mode', label: 'Mode' },
      { key: 'currency', label: 'Currency' },
      { key: 'basis', label: 'Charged per' },
      { key: 'equipment', label: 'Equipment' },
      { key: 'rate', label: 'Rate', type: 'money', dp: 2, internal: true },
      { key: 'validFrom', label: 'Valid from', type: 'date' },
      { key: 'validTo', label: 'Valid to', type: 'date' },
      { key: 'version', label: 'Version', type: 'number' },
      { key: 'source', label: 'Source' },
    ],
    rows,
  };
}

/** Orders as a workbook, one row per order. */
export function orderSheet(orders: Iterable<Order & { status?: string; source?: string }>, simulated: boolean): SheetSpec {
  return {
    title: 'Orders',
    note: 'Client orders with their status. Weight and volume are the totals of the order lines.',
    audience: 'internal',
    simulated,
    columns: [
      { key: 'po', label: 'PO' },
      { key: 'client', label: 'Client' },
      { key: 'origin', label: 'Origin' },
      { key: 'destination', label: 'Destination' },
      { key: 'ready', label: 'Ready', type: 'datetime' },
      { key: 'required', label: 'Required', type: 'datetime' },
      { key: 'incoterm', label: 'Incoterm' },
      { key: 'lines', label: 'Lines', type: 'number' },
      { key: 'weight', label: 'Weight kg', type: 'number', dp: 1 },
      { key: 'volume', label: 'Volume cbm', type: 'number', dp: 1 },
      { key: 'status', label: 'Status' },
      { key: 'source', label: 'Came from' },
    ],
    rows: [...orders].map((o) => ({ po: o.ref, client: CLIENT[o.clientId]?.short ?? o.clientId, origin: LOC[o.origin]?.code ?? o.origin, destination: LOC[o.destination]?.code ?? o.destination, ready: o.readyAt, required: o.requiredAt, incoterm: o.incoterm, lines: o.lines.length, weight: o.weightKg, volume: o.volumeCbm, status: o.status ?? '', source: o.source ?? '' })),
  };
}

/**
 * A client invoice as a workbook (#384): one row per line with its SAC code, then the GST by SAC with its heads
 * (CGST and SGST or UTGST within a state, IGST across states), then the total. Made for the client, so how a
 * charge was worked out (which can name carrier cost) is left out (rule 11). Credit notes approved against it
 * follow, each with its own split.
 */
export function invoiceSheet(inv: ClientInvoice & { credits?: (CreditNote & { status?: string })[] }, simulated: boolean): SheetSpec {
  if (inv.tax) return marketInvoiceSheet(inv, inv.tax, simulated);
  const g = gstSplit(inv);
  const st = g.stateHead;
  const rows: Record<string, unknown>[] = inv.lines.map((l) => ({ row: 'Line', ref: l.ref, orderRef: l.orderRef ?? '', delivered: l.deliveredAt, sac: l.sac ?? '', description: l.sac ? (SAC_LABEL[l.sac] ?? '') : 'Freight', taxable: l.amountInr, how: l.how }));
  const taxRows = (label: string, split: typeof g) =>
    split.lines.map((l) => ({ row: label, sac: l.sac, description: l.reverseCharge ? `Reverse charge: payable by the recipient, ${l.rcmInr.toFixed(2)} at ${l.ratePct}%` : split.kind === 'flat' ? 'GST, one line' : (SAC_LABEL[l.sac] ?? ''), taxable: l.taxableInr, rate: l.reverseCharge ? 0 : l.ratePct, cgst: l.cgstInr || null, sgst: l.sgstInr || null, igst: l.igstInr || null, gst: l.taxInr }));
  rows.push(...taxRows('GST', g));
  rows.push({ row: 'Total', taxable: inv.subtotalInr, cgst: g.cgstInr || null, sgst: g.sgstInr || null, igst: g.igstInr || null, gst: g.taxInr, total: inv.totalInr });
  for (const c of inv.credits ?? []) {
    if (c.status && c.status !== 'approved') continue;
    const cg = gstSplit(c);
    rows.push(...taxRows(`Credit note ${c.number}`, cg).map((r) => ({ ...r, description: `${c.reason}${r.description ? `; ${r.description}` : ''}` })));
    rows.push({ row: `Credit note ${c.number} total`, taxable: -c.amountInr, cgst: cg.cgstInr ? -cg.cgstInr : null, sgst: cg.sgstInr ? -cg.sgstInr : null, igst: cg.igstInr ? -cg.igstInr : null, gst: -c.gstInr, total: -c.totalInr });
  }
  const who = g.kind === 'flat' ? '' : ` Supplier GSTIN ${g.supplierGstin ?? 'not set'} (${stateName(g.supplierState)}); recipient GSTIN ${g.recipientGstin ?? 'not given'}; place of supply ${stateName(g.placeOfSupply)}.`;
  return {
    title: `Invoice ${inv.number}`,
    note: `${CLIENT[inv.clientId]?.name ?? inv.clientId}. ${g.note}${who} Amounts in INR.`,
    audience: 'client',
    simulated,
    columns: [
      { key: 'row', label: 'Row' },
      { key: 'ref', label: 'Shipment' },
      { key: 'orderRef', label: 'Client order' },
      { key: 'delivered', label: 'Delivered', type: 'date' },
      { key: 'sac', label: 'SAC' },
      { key: 'description', label: 'Description' },
      { key: 'how', label: 'How the charge is made up', internal: true },
      { key: 'taxable', label: 'Taxable value', type: 'money', dp: 2 },
      { key: 'rate', label: 'GST rate', type: 'percent', dp: 1 },
      { key: 'cgst', label: 'CGST', type: 'money', dp: 2 },
      { key: 'sgst', label: st, type: 'money', dp: 2 },
      { key: 'igst', label: 'IGST', type: 'money', dp: 2 },
      { key: 'gst', label: 'GST collected', type: 'money', dp: 2 },
      { key: 'total', label: 'Total', type: 'money', dp: 2 },
    ],
    rows,
  };
}

/** An invoice billed by an entity outside India (#559): VAT or sales tax per line, with its treatment and the wording the invoice carries. */
function marketInvoiceSheet(inv: ClientInvoice & { credits?: (CreditNote & { status?: string })[] }, t: InvoiceTax, simulated: boolean): SheetSpec {
  const rows: Record<string, unknown>[] = inv.lines.map((l) => ({ row: 'Line', ref: l.ref, orderRef: l.orderRef ?? '', delivered: l.deliveredAt, sac: l.sac ?? '', description: l.intl ? 'International transport' : l.sac ? (SAC_LABEL[l.sac] ?? '') : 'Freight', taxable: l.amountInr, how: l.how }));
  const taxRows = (label: string, x: InvoiceTax) => x.lines.map((l) => ({ row: label, sac: l.sac, description: l.reason, taxable: l.taxableInr, rate: l.ratePct, tax: l.taxInr }));
  rows.push(...taxRows(t.label, t));
  rows.push({ row: 'Total', taxable: inv.subtotalInr, tax: inv.gstInr, total: inv.totalInr });
  for (const c of inv.credits ?? []) {
    if ((c.status && c.status !== 'approved') || !c.tax) continue;
    rows.push(...taxRows(`Credit note ${c.number}`, c.tax).map((r) => ({ ...r, description: `${c.reason}; ${r.description}` })));
    rows.push({ row: `Credit note ${c.number} total`, taxable: -c.amountInr, tax: -c.gstInr, total: -c.totalInr });
  }
  return {
    title: `Invoice ${inv.number}`,
    note: `${CLIENT[inv.clientId]?.name ?? inv.clientId}. ${marketNote(t)} Amounts in INR.`,
    audience: 'client',
    simulated,
    columns: [
      { key: 'row', label: 'Row' },
      { key: 'ref', label: 'Shipment' },
      { key: 'orderRef', label: 'Client order' },
      { key: 'delivered', label: 'Delivered', type: 'date' },
      { key: 'sac', label: 'Code' },
      { key: 'description', label: 'Description' },
      { key: 'how', label: 'How the charge is made up', internal: true },
      { key: 'taxable', label: 'Taxable value', type: 'money', dp: 2 },
      { key: 'rate', label: `${t.label} rate`, type: 'percent', dp: 3 },
      { key: 'tax', label: t.label, type: 'money', dp: 2 },
      { key: 'total', label: 'Total', type: 'money', dp: 2 },
    ],
    rows,
  };
}
