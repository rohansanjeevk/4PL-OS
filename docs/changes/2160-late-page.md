## A public page that shows which shipments came late (#2160)

The standalone site has a second free check beside `/check`. At `/late`, with no sign-in, anyone chooses a list with a row for each
shipment and sees which arrived after the promised day, by carrier and by route, and how many were overdue on any past day. One press
opens the report on made-up shipments. The file is read in the browser and is not sent or stored, and the browser asks before the page
is left only when a file of one's own is open and its report has not been saved. The two pages link to each other, and on both the made-up example asks before it takes the place of a
person's own files. The page says
nothing about warnings: a list does not show what was known on each day.

In the app, “Late deliveries” asks before the page is left by the same rule: no longer for its made-up list, nor once saved.

Both places also hold the figure, and ask, when the column chosen for the delivery date is named for another day, such as the day a
shipment was sent, booked or billed, or is the promised date too: "none was late" must not come from the day of dispatch. The promised column is held the same
way, so that no carrier is called late against the day a shipment was sent. When the
page's Excel reader can't be loaded, as with the connection gone, it says so and no longer blames the file; the invoice check does too.

Every "Export to Excel" and "Download Excel" button now says so when its writer can't be loaded, where it used to do nothing.
