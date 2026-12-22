## Shipper teams, part 3: sample orders and a scoped sandbox (#494)

Practising as a shipper, sample orders (Orders, the order import sample, the spreadsheet sample and the simulated ERP) are Halden's: its plants, its items, references starting PO-HAL-; same lanes and times as the 4PL samples, sandbox only. Shipments, orders and loads made for the 4PL sample clients are hidden while practising as a shipper and come back on switching to a 4PL: the sandbox's events are scoped in one place before projection, nothing is deleted. Tests: `shipperpracticetest`, `shipperpractice.spec`.
