## Prospect audit: a weight in metric tonnes is read as kg (#1347)

PTL invoice and shipment files often give weight in metric tonnes, in a `Weight (MT)` column or written `10 MT`. The prospect audit now reads that as 10,000 kg, so a rate per tonne or per kg can be checked against the line. Unknown weight units are still refused with their row.
