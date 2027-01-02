## A file that did not load can be asked for again (#2205)

With the connection gone, several buttons that make or open an Excel file did nothing and said nothing. They now say "The Excel file
could not be made. Check your connection and press it again.": the spreadsheet importer's blank template, export and sample file, the
sample sheet and sample invoice under Parcels, the carrier review pack, the emissions questionnaire, and the blank sheets on `/check`.
Where a person brings a workbook of their own, the page names its Excel reader and no longer blames the file, and the sales history and
the freight budget, which said nothing at all, say when a file can't be read.

In the artifact, one failed load used to stay failed until the page was reloaded, for every part that loads on demand. A small step
after the build (`scripts/retry-loads.mjs`) lets each be asked for again. A screen whose file did not arrive now offers "Try again"
beside "Reload", in both versions.
