// The document reader on messier layouts, found when a free model rewrote the synthetic 4PL's documents the way
// carriers really send them (#477, tests/logic/synthjudge.ts). Before these fixes the rule reader kept 30 of 50
// fields across seven rewritten documents; after them, 44 of 50 (the rest were cut off in the model's reply).
//  - a bracketed abbreviation after a label belongs to the label: "PORT OF LOADING (POL) :", "CONSIGNEE (CNEE) :";
//  - "SHIPPER'S LOAD, STOW & COUNT" is a clause, not the shipper, and "AIR WAYBILL (FOR SHIPPER)" labels nothing;
//  - the weight unit can sit in the label: "GROSS WEIGHT (KGS) : 11,835.000";
//  - an unlabelled container number has U, J or Z as its fourth letter, so a house bill (MCPH4767017) is not one;
//  - an HS code line on a commercial invoice is not a charge line.
import { ok, done } from './_ok';
import { invoiceOf, readDocument } from '../../src/kernel/docread';

const field = (text: string, key: string, kind?: 'BL') => readDocument(text, { kind }).fields.find((f) => f.key === key)?.value;

const bl = `SHIPPER'S LOAD, STOW & COUNT – SAID TO CONTAIN

OCEAN BILL OF LADING – NEGOTIABLE
MASTER B/L NO.          : ANSH671329700
HOUSE B/L NO.           : MCPH3204713

SHIPPER / EXPORTER       : Pearl River Electronics Co Ltd
CONSIGNEE (CNEE)         : Orbit Electronics India Pvt Ltd
NOTIFY PARTY (N/P)       : Meridian Chain Partners
PORT OF LOADING (POL)    : YANTIAN (SHENZHEN)
PORT OF DISCHARGE (POD)  : CHENNAI PORT
CONTAINER NO.            : ANSU8283834
NO. OF PKGS              : 543
GROSS WEIGHT (KGS)       : 11,835.000`;

ok('a bracketed abbreviation after the port of loading label is not the port', field(bl, 'pol') === 'YANTIAN (SHENZHEN)', field(bl, 'pol'));
ok('a bracketed abbreviation after the port of discharge label is not the port', field(bl, 'pod') === 'CHENNAI PORT', field(bl, 'pod'));
ok('a bracketed abbreviation after the consignee label is not the consignee', field(bl, 'consignee') === 'Orbit Electronics India Pvt Ltd', field(bl, 'consignee'));
ok("the shipper's load clause is not the shipper", field(bl, 'shipper') === 'Pearl River Electronics Co Ltd', field(bl, 'shipper'));
ok('a weight whose unit is in the label is read', field(bl, 'grossWeightKg') === '11835', field(bl, 'grossWeightKg'));

const awb = `AIR WAYBILL — ORIGINAL 3 (FOR SHIPPER)
MAWB NO.                 : 220-12345675
SHIPPER                  : SARASWATI PHARMA LTD
CONSIGNEE                : MAAS PHARMA DISTRIBUTIE BV`;
ok('"(for shipper)" in a title labels nothing; the shipper is the labelled line', field(awb, 'shipper', 'BL') === 'SARASWATI PHARMA LTD', field(awb, 'shipper', 'BL'));

const consignedToOrder = `BILL OF LADING
CONSIGNEE (NOT NEGOTIABLE UNLESS CONSIGNED TO ORDER):
Orbit Electronics India Pvt Ltd
PORT OF LOADING: SHANGHAI`;
ok('a long note in brackets after the consignee label: the consignee is on the next line', field(consignedToOrder, 'consignee') === 'Orbit Electronics India Pvt Ltd', field(consignedToOrder, 'consignee'));

const table = `SEA WAYBILL
HOUSE B/L: MCPH4767017
CONTAINER NO.    SEAL NO.     TYPE
CRSU5008736      CN5588211    40HC`;
ok('a container number in a table under its header is read, not the house bill above it', field(table, 'container') === 'CRSU5008736', field(table, 'container'));
ok('a house bill number alone is never read as a container', field('HOUSE B/L: MCPH4767017\nPORT OF LOADING: SHANGHAI', 'container') === undefined);

const ci = `COMMERCIAL INVOICE
Invoice No: KAVT/00260
HS code: 6302.31
Total invoice value: USD 153,462.00`;
const inv = invoiceOf(readDocument(ci));
ok('an HS code line is not a charge line on a commercial invoice', !!inv && !inv.lines.some((l) => l.amount === 6302.31), JSON.stringify(inv?.lines));
ok('the commercial invoice total is still read', inv?.total === 153462, String(inv?.total));

const charges = `TAX INVOICE
Invoice No: DLV-1234567
Base freight 10,612.00
Weight surcharge 500.00
Total 11,112.00`;
ok('charge lines that name weight still count', invoiceOf(readDocument(charges))?.lines.length === 2, JSON.stringify(invoiceOf(readDocument(charges))?.lines));

done();
