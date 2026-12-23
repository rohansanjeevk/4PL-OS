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
| `WMS_PICK_LIST_SET` | a pick list from an order's lines, by item, in whole pallets and units | contributor |
| `WMS_PICKED` | one pallet taken from its location for a pick list, oldest putaway first | contributor |
| `WMS_DISPATCHED` | a fully picked list leaves against a shipment reference | contributor |
| `WMS_DOCK_SETUP_SET` | a site's docks, slot length, receiving hours, free time and yard spots (the `docks.ts` setup) | contributor |
| `WMS_CARRIER_LINK_SET` | a carrier booking-link offer for a notice or pick list, with an expiry | contributor |
| `WMS_SLOT_BOOKED` | a receiving slot for a notice or a dispatch slot for a pick list, booked by the warehouse or by carrier link | contributor |
| `WMS_SLOT_CANCELLED` | a booked slot cancelled, with a reason | contributor |
| `WMS_TRUCK_GATE` | a booked truck arrived at the gate, went on a dock, or was released | contributor |

Rules kept in code, whoever writes the event: a notice cannot change once received; a receipt cannot be in the
future; a location holds one pallet of one customer; no more pallets are put away than were received; a putaway
comes after its receipt; a pick takes the oldest pallet of that item for that customer (first in, first out by
putaway time), never another customer's, and no more than the pick list asks for; a dispatch needs every pallet
picked and the shipment it leaves against; a slot keeps the dock appointment rules in `docks.ts` (slot grid,
one truck per dock per slot, one live slot per notice or pick list), a carrier-link booking must match its link
and be before its expiry, and a truck goes arrived, then on dock, then released. Refused events are listed
with the reason, never applied.

## Billing

Storage is charged per pallet-day: each day, the pallets a customer has stored or picked and waiting at the end
of the day (UTC); storage stops on dispatch, not on picking. Handling is charged per pallet received and per
pallet dispatched, both at the customer's handling rate until a separate outbound rate is set. A bill for a period is a draft; it is never sent (rule 4) and goes to client
billing (`billing.ts`) only in a later slice, where an approved bill becomes a client invoice with GST.

## What each party sees

`customerView()` gives a customer its own stock, its notices with any shortages, its pick lists and dispatches,
and its own draft bill: never
another customer's, and never a cost (rule 11). The operator sees all customers.

## Slices

1. **Inbound (sandbox, merged #1109):** sites, customers, notices, receiving, putaway, stock per customer per
   location, storage and handling bills, the customer's view. Network → Warehouse for customers, practice customers.
2. **Outbound (sandbox):** pick lists from orders (`orders.ts` lines, whole pallets rounded up from units), picks
   from locations (first in, first out by putaway time, enforced in the projection), dispatch against a shipment
   once fully picked; storage stops on dispatch. Handling per pallet out at the handling rate.
3. **Docks and yard (sandbox, in-app part):** receiving and dispatch slots booked on the `docks.ts` appointment
   rules; carriers book by a practice link (token after the `#`, as the driver and carrier links do); the yard
   view shows the warehouse's own trucks waiting, on a dock and released. A real carrier link needs a server
   route that mints and checks the token and a database rule for its booking: that part stays with the code
   session on the slice issue.
4. **Customer portal:** a warehouse customer signs in (like client users) and sees `customerView()`, sends notices
   and asks for dispatch. Needs row-level security per warehouse customer: a migration for the code session.
5. **Billing:** an approved storage bill becomes a client invoice line (SAC 996729, storage and warehousing) in client
   billing; monthly cut-off; minimum charges and per-SKU rates.
6. **Live:** the same events in the live workspace, with locations from the site's own layout and receipts from a
   handheld scanner page. `WMS_CUSTOMER_SET` moves into `ADMIN_ONLY` with its database rule.

Not in scope: slotting optimisation, labour planning (the twin does that), lot and expiry tracking, and units below a
pallet. Each can follow once the slices above are in use.
