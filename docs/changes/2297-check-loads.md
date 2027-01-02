## The public pages say so when their check does not load (#2297)

When the file with the check did not arrive, as with the connection gone for a moment, `/check` and `/late` went blank, the whole page
with them. Now the rest of the page stays, and in the check's place it says "The check did not load." with "Try again", which works
without a reload. Asking for the made-up report asks for the check again too. On `/check`, the same goes for the page that shows what was
read from PDFs, with the chosen files still there, and a PDF reader that did not load is no longer blamed on the PDF.

When the page's own script does not arrive, a line appears after eight seconds: it is still loading, and to check the connection and reload.
