# Light warehouse for 3PL operators (#516)

A warehouse that stores for several brands needs stock per customer, receiving against what customers say is
coming, dock and yard scheduling, and storage billing. The OS already has stock by site (`stock.ts`,
`inventory.ts`), dock appointments (`docks.ts`), the warehouse twin (`whtwin.ts`) and the 3D dock and yard views.
This module packages a light warehouse management layer on top of them, standalone-first. Margin and other teams'
data never leave a team; simulated figures say so.

## Model

Everything is an event, projected in `src/kernel/wms.ts` (rule 1).

| Event | What it records | Who |
|---|---|---|
| `WMS_SITE_SET` | a site's locations as aisles × bays × levels (`A01-03-2`), one pallet each | contributor |
| `WMS_CUSTOMER_SET` | a customer, its site, storage rate per pallet a day and handling rate per pallet received | admin (it is what the customer is charged) |
| `WMS_ASN_SET` | an advance notice: items, pallets and units the customer says are coming | contributor (later: the customer, by link) |
| `WMS_RECEIVED` | what was counted in at the dock against a notice | contributor |
| `WMS_PUTAWAY` | one pallet from the dock to an empty location | contributor |

Rules kept in code, whoever writes the event: a notice cannot change once received; a receipt cannot be in the
future; a location holds one pallet of one customer; no more pallets are put away than were received; a putaway
comes after its receipt. Refused events are listed with the reason, never applied.

## Billing

Storage is charged per pallet-day: each day, the pallets a customer has in locations at the end of the day (UTC).
Handling is charged per pallet received. A bill for a period is a draft; it is never sent (rule 4) and goes to client
billing (`billing.ts`) only in a later slice, where an approved bill becomes a client invoice with GST.

## What each party sees

`customerView()` gives a customer its own stock, its notices with any shortages, and its own draft bill: never
another customer's, and never a cost (rule 11). The operator sees all customers.

## Slices

1. **This slice (sandbox):** sites, customers, notices, receiving, putaway, stock per customer per location, storage
   and handling bills, the customer's view. Network → Warehouse for customers, with practice customers.
2. **Outbound:** pick lists from orders (`orders.ts` lines), picks from locations (first in, first out by putaway
   time), dispatch against a shipment; storage stops on dispatch. Handling per pallet out.
3. **Docks and yard:** book receiving and dispatch slots from `docks.ts` appointments; carriers book by link, as the
   driver and supplier links do; the yard twin shows the warehouse's own trucks.
4. **Customer portal:** a warehouse customer signs in (like client users) and sees `customerView()`, sends notices
   and asks for dispatch. Needs row-level security per warehouse customer: a migration for the code session.
5. **Billing:** an approved storage bill becomes a client invoice line (SAC 996729, storage and warehousing) in client
   billing; monthly cut-off; minimum charges and per-SKU rates.
6. **Live:** the same events in the live workspace, with locations from the site's own layout and receipts from a
   handheld scanner page. `WMS_CUSTOMER_SET` moves into `ADMIN_ONLY` with its database rule.

Not in scope: slotting optimisation, labour planning (the twin does that), lot and expiry tracking, and units below a
pallet. Each can follow once the slices above are in use.
