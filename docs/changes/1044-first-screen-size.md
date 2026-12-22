## The first screen downloads less, and has a budget (#1044)

The first screen had grown to 1,854 KB. It is now 1,755 KB. Two things had joined it without being shown there: the
supply planning code, pulled in by one small helper that the storage provider uses, and the client portal, which only
a signed-in client user sees. The helper has its own file and the portal loads when it is needed.
`pnpm check:bundle` now fails a build whose first screen is over 1,800 KB, so the next growth shows in its own pull request.
