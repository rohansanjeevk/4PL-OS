## Tests and practice data that would have failed in January (#879)

Every browser test was run with the clock moved to six dates up to 5 January 2027, and the ones that failed were fixed.

- Practice ERP connection: the simulated ERP wrote dates such as 03-01-2027, which can be read two ways, so on the first
  days of a month the import refused nearly every order. It now writes the year first.
- Practice warehouse: from the 4th to the 19th of a month the monthly bill of Kiran Foods (practice) had no storage on it. The oldest
  receipt now always falls inside the billed month.
- Risk cascade in 3D: the names no longer show piled up in a corner before the first frame is drawn.
- Tests: the Academy's road lesson enters dates counted from today; the long horizon expects 13 quarters when the plan
  starts partway through one; the map's radar rings are looked at with no shipment over them.
