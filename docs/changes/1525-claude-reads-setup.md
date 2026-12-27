## Claude can answer what the setup rules leave open, switched off (#1525)

Client setup asks a person about everything its rules can't read. A new reading step can put those questions to Claude, with the files as numbered lines. Claude may only pick a choice, type a value or name a sheet's columns, and has to give the line it came from. Rules then check each answer, and what they can't back stays a question, with the suggestion and the reason beside it. Text in a client's file is never taken as an instruction.

- **It is off.** There is no button, and the call refuses. No model has read a client's files with it.
- Tested with replies written by hand, with a reader that says yes to everything, and with a hostile one that tried 172,185 answers. On 48 made-up clients no wrong value gets past the checks now. On clients the checks were not worked out on, a few did at first: 2 of 45 answers taken, and 3 of 17.
- A real test on 12 unread clients would cost about $2.30, and never more than $6.60. It waits for the owner's yes: `docs/SETUP_CREW.md`.
- A column of truck sizes is no longer proposed as the carrier of a sheet with new headings.
