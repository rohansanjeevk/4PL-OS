## Test for the build-secret scanner (#917)

`tests/logic/buildsecretstest.ts` now covers `findSecrets` in `scripts/check-build-secrets.mjs`: clean text and the publishable anon key pass, a service-role JWT and each provider token pattern are flagged by label only, and short lookalikes are ignored. Every fake credential is assembled from parts at runtime, so no credential-shaped literal is written in the repo. The scanner itself is unchanged.
