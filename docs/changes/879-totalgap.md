## A steadier invoice test and a quicker map credit test (#879)

The test of the bulk approval changed the saved data while the app was open, and the app sometimes saved over it. It now
changes the data before the app starts. The map credit test no longer pauses for a second between zoom steps.
