## Warehouse for customers, slice 5: billing (#1266)

Part of #516. In the sandbox with practice customers, each warehouse customer’s monthly bill now runs to its
cut-off day: storage per pallet-day by item at its per-item rates where set (else the base rate), handling per
pallet received and dispatched, topped up to its minimum monthly charge as its own line. A person approves the
monthly bill (`WMS_BILL_APPROVED`) and it becomes one client invoice line in client billing, SAC 996729 (storage
and warehousing) with GST split by place of supply where the states are known; the invoice stays a draft a person
approves there and is never sent. The figure is defined in `kernel/metrics.ts` (`warehouseBill`); a customer sees
only its own bill, never a cost or margin. Slices 4 (customer portal) and 6 (live) are untouched.
