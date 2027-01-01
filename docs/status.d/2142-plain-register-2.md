---
section: must-know
---
- **The invoice check's report (#2142).** `Query.kind` has a new value, `own-sum`, and `Query.bills` lists every bill a question about many is about. `ProspectReport.tested` also has `weights` and `repeats`; `repeats` is false when the only number in the file is the company's own (`ReadAs.entryNumber`). `ProspectLine.plusCredit` is now `said`, `mentioned` or `number`, and only `said` turns the amount round. `nameTaxColumns` names a second tax column "GST (column 2)", which the drop-downs show. `ProspectLine.misread` carries why a chosen column can't be what it was chosen for, and sets `ProspectReport.held`; a wrong date column comes back as `refused`. `ProspectLine.atCost` marks a charge passed on without tax.
