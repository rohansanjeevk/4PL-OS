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
| `WMS_SITE_SET` | a site's locations as aisles × bays × levels (`A01-03-2`), one pallet each; every site names its locations alike, so a pallet is always read with its site | contributor |
| `WMS_CUSTOMER_SET` | a customer, its site, storage rate per pallet a day, handling rate per pallet received, per-item storage rates, minimum monthly charge, monthly cut-off day and GST state | admin (it is what the customer is charged) |
| `WMS_ASN_SET` | an advance notice: items, pallets and units the customer says are coming | contributor, or the customer in its portal |
| `WMS_RECEIVED` | what was counted in at the dock against a notice | contributor |
| `WMS_PUTAWAY` | one pallet from the dock to an empty location | contributor |
| `WMS_PICK_LIST_SET` | a pick list from an order's lines, by item, in whole pallets and units; written again, it corrects the list until dispatch | contributor |
| `WMS_PICKED` | one pallet taken from its location for a pick list, oldest putaway first | contributor |
| `WMS_DISPATCHED` | a fully picked list leaves against a shipment reference | contributor |
| `WMS_DOCK_SETUP_SET` | a site's docks, slot length, receiving hours, free time and yard spots (the `docks.ts` setup) | contributor |
| `WMS_CARRIER_LINK_SET` | a carrier booking-link offer for a notice or pick list, with an expiry | contributor |
| `WMS_SLOT_BOOKED` | a receiving slot for a notice or a dispatch slot for a pick list, booked by the warehouse or by carrier link | contributor |
| `WMS_SLOT_CANCELLED` | a booked slot cancelled, with a reason | contributor |
| `WMS_TRUCK_GATE` | a booked truck arrived at the gate, went on a dock, or was released | contributor |
| `WMS_DISPATCH_REQUESTED` | a customer asks in its portal for goods to be sent out, in units, by a day | the customer, through the database |
| `WMS_DISPATCH_DECLINED` | the warehouse declines a request, with a reason the customer reads | contributor |
| `WMS_STOCK_COUNTED` | a cycle count of a location or an item: counted pallets and units beside what the system holds | contributor |
| `WMS_STOCK_ADJUSTED` | the count's difference recorded with a reason (damaged, found, miscounted, lost); small ones apply at once | contributor |
| `WMS_ADJUSTMENT_APPROVED` | a second person approves an over-threshold adjustment; the counter cannot approve their own | contributor |
| `WMS_TASK_DONE` | value-added work (kitting, labelling, repacking, other) in units, cartons or pallets, against a customer and where it applies a pick list or notice | contributor |
| `WMS_BILL_APPROVED` | a person approved a customer’s monthly bill for a finished period, at its total | contributor (the client invoice it becomes still needs an admin to approve) |

Rules kept in code, whoever writes the event: a new layout keeps every location that holds a pallet; a customer with
pallets stays at its site; a notice cannot change once received; a pick list cannot change once dispatched, nor ask for
less than is already picked; a receipt cannot be in the
future; a location holds one pallet of one customer; no more pallets are put away than were received; a putaway
comes after its receipt; a pick takes the oldest pallet of that item for that customer (first in, first out by
putaway time), never another customer's, and no more than the pick list asks for; a dispatch needs every pallet
picked and the shipment it leaves against; a slot keeps the dock appointment rules in `docks.ts` (slot grid,
one truck per dock per slot, one live slot per notice or pick list), a carrier-link booking must match its link
and be before its expiry, a truck goes arrived, then on dock, then released, an adjustment over the threshold (more than 2 pallets, or more than 5% of the system stock of that item, whichever is larger) waits for a second person and the counter cannot approve their own, stock and billing follow approved adjustments only from the day one is applied, and a monthly bill is approved
once per customer and period, under its deterministic id, for a period that has finished. Refused events are listed
with the reason, never applied. The screen asks the same rules before it writes (`wmsRefusal`), so a person is told why
instead of an event being kept that changes nothing.

## Billing

Storage is charged per pallet-day, by item: each day, the pallets a customer has stored or picked and waiting at
the end of the day (UTC); storage stops on dispatch, not on picking. An item with its own storage rate is charged
at that rate, the rest at the customer's base rate. Handling is charged per pallet received and per pallet
dispatched, both at the customer's handling rate until a separate outbound rate is set. Value-added tasks are charged per task kind and unit at the customer's task rates, which sit with its other rates in the admin-only customer setting; a task with no rate set shows on the bill at zero.

The monthly bill runs to the customer's cut-off day (the most recent completed month, in UTC) and is topped up to
its minimum monthly charge where storage and handling come to less, as its own line. A person approves that bill
(`WMS_BILL_APPROVED`); it then becomes one client invoice line in client billing (`billing.ts`), SAC 996729
(storage and warehousing), with GST worked out as on any client invoice — split by place of supply where the
team's and the customer's states are known, one flat line where they are not, nothing guessed. The invoice stays
a draft a person approves in client billing and is never sent (rule 4). The figure is defined in
`kernel/metrics.ts` (`warehouseBill`).

## What each party sees

`customerView()` gives a customer its own stock, its notices with any shortages, its requests, pick lists and dispatches,
its own draft bill, its approved stock adjustments with their reasons, its value-added tasks and its approved monthly bills: never
another customer's, and never a cost (rule 11). The operator sees all customers. In the portal the database decides what
is there: only live events of that client, rebuilt from named fields, without the note on a count, a truck's number, the
reason a slot was cancelled, the site's layout or who did it.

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
4. **Customer portal (built; needs migration `20261224150000_warehouse_portal.sql` applied):** a warehouse customer
   signs in as a client user and has a Warehouse page (`ui/PortalWarehouse.tsx`): its stock, notices with any
   shortages, requests, pick lists, dock slots and bills, from `customerView()` over the client-safe copy. It sends
   notices and asks for goods to be sent out, through two database functions that fix the client to its own. A request
   moves nothing: the warehouse makes a pick list from it or declines it with a reason the customer reads.
5. **Billing (sandbox):** an approved monthly storage and handling bill becomes a client invoice line (SAC 996729,
   storage and warehousing) in client billing with GST, as a draft a person approves and never sent; monthly
   cut-off day per customer, minimum monthly charges and per-item storage rates.
6. **Live (built):** the same events in the live workspace. The customers are the team's own clients, so the bill and
   the client's tax details are the client's own; sites are the OS's own places, with aisles, bays and docks filled in
   from the Warehouse twin's layout where the site has one. Notices, counts, pick lists (from an open order, or typed),
   dispatches (against a shipment reference) and dock slots are entered by a person; nothing is made up. The handheld
   scanner page (`ui/WarehouseScan.tsx`, meanings in `kernel/wmsscan.ts`) counts receipts in, puts pallets away and
   confirms picks from printed location labels. `WMS_CUSTOMER_SET` is admin only, in the app and in the database.

Known limits of the live warehouse: a receipt saved with a wrong count is corrected by a cycle count and adjustment, not by editing the receipt, carriers cannot book their own slot by link (that needs the server route in slice 3), and item codes
are scanned as the item's own code, not as a retail barcode.

Not in scope: slotting optimisation, labour planning (the twin does that), lot and expiry tracking, and units below a
pallet. Each can follow once the slices above are in use.
