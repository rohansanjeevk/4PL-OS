## Test the artifact server stays under its base path (#932)

A logic test starts `scripts/serve-artifact.mjs` on a temporary folder and checks the index and nested files serve under `/app/` with the right content type and no-store header, while paths outside the base, traversal outside the folder, and missing files are refused. No server behaviour change.
