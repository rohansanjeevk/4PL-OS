## Teach an agent a routine (#1190)

Ops room → Teach a routine. A person describes how they handle a kind of exception, points at past cases (those behind the team's playbook draft are ticked first), or builds the steps by hand. The steps come only from a fixed list: 11 kinds of exception that start it, 9 checks and 6 actions. Claude's reading of a description is untrusted: what is not on the list is left out and named.

Before it starts, the routine is replayed on past cases with only what was on record at each moment. The screen shows what it would have done, where people did something else, and says when the cases are too few to judge by. It then joins an existing desk in shadow mode with limits at zero. Changing its steps makes a new routine that starts again in shadow.

The kernel refuses a routine that holds anything off the list, a false test result, or a mode or limit set for a routine not in use. A routine can never send a message, contact a client, spend money or change a limit.
