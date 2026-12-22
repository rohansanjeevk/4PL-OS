## Vendored reader and model files are tested (#930)

A logic test now covers the manifest that copies the document readers and search-by-meaning files into the
artifact folder. Destinations must be unique and stay under `vendor/`, sources must be relative, pinned
hashes must be full SHA-256 values, and each vendored group must ship its licence or notice. No vendored
file was added or removed.
