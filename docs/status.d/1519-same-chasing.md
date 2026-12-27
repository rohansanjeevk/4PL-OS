---
section: session-log
---
- #1519 (agent team): in `company/run.ts` the outreach rules' chases (`chaseCandidates`, `ruleChases`) are raised to the
  stand-in person in the agents' ways exactly as in `rules`; the rules way's log is unchanged (same fingerprint). Why agents
  acting alone leave more decisions than rules (seed 1001, rough, 90 days, `pnpm check companydecisions`): 1,796 against
  1,379. The finance desk takes each bill through steps the rules person never takes (accept, settle, counter, question:
  303), Intake drafts before posting (386 drafts beside 39 posts and 84 briefs, against 327 posts in rules), every chase
  the lead desk drafts alone still waits for a person to send it, since no message kind goes alone (176), and the Carrier
  desk's bookings (66). Points 2 (a closer test of a caught wrong arrival) and 4 (bills still open at the end) are not done.
