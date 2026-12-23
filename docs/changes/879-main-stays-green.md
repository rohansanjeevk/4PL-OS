## A glossary term added twice no longer breaks `main` (#879)

Two pull requests that each added "Shadow mode" passed alone and failed together, and the unit tests on `main` were red
for most of a morning. The glossary now keeps the first entry for a term, so "Science-based target" no longer shows
twice in the Academy either. In CI, the runner's own connections are kept off the ports the test database needs.
