## `/?try` first screen: the Academy glossary stays off it (#2123)

After the practice readers (#2168, #2171) and the Evolution controller (#2181), the next part of the first
screen it never shows was the Academy glossary: `kernel/academy.ts` imported `glossaryErrors` for
`lessonErrors`, the track checks only the tests run, and that pulled every glossary term (and the term files
under `kernel/lessons/`) into the first download although only the Academy and lesson screens show them.

`lessonErrors` moved unchanged to `kernel/academycheck.ts`; the nine test files that call it import it from
there, and no check was loosened. `kernel/academy.ts` no longer imports the glossary, and
`tests/logic/firstscreentest.ts` pins that no static import reaches `glossary.ts` from the entry.

Two candidates measured and left alone: the Python jobs contract is already tree-shaken out of the first
screen (splitting it moved the total by 27 bytes), and the sea-route distance table is read synchronously by
carbon figures, so loading it late would change those figures until it arrived. Sizes are in the pull
request description. The rest of #2123 — a throttled phone-profile timing of the whole first screen — stays
open.
