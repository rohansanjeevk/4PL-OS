## Three unsteady browser tests made steady (#879)

The phone journey was measured while its drawer was still sliding in, the live map's list was scrolled while it was
being redrawn, and the "what worked last time" test relied on the first exception having enough similar cases. Each
test now waits for, or looks for, what it checks. The app itself is unchanged.
