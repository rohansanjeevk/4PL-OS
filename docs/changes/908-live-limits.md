## Evolution: two limits on Live (#908)

- A version proven only on simulated or practice deliveries no longer runs in Live. It must also pass the held-out test and the final check on the team's own deliveries, and "Test on real deliveries" does both. It needs about 60 real deliveries; with fewer, Live keeps the version it has.
- A version already running in Live without that proof stops, and the last one with proof, or the built-in one, runs instead.
- Practice shipments can no longer roll back a version running in Live. A person still can, from either workspace.
- The live check and a rollback now go by the version that was replaced, not the one a version was built on: the two workspaces can run different versions.
- A rollback in Live never brings in a version that was proven only on simulated data.
- After a switch of workspace, the other one's deliveries are no longer used as this one's history.
