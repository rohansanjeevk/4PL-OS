## Team: filter the members list by queue (#1950)

The Team members list now filters to admins, contributors, viewers, those not signed in yet, or all members, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there instead of squeezing. The rule is defined once in `kernel/team.ts` (`filterMembers`), using the same role and last-signed-in facts each member row states, so filter and rows never disagree. No metrics or README change; no new events; invite, role-change and removal rules are unchanged.
