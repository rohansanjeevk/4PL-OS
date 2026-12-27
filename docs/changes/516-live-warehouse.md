## Warehouse for customers in the live workspace, with a handheld scanner (#516)

- The warehouse now runs on real work. In the live workspace a team sets up its own sites, docks and clients with their
  storage and handling rates, enters notices, counts goods in, makes pick lists from open orders, dispatches against a
  shipment reference and books dock slots. Nothing is filled in that nobody gave.
- A handheld scanner page works on a phone or with a hand scanner: count a receipt pallet by pallet, put each pallet
  away by scanning its location, and pick with the oldest pallet named first. Location labels print from the same screen.
- When a rule refuses an entry, the reason is shown and nothing is saved.
- Fixed: two sites with the same location names no longer share one stock position, a location used twice is no longer
  taken for a repeat, and a pick list that stock cannot fill can be corrected so what was picked can leave.
- Monthly bills use the client's own tax details, including clients billed by an entity outside India.
