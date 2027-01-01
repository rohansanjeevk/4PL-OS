## Quality/CAPA: filter the case list by queue (#1842)

The Quality/CAPA screen now has a queue filter (all, awaiting an effectiveness check, overdue actions, reviewed) with a shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/capa.ts` (`filterCapaCases`), using the same awaiting/overdue meanings as the CAPA summary. No metrics or README change; no new events; case, action and review rules unchanged.
