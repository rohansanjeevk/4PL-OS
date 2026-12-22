## Event registries in alphabetical order (#862)

The event union in `types.ts` and the family lists in `securitypack.ts` are in alphabetical order of module, so two
pull requests that each add an event module rarely edit the same lines. Test: `registryordertest`.
