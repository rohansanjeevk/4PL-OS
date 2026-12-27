---
section: must-know
---

- **Browser tests run without 3D unless they ask (#879).** For a test file that opens a map or a 3D view, import `WITH_3D` from `./fixtures` and put `test.use(WITH_3D);` under the imports. If a new test fails with "A WebGL context could not be created", or a map never becomes ready, that line is what is missing.
