## Open any screen as it stood on an earlier day (#1379)

An "Earlier day" control in the top bar opens every screen at an earlier moment: the events recorded by then
(`recordedAt`, what the team knew, not when things happened), evaluated at that moment. A bar across the top says so,
steps from event to event, says how many shipments open then have since moved to the archive, and has one button back
to now. Nothing can be written there: the kernel's `put` refuses it and screens see `canWrite` false. It works in the
live workspace too, because it does not set the clock: the live workspace never runs on a set clock (#1378). A
shipment's replay now shows what was known then beside what is known now, with "See every screen as it was then", and
each exception opens the day it was raised, each Carrier desk booking the moment it was proposed or decided, and each claim the day it was
opened. With the clock set, an Evolution event (seen in both workspaces) is
refused, so no made-up time reaches live. Going back 30 days on the 10,000-shipment sample takes about 0.1 s for the
log and projections (measured in `timemachinetest`; the screens' own re-render is not in that figure). The control
loads on demand.
