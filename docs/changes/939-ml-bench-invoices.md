## ML bench: which carrier invoices look unusual (#939, part of #935)

A third question on Analytics → ML bench: carrier invoices that do not look like others from the same carrier on the
same lane, with what stands out in plain words and what the freight audit said. An isolation forest
(`ml-isolation-forest`, MIT) is tried beside ranking by how far the bill is above its peers, and is used only
when it puts clearly more invoices with something found at the top. The method never sees what the audit found; the past check uses it as
the answer. On four practice books the simple way won: something was found on 155 of the 229 it ranked highest, against
109 for the forest and 21% of all invoices. Unusual is not wrong: nothing is held, disputed or approved from the list.
Tests: `mlinvoicetest`, `mlbench.spec.ts`.
