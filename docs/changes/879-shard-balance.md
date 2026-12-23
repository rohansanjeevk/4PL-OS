## The browser tests finish sooner in CI (#879)

A full recording was made of every browser test and thrown away when it passed. CI now records a test only when it
tries a failed one again. The tests are also dealt out to the four machines in turn, so the map tests no longer all
land on the same one.
