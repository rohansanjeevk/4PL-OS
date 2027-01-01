## The limit all agents share, in the live workspace (#1464)

An admin can now set the daily amount all agents may spend alone in the live workspace, on the standalone version with the
team database. The database checks it too. It starts unset, and until an admin sets an amount, nothing in the live workspace
spends money without a person.

The Claude artifact's shared store cannot check the limit itself, so there it still cannot be set in the live workspace, and
nothing there spends alone. The sandbox is unchanged.
