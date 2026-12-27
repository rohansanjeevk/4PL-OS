## Warehouse for customers, slice 2: outbound picks and dispatch (#1254)

Part of #516. The sandbox warehouse for practice customers now sends goods out as well as receiving them: a
practice order becomes a pick list in whole pallets (from order lines, rounded up from units), picks take the
oldest putaway first — first in, first out, enforced in the projection, with a refusal naming the location to
pick instead — and a fully picked list dispatches against a shipment. Storage is charged until dispatch, not
until picking, and handling is charged per pallet dispatched beside per pallet received, so the draft bill has
storage, receiving and picking lines. Each customer sees only its own stock, notices, pick lists and bill. The
practice warehouse opens with one order already dispatched and one pick list open. Academy wrap-up, Network tour
step, Processes hub card and README updated. Slices 4 and 6 (customer portal, live) still need migrations and
stay with the code session.
