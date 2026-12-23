## MCP ops room counts every waiting move (#1226)

When the Checker holds a move back, `draftAndAct` now counts it among the moves waiting for a person, instead of
counting only the moves outside the admin's limits. Nothing is ordered differently; only the sentence is right.
