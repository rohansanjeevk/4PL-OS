## Warehouse customers see their own stock and send notices in the client portal (#516)

- A client whose goods the team stores has a Warehouse page in the client portal: stock by item, notices with any
  shortage, orders going out, dock slots, and the monthly bill with what has built up since.
- It can tell the warehouse what is coming and ask for goods to be sent out. The warehouse sees both at once, and makes a
  pick list from a request or declines it with a reason the customer reads.
- Each client reads only its own, enforced in the database. Notes on a count, truck numbers, other customers and the
  site's layout never reach it.
- Needs the database change `20261224150000_warehouse_portal.sql`. Until it is applied the page does not appear.
