## Test the saved views projection (#1018)

`src/kernel/views.ts` had no direct test in `tests/logic`. The new `viewstest` covers ownership,
sorting and trimming, saving the same name again replacing it per page, removal, ignored events,
and `cleanFilter`/`sameFilter` dropping hand-over ids and over-long values. No behaviour change.
