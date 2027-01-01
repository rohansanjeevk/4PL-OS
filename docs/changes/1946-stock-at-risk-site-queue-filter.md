## Stock at risk: filter the site list by queue (#1946)

The Stock at risk site list now filters to sites with a short line, sites at risk only, or all sites, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there instead of squeezing. The rule is defined once in `kernel/stock.ts` (`filterSites`), using the same short and at-risk counts each site row states, so filter and rows never disagree. No metrics or README change; no new events; stock-at-risk, twin and line rules are unchanged.
