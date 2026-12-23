---
section: must-know
---
- #1204 (artifact session): Intake → Connect your data (`ui/ConnectData.tsx`, `ui/ConnectFile.tsx`). `kernel/sheetclean.ts`
  reads an untidy sheet (header, column matches on top of `guessMapping`, dates, units, currency) into plain rows for the
  existing readers; `kernel/shipsheet.ts` is the shipments reader; `kernel/datafeeds.ts` owns the list of feeds
  (`feedSources`, used by #1205). New events, contributor level: `DATA_SOURCE_SET`, `DATA_IMPORTED`, `DATA_PLAN_SET` and
  `SHIPMENT_WITHDRAWN` (an imported shipment taken out: `foldShipment` returns null). New `KernelApi` member
  `importShipments(build, label)`. New seam `sources.feeds` (`FeedServer`, off), where #1206 plugs in keys, a mail address
  and scheduled files. `sheetRows` takes `{ iso: true }`; `parseCsv` finds the separator below a title line; a client's own
  number is kept in `refs['Shipment no']` and carrier files match on it. The client portal does not yet hide a withdrawn
  shipment (needs a migration, issue filed).
