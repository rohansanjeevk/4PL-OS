## The Tower opens on an arrivals river (#1074)

The first thing on the Tower is now a picture of what is about to land: open shipments flowing to their due dates over the
next two weeks, a stream for each mode. Each line is a shipment and leaves its stream on the day it is due. A late one drops
out and runs on to its expected arrival, with its 80% range where enough deliveries give one; an at-risk one drops out with a
ring. Drag across days, or use the row of days by keyboard, and the list of deliveries due shows those; the status buttons
narrow it further, and a line or a row opens its shipment.

"Deliveries due" now goes by the due date and covers past due and two weeks, where it counted expected arrivals over four
days. Exceptions sit beside it, the daily briefing follows, and clients, modes and the furthest behind come after. At risk
has one definition (`kernel/arrivalsriver.ts`), which the control room now reads too.
