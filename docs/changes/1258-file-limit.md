## The 256-file limit is for one publish call, not the whole artifact (#1258)

`check:bundle` and the project rules treated 256 files as the most the artifact may hold. It is the most one publish call takes, and `publish-plan` already splits by it. The folder now has a budget of our own, 400 files.
