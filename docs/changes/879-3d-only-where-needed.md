## Browser tests draw 3D only where they are about it (#879)

The test machines have no graphics card, so the globe, maps and 3D views took a third of the time of tests that only
passed by them. 3D is now off in browser tests unless a file asks for it; the 29 files about maps and 3D views do. Two
unsteady tests, on should-cost estimates and delivery dates, are also fixed.
