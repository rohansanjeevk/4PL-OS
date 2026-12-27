## A new small app is always in use after "Add this app" (#879)

Adding an app writes two events. When both fell in the same millisecond, the app could show as not in use yet. It no
longer depends on which event comes first. The Backend check is now required before a pull request can merge, and two
unsteady browser tests, on the parcels lesson and on what worked last time, are fixed.
