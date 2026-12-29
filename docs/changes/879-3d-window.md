## Map and 3D tests use a small computer's window (#879)

- `WITH_3D` in `tests/browser/fixtures.ts` sets a 1120 by 720 window. The test machines draw maps and 3D views in
  software, where every pixel costs time. A test that sets its own size keeps it; `maps` and `scenelook` keep 1440 by 1000.
