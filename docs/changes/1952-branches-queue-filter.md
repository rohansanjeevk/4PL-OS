## Branches: filter the branch list by queue (#1952)

The Branches panel now filters to branches made from Live, branches made from Sandbox, or all branches, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the panel fits a phone width. The rule is defined once in `kernel/branches.ts` (`filterBranches`), using the same workspace each branch row states, so filter and rows never disagree. No metrics or README change; no new events; making, opening, comparing, moving on and throwing away branches are unchanged.
