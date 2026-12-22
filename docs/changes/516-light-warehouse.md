## Light warehouse for 3PL operators: design and first slice (#516)

Network → Warehouse for customers, in the sandbox: a warehouse that stores for two practice customers receives
against advance notices (a short or extra count is shown against the notice, never fixed up), puts each pallet away
to an empty location next to that customer's own pallets, keeps stock per customer per location, and drafts each
customer's bill: storage per pallet-day (pallets in locations at each day's end) and handling per pallet received, at
the customer's own rates. "See it as" a customer shows only that customer's stock, notices and bill. Bills are drafts
and nothing is sent. The design and the slices to come (outbound, docks and yard by link, a customer portal, billing
into client invoices, live use) are in `docs/WAREHOUSE.md`.
